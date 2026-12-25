/**
 * T157 — noter d'un coup l'arrachage de plusieurs cultures finies, chacune à sa date, et tout annuler de même. Mêmes
 * règles qu'un tap « Arraché ? » (./arrachage-serie.ts) : un réalisé par série au journal, jamais deux fois la même
 * planche (relu avant, vérifié dans la transaction). Au-delà de ce qu'un envoi accepte, plusieurs transactions.
 * Chargé au premier enregistrement.
 */
import { occupationsReelles, type DateCalendaire, type Id, type Occupation } from '@planif/core';
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { lireSaisies } from '@planif/sync/dates-reelles';
import { DejaFait, evenementVerifie, preparerFait, SaisiePlusEnVigueur, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import { annulerArrachage, cultureArrachee } from './arrachage-serie.ts';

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
  readonly annuler: () => Promise<string | null>;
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

export async function arracherEnsemble(porte: PorteDonnees, fermeId: string, aujourdhui: string, demandes: readonly ArrachageDemande[]): Promise<ArrachagesNotes> {
  const notees: SaisieNotee[] = [];
  const annuler = (): Promise<string | null> => annulerEnsemble(porte, fermeId, aujourdhui, notees);
  for (const paquet of paquets(demandes, (d) => d.planches.length)) {
    try {
      const ecrits = await reessayer(
        (e) => e instanceof DejaFait,
        async () => {
          const deja = await dejaArrachees(porte, fermeId, paquet);
          const saisies = paquet.flatMap((d) => {
            const planches = d.planches.filter((p) => !deja.has(`${d.serieId}|${p.id}`));
            // La date de l'arrachage est celle choisie : « Fait » écrit au jour de son contexte.
            return planches.length === 0 ? [] : [{ ...preparerFait({ porte, fermeId, aujourdhui: d.date }, cultureArrachee(d.serieId, d.libelle, planches), 'arrachage'), planches: planches.length }];
          });
          if (saisies.length > 0) {
            // Une seule vérification rendue par la porte suffit : elle contrôle ensuite chaque saisie d'après ce qui est écrit.
            await porte.ecrireEnsemble(saisies.flatMap((s) => s.ordres), saisies[0]?.verification);
          }
          return saisies.map(({ id, planches }): SaisieNotee => ({ id, planches }));
        },
      );
      notees.push(...ecrits);
    } catch (e) {
      // Rien ne reste à moitié : ce qui était déjà parti s'annule.
      if (notees.length > 0) await annuler();
      throw e;
    }
  }
  return { notes: notees.length, annuler };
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
