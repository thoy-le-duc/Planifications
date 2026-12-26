/**
 * T157 — noter d'un coup l'arrachage de plusieurs cultures finies, chacune à sa date, retirer celles qui n'ont jamais été
 * plantées, et tout annuler de même. Mêmes règles qu'un tap « Arraché ? » (./arrachage-serie.ts) : un réalisé par série au
 * journal, jamais deux fois la même planche (relu avant, vérifié dans la transaction). Au-delà de ce qu'un envoi accepte,
 * plusieurs transactions. Le geste est gardé sur le téléphone avant de s'écrire : l'appli fermée au milieu, ce qui est
 * passé s'annule encore, depuis la liste, jusqu'au geste suivant. Chargé avec la liste.
 */
import { occupationsReelles, type DateCalendaire, type Id, type Occupation } from '@planif/core';
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { lireSaisies } from '@planif/sync/dates-reelles';
import { DejaFait, evenement, preparerFait, SaisiePlusEnVigueur, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import type { EcritureSerie } from '../serie/ecritures.ts';
import { annulerArrachage, cultureArrachee } from './arrachage-serie.ts';
import { cleGesteGroupe } from './cle-instantane.ts';
import { arracheesSansPlanche, planchesLibres } from './finies-journal.ts';

export interface ArrachageDemande {
  readonly serieId: string;
  readonly libelle: string;
  readonly planches: readonly { readonly id: string; readonly code: string }[];
  /** 'AAAA-MM-JJ'. */
  readonly date: string;
}
export interface ArrachagesNotes {
  /** Cultures notées ; les autres l'étaient déjà. */
  readonly notes: number;
  /** Cultures retirées : jamais plantées. */
  readonly retirees: number;
  /** Planches des cultures notées ou retirées, et celles où plus rien n'est, ni peut-être encore, ce jour-là. */
  readonly planches: number;
  readonly libres: number;
  /** Demandées « Jamais plantée », et déjà retirées, ici ou sur un autre téléphone : rien n'est écrit pour elles. */
  readonly dejaRetirees: number;
  /** Pas notées : un arrachage de la série est déjà au journal, sans dire la planche (T174). */
  readonly ecartees?: readonly { readonly serieId: string; readonly libelle: string }[];
  readonly annuler: () => Promise<string | null>;
}

/** Ce qu'il reste d'un geste, d'après la base. */
export interface ResteDuGeste {
  readonly notes: number;
  readonly retirees: number;
  /** Cultures encore au plan, avec une partie seulement de leurs planches : un retrait coupé entre deux envois. */
  readonly enPartie: number;
}

/** Le geste s'est coupé et n'a pas pu être défait : `notes` arrachages et `retirees` cultures sont écrits, `enPartie` cultures ont perdu une partie de leurs planches. */
export class GesteCoupe extends Error {
  readonly notes: number;
  readonly retirees: number;
  readonly enPartie: number;
  constructor({ notes, retirees, enPartie }: ResteDuGeste, cause: unknown) {
    super('geste groupé coupé en route', { cause });
    this.name = 'GesteCoupe';
    this.notes = notes;
    this.retirees = retirees;
    this.enPartie = enPartie;
  }
}

/** Lignes par transaction : un envoi du téléphone au serveur, qui en refuse plus de 500. Une saisie en écrit une, et une par planche. */
const PAR_ENVOI = 400;
/** Planches au plus dans une saisie : au-delà, elle est refusée (@planif/core, `validerSaisie`) ; une culture plus grande en prend plusieurs. */
const PAR_SAISIE = 200;
interface SaisieNotee {
  readonly id: string;
  readonly planches: number;
}

/** Un autre onglet peut noter entre la relecture et l'écriture : on relit et on recommence. */
const ESSAIS = 3;

/** Découpe selon ce que chacune écrit : la saisie, et les dates réelles de ses planches (T157). */
function paquets<T>(l: readonly T[], planches: (x: T) => number): (readonly T[])[] {
  const lots: T[][] = [];
  let poids = PAR_ENVOI;
  for (const x of l) {
    const p = 1 + planches(x);
    if (poids + p > PAR_ENVOI) {
      lots.push([]);
      poids = 0;
    }
    lots.at(-1)?.push(x);
    poids += p;
  }
  return lots;
}

/** Planches déjà arrachées de ces séries (« série|planche »), et séries dont un arrachage ne dit pas la planche : rien ne peut s'y noter de plus. */
async function dejaArrachees(porte: PorteDonnees, fermeId: string, demandes: readonly ArrachageDemande[]): Promise<{ readonly planches: ReadonlySet<string>; readonly sansPlanche: ReadonlySet<string> }> {
  // Les arrachages seuls : une mise en place ou une récolte ne dit pas si c'est arraché.
  const journal = await lireSaisies((sql, parametres) => porte.lire(sql, parametres), fermeId, [...new Set(demandes.map((d) => d.serieId))], 'arrachage');
  const jour = '1900-01-01' as DateCalendaire;
  const occupations = demandes.flatMap((d) =>
    d.planches.map(
      (p): Occupation => ({
        id: `${d.serieId}|${p.id}` as Id<'Occupation'>,
        fermeId: fermeId as Id<'Ferme'>,
        supprimeLe: null,
        emplacementId: p.id as Id<'Emplacement'>,
        occupant: { sorte: 'serie', serieId: d.serieId as Id<'Serie'> },
        place: { unite: 'longueur', longueurM: 1 },
        positionM: null,
        prevuDu: jour,
        prevuAu: jour,
        reel: null,
      }),
    ),
  );
  return { planches: new Set(occupationsReelles({ occupations, journal, aujourdhui: jour }).flatMap((o) => (o.arracheeLe === undefined ? [] : [o.id]))), sansPlanche: arracheesSansPlanche(journal) };
}

async function reessayer<T>(perdue: (e: unknown) => boolean, action: () => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      return await action();
    } catch (e) {
      if (!perdue(e) || essai === ESSAIS) throw e;
    }
  }
}

/** Ce qu'un geste a écrit, ou s'apprête à écrire. */
interface Geste {
  readonly le: string;
  readonly saisies: readonly SaisieNotee[];
  readonly retirees: readonly EcritureSerie[];
}
const memoire = (): Storage | null => {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
};
function garder(fermeId: string, geste: Geste | null): void {
  try {
    if (geste === null) memoire()?.removeItem(cleGesteGroupe(fermeId));
    else memoire()?.setItem(cleGesteGroupe(fermeId), JSON.stringify(geste));
  } catch {
    // Stockage plein ou refusé : le geste reste annulable depuis le bandeau.
  }
}

/** Le dernier geste gardé sur ce téléphone pour cette ferme. */
function gesteLu(fermeId: string): Geste | null {
  try {
    const lu = JSON.parse(memoire()?.getItem(cleGesteGroupe(fermeId)) ?? 'null') as Partial<Geste> | null;
    return lu === null || typeof lu.le !== 'string' || !Array.isArray(lu.saisies) || !Array.isArray(lu.retirees) ? null : (lu as Geste);
  } catch {
    return null;
  }
}

/** Parmi ces cultures, celles encore au plan à qui ce retrait a pris une partie de leurs planches. */
async function retireesEnPartie(porte: PorteDonnees, fermeId: string, retirees: readonly EcritureSerie[]): Promise<ReadonlySet<string>> {
  const occupations = retirees.flatMap((r) => r.lignes.flatMap((l) => (l.table === 'occupation' && typeof l.apres.supprime_le === 'string' ? [{ id: l.id, le: l.apres.supprime_le }] : [])));
  if (occupations.length === 0) return new Set();
  const lignes = await porte.lire<{ readonly id: string }>(
    `SELECT DISTINCT s.id FROM json_each(?) j JOIN occupation o ON o.id = json_extract(j.value, '$.id') JOIN serie s ON s.id = o.serie_id
     WHERE +o.ferme_id = ? AND o.supprime_le = json_extract(j.value, '$.le') AND s.statut <> 'abandonnee' AND s.supprime_le IS NULL`,
    [JSON.stringify(occupations), fermeId],
  );
  return new Set(lignes.map((l) => l.id));
}

/** Les saisies de ce geste encore en vigueur, et les cultures encore retirées, en entier ou en partie. */
async function encoreLa(porte: PorteDonnees, fermeId: string, { saisies, retirees }: Pick<Geste, 'saisies' | 'retirees'>): Promise<ResteDuGeste> {
  const compter = async (sql: string, ids: readonly string[]): Promise<number> => (ids.length === 0 ? 0 : ((await porte.lire<{ readonly n: number }>(sql, [JSON.stringify(ids), fermeId]))[0]?.n ?? 0));
  return {
    // Corrigée depuis (sa date), une saisie compte encore ; annulée, non.
    notes: await compter(
      `SELECT count(*) AS n FROM evenement e WHERE e.id IN (SELECT value FROM json_each(?)) AND +e.ferme_id = ? AND NOT EXISTS (SELECT 1 FROM evenement r WHERE r.remplace_evenement_id = e.id AND r.remplace_sorte = 'annulation')`,
      saisies.map((s) => s.id),
    ),
    retirees: await compter(`SELECT count(*) AS n FROM serie WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ? AND statut = 'abandonnee' AND supprime_le IS NULL`, retirees.map((r) => r.serieId)),
    enPartie: (await retireesEnPartie(porte, fermeId, retirees)).size,
  };
}

export interface GesteGarde extends ResteDuGeste {
  /** 'AAAA-MM-JJ'. */
  readonly le: string;
  readonly annuler: () => Promise<string | null>;
}

/** Le dernier geste groupé de ce téléphone dans cette ferme, s'il en reste quelque chose à annuler. */
export async function gesteGarde(porte: PorteDonnees, fermeId: string, aujourdhui: string): Promise<GesteGarde | null> {
  const geste = gesteLu(fermeId);
  if (geste === null) return null;
  const reste = await encoreLa(porte, fermeId, geste);
  if (reste.notes + reste.retirees + reste.enPartie === 0) return null;
  return { le: geste.le, ...reste, annuler: () => defaireGeste(porte, fermeId, aujourdhui, geste) };
}

/** Les écritures d'une série, avec le formulaire : pas dans ce que Planches charge d'abord (T12). */
const series = () => import('../serie/ecritures.ts');
const contexteSerie = (porte: PorteDonnees, fermeId: string) => ({ porte, fermeId, maintenant: () => new Date() });

/** Rend le message de ce qui n'a pas pu revenir ; le geste reste alors gardé, pour ces cultures-là (T174). */
async function defaireGeste(porte: PorteDonnees, fermeId: string, aujourdhui: string, { le, saisies, retirees }: Geste): Promise<string | null> {
  await annulerEnsemble(porte, fermeId, aujourdhui, saisies);
  let laisse: string | null = null;
  const restent: EcritureSerie[] = [];
  const { defaireSerie } = await series();
  for (const r of retirees) {
    const dit = await defaireSerie(contexteSerie(porte, fermeId), r);
    if (typeof dit !== 'string') continue;
    laisse = dit;
    restent.push(r);
  }
  // Gardé seulement s'il reste vraiment de quoi recommencer.
  const encore = await encoreLa(porte, fermeId, { saisies: [], retirees: restent });
  garder(fermeId, encore.retirees + encore.enPartie === 0 ? null : { le, saisies: [], retirees: restent });
  return laisse;
}

/** Note ces arrachages et retire ces séries jamais plantées. */
export async function arracherEnsemble(porte: PorteDonnees, fermeId: string, aujourdhui: string, demandes: readonly ArrachageDemande[], jamaisPlantees: readonly string[] = []): Promise<ArrachagesNotes> {
  const notees: SaisieNotee[] = [];
  // Un retrait coupé la dernière fois se reprend, ou reste annulable avec ce geste-ci : ses planches ne s'oublient pas.
  const precedent = gesteLu(fermeId);
  const avant = precedent?.retirees ?? [];
  const coupes = await retireesEnPartie(porte, fermeId, avant);
  const retraits = new Map(avant.flatMap((r) => (coupes.has(r.serieId) ? [[r.serieId, r] as const] : [])));
  const faites: string[] = [];
  const planches = new Set<string>();
  const cultures = new Set<ArrachageDemande>();
  const ecartees = new Map<string, string>();
  let dejaRetirees = 0;
  let ecrit = false;
  // Rien d'écrit : rien à annuler, et le geste d'avant reste gardé.
  const annuler = async (): Promise<string | null> => (ecrit ? defaireGeste(porte, fermeId, aujourdhui, { le: aujourdhui, saisies: notees, retirees: [...retraits.values()] }) : null);
  /** Avant d'écrire : ce qui n'aura pas été écrit ne se retrouvera pas en base, et ne s'annulera pas. */
  const annoncer = (saisies: readonly SaisieNotee[], series: readonly EcritureSerie[]): void => {
    garder(fermeId, { le: aujourdhui, saisies: [...notees, ...saisies], retirees: [...new Map([...retraits, ...series.map((r) => [r.serieId, r] as const)]).values()] });
  };
  try {
    const morceaux = demandes.flatMap((d) => (d.planches.length <= PAR_SAISIE ? [{ ...d, demande: d }] : Array.from({ length: Math.ceil(d.planches.length / PAR_SAISIE) }, (_, k) => ({ ...d, planches: d.planches.slice(k * PAR_SAISIE, (k + 1) * PAR_SAISIE), demande: d }))));
    for (const paquet of paquets(morceaux, (d) => d.planches.length)) {
      const ecrits = await reessayer(
        (e) => e instanceof DejaFait,
        async () => {
          const deja = await dejaArrachees(porte, fermeId, paquet);
          const saisies = paquet.flatMap((d) => {
            const siennes = d.planches.filter((p) => !deja.planches.has(`${d.serieId}|${p.id}`));
            if (siennes.length > 0 && deja.sansPlanche.has(d.serieId)) {
              ecartees.set(d.serieId, d.libelle);
              return [];
            }
            // La date de l'arrachage est celle choisie : « Fait » écrit au jour de son contexte.
            return siennes.length === 0 ? [] : [{ demande: d.demande, ...preparerFait({ porte, fermeId, aujourdhui: d.date }, cultureArrachee(d.serieId, d.libelle, siennes), 'arrachage'), siennes }];
          });
          const lot = saisies.map(({ id, siennes }): SaisieNotee => ({ id, planches: siennes.length }));
          if (saisies.length > 0) {
            annoncer(lot, []);
            // Une seule vérification rendue par la porte suffit : elle contrôle ensuite chaque saisie d'après ce qui est écrit.
            await porte.ecrireEnsemble(saisies.flatMap((s) => s.ordres), saisies[0]?.verification);
            ecrit = true;
          }
          for (const s of saisies) {
            cultures.add(s.demande);
            for (const p of s.siennes) planches.add(p.id);
          }
          return lot;
        },
      );
      notees.push(...ecrits);
    }
    const { decouper, preparerAbandon, verifierJamaisPlantees } = await series();
    const abandons = [];
    for (const id of new Set(jamaisPlantees)) {
      const a = await preparerAbandon(contexteSerie(porte, fermeId), id, retraits.get(id));
      if (a === null || a.ordres.length === 0) dejaRetirees++;
      else abandons.push(a);
    }
    for (const paquet of paquets(abandons, (a) => a.ordres.length)) {
      const ecritures = paquet.map((a) => a.ecriture);
      annoncer([], ecritures);
      // Une série de plus de planches qu'un envoi n'en porte part en plusieurs ; à défaire dès le premier.
      for (const [k, ordres] of decouper(paquet.flatMap((a) => a.ordres), PAR_ENVOI).entries()) {
        await porte.ecrireEnsemble(ordres, verifierJamaisPlantees(fermeId, ecritures.map((e) => e.serieId)));
        ecrit = true;
        if (k === 0) for (const r of ecritures) retraits.set(r.serieId, r);
      }
      faites.push(...ecritures.map((r) => r.serieId));
    }
  } catch (e) {
    // Rien ne reste à moitié : ce qui était déjà parti s'annule. Impossible aussi : dit tel quel, et gardé pour plus tard.
    const laisse = await annuler().catch(() => 'pas annulé');
    if (laisse === null) {
      garder(fermeId, precedent);
      throw e;
    }
    const reste = await encoreLa(porte, fermeId, { saisies: notees, retirees: [...retraits.values()] }).catch(() => ({ notes: notees.length, retirees: faites.length, enPartie: 0 }));
    throw new GesteCoupe(reste, e);
  }
  if (faites.length > 0) {
    const siennes = await porte.lire<{ readonly id: string }>('SELECT DISTINCT emplacement_id AS id FROM occupation WHERE serie_id IN (SELECT value FROM json_each(?)) AND ferme_id = ?', [JSON.stringify(faites), fermeId]);
    for (const p of siennes) planches.add(p.id);
  }
  return { notes: cultures.size, retirees: faites.length, dejaRetirees, planches: planches.size, libres: await planchesLibres(porte, fermeId, aujourdhui, [...planches]), ecartees: [...ecartees].map(([serieId, libelle]) => ({ serieId, libelle })), annuler };
}

/** Annule ces saisies : en un envoi celles que rien n'a touchées depuis, une par une les autres. */
async function annulerEnsemble(porte: PorteDonnees, fermeId: string, aujourdhui: string, notees: readonly SaisieNotee[]): Promise<string | null> {
  const ctx: ContexteEcriture = { porte, fermeId, aujourdhui };
  const SQL_TOUCHEES = 'SELECT DISTINCT remplace_evenement_id AS id FROM evenement WHERE remplace_evenement_id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?';
  for (const paquet of paquets(notees, (n) => n.planches)) {
    await reessayer(
      (e) => e instanceof SaisiePlusEnVigueur,
      async () => {
        const liste = JSON.stringify(paquet.map((n) => n.id));
        const touchees = new Set((await porte.lire<{ readonly id: string }>(SQL_TOUCHEES, [liste, fermeId])).map((l) => l.id));
        const lignes = await porte.lire<{ readonly id: string; readonly date: string; readonly serie_id: string; readonly emplacement_ids: string }>(
          'SELECT id, date, serie_id, emplacement_ids FROM evenement WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ?',
          [liste, fermeId],
        );
        const intactes = lignes.filter((l) => !touchees.has(l.id));
        const ordres = intactes.map(
          (l): OrdreEcriture =>
            evenement(porte, {
              type: 'realise',
              date: l.date as DateCalendaire,
              source: 'tap',
              culture: { sorte: 'serie', serieId: l.serie_id as Id<'Serie'> },
              emplacementIds: JSON.parse(l.emplacement_ids) as Id<'Emplacement'>[],
              note: null,
              photos: [],
              remplaceEvenement: { sorte: 'annulation', evenementId: l.id as Id<'Evenement'> },
              detail: { etape: 'arrachage', quantiteReelle: null },
            }).ordre,
        );
        if (ordres.length > 0) {
          await porte.ecrireEnsemble(ordres, async (lire) => {
            const depuis = await lire<{ readonly id: string }>(SQL_TOUCHEES, [JSON.stringify(intactes.map((l) => l.id)), fermeId]);
            if (depuis.length > 0) throw new SaisiePlusEnVigueur('un de ces arrachages vient de changer');
          });
        }
        for (const id of touchees) await annulerArrachage(ctx.porte, fermeId, aujourdhui, id);
      },
    );
  }
  return null;
}
