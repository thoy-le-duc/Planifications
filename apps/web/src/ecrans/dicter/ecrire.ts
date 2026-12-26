/**
 * T105 — « Valider » : toutes les écritures d'une dictée en UNE transaction, préparées par les chemins
 * existants (série de T12, plantation pérenne de T142, arrachage de T154, traitement de T52 (T143b), « Fait » et récolte de T13), source 'voix'. Tout ou rien ; « Annuler » de même.
 */
import { chaineDe } from '@planif/sync/fait-unique';
import type { EvenementPrepare, OrdreEcriture, PorteDonnees, VerificationEcriture } from '@planif/sync';
import {
  evenement,
  evenementDuJournal,
  preparerAnnulation,
  preparerFait,
  preparerRecolte,
  preparerTravailFait,
  SaisiePlusEnVigueur,
  type ContexteEcriture,
  type SaisiePreparee,
} from '../aujourdhui/ecritures.ts';
import { ecrireOuConvertir } from '../hors-sol/convertir.ts';
import type { Culture } from '../aujourdhui/calculs.ts';
import { ordresSuppression, preparerCreation } from '../serie/ecritures.ts';
import { ordresPlantation, preparerArrachages, preparerSuppression, type Changement, type DemandeArrachage } from '../plantation/ecritures.ts';
import { preparerAnnulationTraitements, preparerLotTraitement, type LotPrepare } from '../aujourdhui/traitement/donnees.ts';
import type { Ecriture } from './analyse.ts';
import type { Preuve } from './attente.ts';

export interface EcrituresLigne {
  readonly date: string;
  readonly ecritures: readonly Ecriture[];
}

/** La base a rendu une erreur et ne se relit pas : on ne sait pas si le lot est écrit. */
export class EcritureIncertaine extends Error {}

/** Un lot préparé : les séries créées, les saisies, et leurs ordres. */
class Lot {
  readonly series: string[] = [];
  readonly plantations: string[] = [];
  arrachage: (Changement & { readonly arracheeId: string | null }) | null = null;
  readonly saisies: { readonly id: string; readonly ctx: ContexteEcriture }[] = [];
  /** T143b : les traitements écrits, et le jour où ils le sont ; T143d : les saisies de terrain, annulées de même. */
  readonly traitements: { readonly id: string; readonly jour: string }[] = [];
  private readonly ordres: OrdreEcriture[] = [];
  private readonly verifications: VerificationEcriture[] = [];

  ajouterOrdres(ordres: readonly OrdreEcriture[]): void {
    this.ordres.push(...ordres);
  }
  ajouterSaisie(ctx: ContexteEcriture, s: SaisiePreparee): void {
    this.ordres.push(...s.ordres);
    if (s.verification !== undefined) this.verifications.push(s.verification);
    this.saisies.push({ id: s.id, ctx });
  }
  ajouterTraitements(t: LotPrepare, jour: string): void {
    this.ordres.push(...t.ordres);
    this.verifications.push(t.verification);
    this.traitements.push(...t.ids.map((id) => ({ id, jour })));
  }
  ajouterTerrain(e: EvenementPrepare, jour: string): void {
    this.ordres.push(e.ordre);
    if (e.verification !== undefined) this.verifications.push(e.verification);
    this.traitements.push({ id: e.id, jour });
  }
  /** Rend ce qui a dû être converti (T152), null si rien. */
  ecrire(porte: PorteDonnees): Promise<string | null> {
    return ecrireOuConvertir(porte, this.ordres, async (lire) => {
      for (const verifier of this.verifications) await verifier(lire);
    });
  }
}

/** Le lot est-il dans la base ? Une transaction : une seule de ses lignes suffit à le dire. Base muette : EcritureIncertaine. */
export async function estEcrit(porte: PorteDonnees, { table, id, arrachee }: Preuve): Promise<boolean> {
  try {
    return (await porte.lire(`SELECT id FROM ${table} WHERE id = ?${arrachee === true ? ' AND date_arrachage IS NOT NULL' : ''}`, [id])).length > 0;
  } catch (cause) {
    throw new EcritureIncertaine('écriture incertaine', { cause });
  }
}

async function preparer(porte: PorteDonnees, fermeId: string, lignes: readonly EcrituresLigne[]): Promise<Lot> {
  const lot = new Lot();
  const series = { porte, fermeId, maintenant: () => new Date() };
  const articles = new Map<string, string>();
  const arrachages: DemandeArrachage[] = [];
  for (const { date, ecritures } of lignes) {
    const ctx: ContexteEcriture = { porte, fermeId, aujourdhui: date, source: 'voix' };
    for (const e of ecritures) {
      switch (e.sorte) {
        case 'serie': {
          const rotationAcceptee = e.rotation === null ? null : JSON.stringify({ famille: e.rotation.famille, delai_ans: e.rotation.delaiAns, le: new Date().toISOString() });
          const { id, ordres } = preparerCreation(series, { ...e.serie, rotationAcceptee });
          lot.series.push(id);
          lot.ajouterOrdres(ordres);
          if (e.etape !== null) lot.ajouterSaisie(ctx, preparerFait(ctx, { ...e.culture, cible: { sorte: 'serie', serieId: id }, cibleId: id } as Culture, e.etape));
          break;
        }
        case 'plantation': {
          const { id, ordres } = ordresPlantation(fermeId, e.plantation);
          lot.plantations.push(id);
          lot.ajouterOrdres(ordres);
          break;
        }
        case 'arrachage':
          arrachages.push(...e.arrachages);
          break;
        case 'fait':
          lot.ajouterSaisie(ctx, preparerFait(ctx, e.culture, e.etape));
          break;
        case 'recolte':
          lot.ajouterSaisie(ctx, await preparerRecolte(ctx, e.culture, e.quantite, e.unite, e.note, articles));
          break;
        case 'traitement':
          lot.ajouterTraitements(preparerLotTraitement(porte, [e.saisie], e.jour, 'voix').lot, e.jour);
          break;
        case 'terrain':
          lot.ajouterTerrain(evenement(porte, e.saisie), e.saisie.date);
          break;
        case 'travail': {
          const { tache, culture } = e.tache;
          if (tache.etape === 'travail') lot.ajouterSaisie(ctx, preparerTravailFait(ctx, culture, tache.travail, tache.datePrevue));
          else if (tache.etape !== 'debut_recolte') lot.ajouterSaisie(ctx, preparerFait(ctx, culture, tache.etape));
          break;
        }
      }
    }
  }
  // Ensemble : deux lignes peuvent arracher deux parties de la même plantation.
  if (arrachages.length > 0) {
    lot.arrachage = await preparerArrachages(porte, arrachages);
    lot.ajouterOrdres(lot.arrachage.ordres);
  }
  return lot;
}

/** Défait tout le lot, en une transaction ; ce qui est déjà défait (ici ou ailleurs) est laissé. */
async function defaire(porte: PorteDonnees, fermeId: string, fait: Lot): Promise<string | null> {
  const lot = new Lot();
  // Les récoltes que ce lot annule n'empêchent pas d'annuler la plantation (T178).
  const annulees = new Set<string>();
  for (const { id, ctx } of fait.saisies) {
    const ev = await evenementDuJournal(ctx, id);
    if (ev === null) continue;
    try {
      lot.ajouterSaisie(ctx, await preparerAnnulation(ctx, ev));
      annulees.add((await chaineDe((sql, p) => porte.lire(sql, p), fermeId, id)).enVigueur ?? id);
    } catch (e) {
      if (!(e instanceof SaisiePlusEnVigueur)) throw e;
    }
  }
  for (const { id, jour } of fait.traitements) {
    // Annulé ou corrigé ailleurs depuis : la ligne en vigueur de sa chaîne, s'il en reste une.
    const { annulee, enVigueur } = await chaineDe((sql, p) => porte.lire(sql, p), fermeId, id);
    if (!annulee && enVigueur !== null) lot.ajouterTraitements(await preparerAnnulationTraitements(porte, fermeId, [enVigueur], jour, false), jour);
  }
  for (const id of fait.series) lot.ajouterOrdres(await ordresSuppression({ porte, fermeId, maintenant: () => new Date() }, id));
  lot.ajouterOrdres((await preparerSuppression(porte, fait.plantations, { annulees, ...(fait.arrachage === null ? {} : { gestes: fait.arrachage.annulation }) })).ordres);
  if (fait.arrachage !== null) lot.ajouterOrdres(await fait.arrachage.retablir());
  return lot.ecrire(porte);
}

/**
 * Écrit tout le lot ; rend de quoi le défaire. Un rejet ordinaire veut dire « rien n'est écrit » : après
 * une erreur, la base est relue (l'écriture a pu passer malgré elle) ; si elle ne répond pas,
 * EcritureIncertaine. `avant` reçoit la preuve du lot juste avant de l'écrire.
 */
export async function ecrireDictee(porte: PorteDonnees, fermeId: string, lignes: readonly EcrituresLigne[], avant: (preuve: Preuve) => void): Promise<() => Promise<string | null>> {
  const lot = await preparer(porte, fermeId, lignes);
  const preuve = ((): Preuve => {
    if (lot.series[0] !== undefined) return { table: 'serie', id: lot.series[0] };
    if (lot.plantations[0] !== undefined) return { table: 'plantation', id: lot.plantations[0] };
    if (lot.saisies[0] === undefined && lot.traitements[0] === undefined && lot.arrachage?.arracheeId != null) return { table: 'plantation', id: lot.arrachage.arracheeId, arrachee: true };
    return { table: 'evenement', id: (lot.saisies[0] ?? lot.traitements[0])?.id ?? '' };
  })();
  avant(preuve);
  try {
    await lot.ecrire(porte);
  } catch (erreur) {
    if (!(await estEcrit(porte, preuve))) throw erreur;
  }
  return () => defaire(porte, fermeId, lot);
}
