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
import { DejaFait, evenementVerifie, preparerFait, SaisiePlusEnVigueur, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import type { EcritureSerie } from '../serie/ecritures.ts';
import { annulerArrachage, cultureArrachee } from './arrachage-serie.ts';
import { cleGesteGroupe } from './cle-instantane.ts';
import { planchesLibres } from './finies-journal.ts';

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
  readonly annuler: () => Promise<string | null>;
}

/** Le geste s'est coupé et n'a pas pu être défait : `notes` arrachages et `retirees` cultures sont écrits. */
export class GesteCoupe extends Error {
  readonly notes: number;
  readonly retirees: number;
  constructor(notes: number, retirees: number, cause: unknown) {
    super('geste groupé coupé en route', { cause });
    this.name = 'GesteCoupe';
    this.notes = notes;
    this.retirees = retirees;
  }
}

/** Lignes par transaction : un envoi du téléphone au serveur, qui en refuse plus de 500. Une saisie en écrit une, et une par planche. */
const PAR_ENVOI = 400;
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

/** Planches déjà arrachées de ces séries : « série|planche ». */
async function dejaArrachees(porte: PorteDonnees, fermeId: string, demandes: readonly ArrachageDemande[]): Promise<ReadonlySet<string>> {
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
  return new Set(occupationsReelles({ occupations, journal, aujourdhui: jour }).flatMap((o) => (o.arracheeLe === undefined ? [] : [o.id])));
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

/** Les saisies de ce geste encore en vigueur, et les cultures encore retirées. */
async function encoreLa(porte: PorteDonnees, fermeId: string, { saisies, retirees }: Pick<Geste, 'saisies' | 'retirees'>): Promise<{ readonly notes: number; readonly retirees: number }> {
  const compter = async (sql: string, ids: readonly string[]): Promise<number> => (ids.length === 0 ? 0 : ((await porte.lire<{ readonly n: number }>(sql, [JSON.stringify(ids), fermeId]))[0]?.n ?? 0));
  return {
    // Corrigée depuis (sa date), une saisie compte encore ; annulée, non.
    notes: await compter(
      `SELECT count(*) AS n FROM evenement e WHERE e.id IN (SELECT value FROM json_each(?)) AND +e.ferme_id = ? AND NOT EXISTS (SELECT 1 FROM evenement r WHERE r.remplace_evenement_id = e.id AND r.remplace_sorte = 'annulation')`,
      saisies.map((s) => s.id),
    ),
    retirees: await compter(`SELECT count(*) AS n FROM serie WHERE id IN (SELECT value FROM json_each(?)) AND +ferme_id = ? AND statut = 'abandonnee' AND supprime_le IS NULL`, retirees.map((r) => r.serieId)),
  };
}

export interface GesteGarde {
  /** 'AAAA-MM-JJ'. */
  readonly le: string;
  readonly notes: number;
  readonly retirees: number;
  readonly annuler: () => Promise<string | null>;
}

/** Le dernier geste groupé de ce téléphone dans cette ferme, s'il en reste quelque chose à annuler. */
export async function gesteGarde(porte: PorteDonnees, fermeId: string, aujourdhui: string): Promise<GesteGarde | null> {
  let geste: Geste;
  try {
    const lu = JSON.parse(memoire()?.getItem(cleGesteGroupe(fermeId)) ?? 'null') as Partial<Geste> | null;
    if (lu === null || typeof lu.le !== 'string' || !Array.isArray(lu.saisies) || !Array.isArray(lu.retirees)) return null;
    geste = lu as Geste;
  } catch {
    return null;
  }
  const reste = await encoreLa(porte, fermeId, geste);
  if (reste.notes + reste.retirees === 0) return null;
  return { le: geste.le, ...reste, annuler: () => defaireGeste(porte, fermeId, aujourdhui, geste) };
}

/** Les écritures d'une série, avec le formulaire : pas dans ce que Planches charge d'abord (T12). */
const series = () => import('../serie/ecritures.ts');
const contexteSerie = (porte: PorteDonnees, fermeId: string) => ({ porte, fermeId, maintenant: () => new Date() });

async function defaireGeste(porte: PorteDonnees, fermeId: string, aujourdhui: string, { saisies, retirees }: Pick<Geste, 'saisies' | 'retirees'>): Promise<string | null> {
  await annulerEnsemble(porte, fermeId, aujourdhui, saisies);
  let laisse: string | null = null;
  const { defaireSerie } = await series();
  for (const r of retirees) {
    const dit = await defaireSerie(contexteSerie(porte, fermeId), r);
    if (typeof dit === 'string') laisse = dit;
  }
  garder(fermeId, null);
  return laisse;
}

/** Note ces arrachages et retire ces séries jamais plantées. */
export async function arracherEnsemble(porte: PorteDonnees, fermeId: string, aujourdhui: string, demandes: readonly ArrachageDemande[], jamaisPlantees: readonly string[] = []): Promise<ArrachagesNotes> {
  const notees: SaisieNotee[] = [];
  const retirees: EcritureSerie[] = [];
  const planches = new Set<string>();
  const annuler = (): Promise<string | null> => defaireGeste(porte, fermeId, aujourdhui, { saisies: notees, retirees });
  /** Avant d'écrire : ce qui n'aura pas été écrit ne se retrouvera pas en base, et ne s'annulera pas. */
  const annoncer = (saisies: readonly SaisieNotee[], series: readonly EcritureSerie[]): void => {
    garder(fermeId, { le: aujourdhui, saisies: [...notees, ...saisies], retirees: [...retirees, ...series] });
  };
  try {
    for (const paquet of paquets(demandes, (d) => d.planches.length)) {
      const ecrits = await reessayer(
        (e) => e instanceof DejaFait,
        async () => {
          const deja = await dejaArrachees(porte, fermeId, paquet);
          const saisies = paquet.flatMap((d) => {
            const siennes = d.planches.filter((p) => !deja.has(`${d.serieId}|${p.id}`));
            // La date de l'arrachage est celle choisie : « Fait » écrit au jour de son contexte.
            return siennes.length === 0 ? [] : [{ ...preparerFait({ porte, fermeId, aujourdhui: d.date }, cultureArrachee(d.serieId, d.libelle, siennes), 'arrachage'), siennes }];
          });
          const lot = saisies.map(({ id, siennes }): SaisieNotee => ({ id, planches: siennes.length }));
          if (saisies.length > 0) {
            annoncer(lot, []);
            // Une seule vérification rendue par la porte suffit : elle contrôle ensuite chaque saisie d'après ce qui est écrit.
            await porte.ecrireEnsemble(saisies.flatMap((s) => s.ordres), saisies[0]?.verification);
          }
          for (const s of saisies) for (const p of s.siennes) planches.add(p.id);
          return lot;
        },
      );
      notees.push(...ecrits);
    }
    const { preparerAbandon, verifierJamaisPlantees } = await series();
    const abandons = [];
    for (const id of new Set(jamaisPlantees)) {
      const a = await preparerAbandon(contexteSerie(porte, fermeId), id);
      if (a !== null) abandons.push(a);
    }
    for (const paquet of paquets(abandons, (a) => a.ordres.length)) {
      const ecritures = paquet.map((a) => a.ecriture);
      annoncer([], ecritures);
      await porte.ecrireEnsemble(paquet.flatMap((a) => a.ordres), verifierJamaisPlantees(fermeId, ecritures.map((e) => e.serieId)));
      retirees.push(...ecritures);
    }
  } catch (e) {
    // Rien ne reste à moitié : ce qui était déjà parti s'annule. Impossible aussi : dit tel quel, et gardé pour plus tard.
    try {
      await annuler();
    } catch {
      throw new GesteCoupe(notees.length, retirees.length, e);
    }
    throw e;
  }
  if (retirees.length > 0) {
    const siennes = await porte.lire<{ readonly id: string }>('SELECT DISTINCT emplacement_id AS id FROM occupation WHERE serie_id IN (SELECT value FROM json_each(?)) AND ferme_id = ?', [JSON.stringify(retirees.map((r) => r.serieId)), fermeId]);
    for (const p of siennes) planches.add(p.id);
  }
  return { notes: notees.length, retirees: retirees.length, planches: planches.size, libres: await planchesLibres(porte, fermeId, aujourdhui, [...planches]), annuler };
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
            evenementVerifie(porte, {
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
