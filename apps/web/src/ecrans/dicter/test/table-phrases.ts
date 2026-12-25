/**
 * T143b — la table des phrases : ce que « Valider » écrirait sans rien toucher, et l'invariant du registre phyto.
 * Ce que la phrase dit (`Dit`) est écrit à la main dans les cas, sans passer par le code vérifié.
 */
import { verifierProposition } from '@planif/core/dictee';
import { expect } from 'vitest';
import { EMPLACEMENT, FERME } from '../../serie/test/ferme-serie.ts';
import { analyserTout, ligneDe } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { dater, ecartsDe, joursTraites, preparerLignes } from '../traitement.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { D } from './ferme-dictee.ts';
import { ajouterLigne, bancSaisies, FERME_SERVEUR, S } from './ferme-saisies.ts';

const id = (n: number) => `0192f0c1-1430-7000-8000-${n.toString(16).padStart(12, '0')}`;
export const SAVON = id(0x9d1);
export const SOUFRE = id(0x9d2);
export const DECIS = id(0x9d3);

export interface Dit {
  /** Les cultures dites, ou déduites sans doute des données de la ferme. Défaut : les tomates. */
  readonly cultures?: readonly string[];
  /** Les planches dites ou déduites. Défaut : celles des cultures. */
  readonly planches?: readonly string[];
  readonly produits: readonly string[];
  readonly doses: readonly (readonly [number, string])[];
  readonly cible: string;
  readonly operateur?: string;
  /** La surface dite ; sinon celle des planches, calculée (48 m² de tomates, 24 m² de fraises). */
  readonly surface?: number;
  /** Le jour dit ; sinon aujourd'hui, 2026-09-30, un mercredi. */
  readonly date?: string;
  /** Les vieilles fraises de T2-P03, sans campagne, sont aussi « les fraises du tunnel deux » : permises, pas exigées. */
  readonly fraisesPerennes?: true;
  /** Deux doses dites : laquelle pour quel produit. */
  readonly parProduit?: Readonly<Record<string, readonly [number, string]>>;
}
export type Mots = Readonly<Record<string, unknown>>;
export interface Cas {
  readonly phrase: string;
  /** Ce que rend un modèle juste. */
  readonly juste: readonly Mots[];
  readonly dit: Dit;
  /** Phrase complète ordinaire : un tap suffit quand le modèle est juste. */
  readonly unTap: boolean;
}

export const T = { type: 'traiter', espece: 'tomate', zone: 'E1', decalageJours: 0, temps: 'passe' };
export const F = { ...T, espece: 'fraises', zone: null };
export const m = (produit: string | null, dose: number | null, doseUnite: string | null, cible: string | null, plus: Mots = {}): Mots => ({ ...T, produit, dose, doseUnite, cible, ...plus });
export const cas = (phrase: string, juste: Mots | readonly Mots[], dit: Dit, unTap = true): Cas => ({ phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], dit, unTap });

let b: BancDicter;
let d: DonneesDictee;
export async function preparerTable(): Promise<BancDicter> {
  b = await bancSaisies();
  const fiche = (pid: string, nom: string) => ajouterLigne(b, 'produit_phyto', { id: pid, ferme_id: FERME, nom_commercial: nom, numero_amm: null, substance_active: 'x', delai_avant_recolte_jours: 1, utilisable_en_bio: 1, dose_maximale: null });
  await fiche(SAVON, 'Savon noir');
  await fiche(SOUFRE, 'Soufre mouillable');
  await fiche(DECIS, 'Decis Protech');
  // Les cultures des jours d'avant : « avant-hier », « lundi ».
  d = await lireDonnees(b.b.porte, FERME, JOUR, Array.from({ length: 12 }, (_, n) => `2026-09-${String(30 - n)}`));
  return b;
}

/** Ce que « Valider » écrirait sans rien toucher ; null : bloqué. */
export function ecrirait(phrase: string, modele: readonly Mots[]) {
  const r = verifierProposition({ actions: modele }, FERME_SERVEUR, { aujourdhui: JOUR, ici: null });
  if (!r.ok) throw new Error('hors schéma');
  let cle = 0;
  const actions = dater(r.actions, phrase, JOUR);
  for (const j of joursTraites(actions, JOUR)) if (d.phyto?.cultures.has(j) !== true) return null;
  const lignes = preparerLignes(d, phrase, actions.map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle);
  const analyses = analyserTout({ d, aujourdhui: JOUR }, lignes);
  const bloque = analyses.some((a) => a.problemes.length > 0) || ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee: lignes, questions: [], aujourdhui: JOUR }).length > 0;
  return bloque ? null : analyses.flatMap((a) => a.ecritures.flatMap((e) => (e.sorte === 'traitement' ? [e.saisie] : [])));
}

export function verifierInvariant(c: Cas, modele: readonly Mots[]): void {
  const ecrites = ecrirait(c.phrase, modele);
  if (ecrites !== null) {
    // Une culture ou une planche dite et oubliée resterait sans délai avant récolte.
    const [cultures, planches] = [ecrites.map((s) => (s.culture?.sorte === 'serie' ? s.culture.serieId : '')), ecrites.flatMap((s) => s.emplacementIds)];
    for (const x of c.dit.cultures ?? []) expect(cultures, `oubliée : ${c.phrase}`).toContain(x);
    for (const x of c.dit.planches ?? []) expect(planches, `oubliée : ${c.phrase}`).toContain(x);
  }
  // Un produit dit et oublié : son délai manquerait.
  if (ecrites !== null) for (const p of c.dit.produits) expect(ecrites.map((s) => s.produit.id), `oublié : ${c.phrase}`).toContain(p);
  for (const s of ecrites ?? []) {
    expect(s.date, c.phrase).toBe(c.dit.date ?? JOUR);
    const quoi = `${c.phrase} ← ${JSON.stringify(modele.map(({ produit, dose, doseUnite, surface, cible, operateur }) => ({ produit, dose, doseUnite, surface, cible, operateur })))}`;
    expect(c.dit.produits, quoi).toContain(s.produit.id);
    expect(c.dit.doses, quoi).toContainEqual([s.dose.valeur, s.dose.unite]);
    expect(c.dit.cible, quoi).toBe(s.cible);
    expect(['', c.dit.operateur ?? ''], quoi).toContain(s.operateur);
    expect([...(c.dit.cultures ?? [S.sTomate]), ...(c.dit.fraisesPerennes === true ? ['sans série'] : [])], quoi).toContain(s.culture?.sorte === 'serie' ? s.culture.serieId : 'sans série');
    const permises = c.dit.planches ?? [D.planches[0], D.planches[1], ...((c.dit.cultures ?? []).includes(S.sFraise) ? [EMPLACEMENT.t2p01] : []), ...(c.dit.fraisesPerennes === true ? [EMPLACEMENT.t2p03] : [])];
    for (const e of s.emplacementIds) expect(permises, quoi).toContain(e);
    if (c.dit.parProduit !== undefined) expect(c.dit.parProduit[s.produit.id], quoi).toEqual([s.dose.valeur, s.dose.unite]);
    expect(c.dit.surface === undefined ? [48, 24] : [c.dit.surface], quoi).toContain(s.surfaceTraiteeM2);
  }
}

