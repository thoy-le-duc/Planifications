/**
 * T182 — des pérennes SANS campagne (l'appli n'en crée pas), au 2026-09-30, en plus de la ferme de la dictée
 * (./ferme-dictee.ts). Données fictives.
 *   Asperges  A-01 … A-08 (rangs), plantées en 2019 ;
 *   Fraises   T2-P03 depuis 2024 (déjà dans la ferme du plan), et la serre 1 hors-sol, gouttières G-01 et G-02 ;
 *   Kiwis     K-01 … K-04 (rangs), plantés en 2019.
 * `fermeServeur` est ce que le serveur lirait de cette ferme (apps/api/src/dictee) : la vraie vérification du cœur
 * passe sur la réponse du « modèle », jamais appelé.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { expect } from 'vitest';
import { CREE_LE, EMPLACEMENT, ESPECE, FAMILLE, FERME, PLANTATION_FRAISE, SAISON, UTILISATEUR, ZONE } from '../../serie/test/ferme-serie.ts';
import { attendre, texte } from '../../serie/test/outils.ts';
import { BancDicter, JOUR } from './banc.tsx';
import { A, ajouterAsperges, codeRang } from './ferme-asperges.ts';
import { D } from './ferme-dictee.ts';
import { ajouterLigne } from './ferme-saisies.ts';

export const id = (n: number) => `0192f0c1-0182-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const P = {
  asperges: id(1),
  fraisesT2: PLANTATION_FRAISE,
  fraisesSerre: id(2),
  kiwis: id(3),
  kiwi: id(4),
  verger: id(5),
  serre1: id(6),
  gouttieres: [id(10), id(11)] as const,
  rangsKiwi: [id(20), id(21), id(22), id(23)] as const,
  bordelaise: id(30),
  autreFerme: id(40),
} as const;

/** Les rangs d'asperges plantés, de `de` à `a` (1 = A-01). */
export const rangs = (de = 1, a = 8): string[] => A.rangs.slice(de - 1, a);

export interface Plantation {
  readonly id: string;
  readonly espece: string;
  readonly planches: readonly string[];
  readonly plantee: string;
  readonly arrachee?: string;
  readonly supprimee?: boolean;
  readonly ferme?: string;
}

export async function planter(b: BancDicter, p: Plantation): Promise<void> {
  const ferme = p.ferme ?? FERME;
  await ajouterLigne(b, 'plantation', { id: p.id, ferme_id: ferme, espece_id: p.espece, variete_id: null, date_plantation: p.plantee, nombre_plants: 200, date_arrachage: p.arrachee ?? null, supprime_le: p.supprimee === true ? CREE_LE : null });
  for (const [i, planche] of p.planches.entries()) {
    await ajouterLigne(b, 'occupation', {
      id: id(0x1000 + Number.parseInt(p.id.slice(-4), 16) * 32 + i), ferme_id: ferme, emplacement_id: planche, serie_id: null, plantation_id: p.id, longueur_m: 30,
      prevu_du: p.plantee, prevu_au: p.arrachee ?? '9999-12-31', reel_du: p.plantee, reel_au: p.arrachee ?? null,
    });
  }
}

export async function campagne(b: BancDicter, cid: string, plantation: string, annee: number, debut: string, fin: string): Promise<void> {
  await ajouterLigne(b, 'campagne', { id: cid, ferme_id: FERME, plantation_id: plantation, annee, debut_recolte_prevu: debut, fin_recolte_prevue: fin, rendement_prevu: null });
}

/** Une série de fraises sur T2-P01, à côté des pérennes. */
export async function serieFraises(b: BancDicter): Promise<string> {
  const sid = id(0x200);
  await ajouterLigne(b, 'serie', { id: sid, ferme_id: FERME, saison_id: SAISON.s2026, espece_id: ESPECE.fraise, variete_id: null, itineraire_id: D.itTomate, parametres: JSON.stringify({ mode: 'plant_achete' }), ancre_type: 'plantation', ancre_date: '2026-08-01', prevu_mise_en_place: '2026-08-01', prevu_debut_recolte: '2026-09-01', prevu_fin_recolte: '2026-11-30', longueur_m: 30, statut: 'en_cours' });
  await ajouterLigne(b, 'occupation', { id: id(0x201), ferme_id: FERME, emplacement_id: EMPLACEMENT.t2p01, serie_id: sid, longueur_m: 30, prevu_du: '2026-08-01', prevu_au: '2026-11-30' });
  return sid;
}

/** Une récolte déjà notée au pavé : ni série ni campagne, ses planches seules. */
export async function recolteNotee(b: BancDicter, n: number, date: string, planches: readonly string[], quantite: number, unite = 'kg'): Promise<void> {
  await b.b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'recolte', ?, ?, ?, 'tap', NULL, NULL, ?, '[]', ?, ?)`,
    [id(0x300 + n), FERME, date, `${date}T07:00:00.000Z`, UTILISATEUR, JSON.stringify(planches), JSON.stringify({ quantite, unite, categorie: null }), CREE_LE],
  );
}

/** Un traitement à la bouillie, permis le 10/10 : sur des planches, ou sous une campagne sans planche. */
export async function traitement(b: BancDicter, n: number, planches: readonly string[], campagneId: string | null = null, ferme: string = FERME): Promise<void> {
  await b.b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'traitement', '2026-09-28', '2026-09-28T07:00:00.000Z', ?, 'tap', NULL, ?, ?, '[]', ?, ?)`,
    [id(0x400 + n), ferme, UTILISATEUR, campagneId, JSON.stringify(planches), JSON.stringify({ produitPhytoId: P.bordelaise, dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 24, cible: 'rouille', operateur: '', recolteAutoriseeLe: '2026-10-10' }), CREE_LE],
  );
}

const bancs: BancDicter[] = [];
export function fermerTout(): void {
  for (const b of bancs.splice(0)) b.fermer();
}

export async function bancPerennes(): Promise<BancDicter> {
  const b = await BancDicter.creer();
  bancs.push(b);
  await ajouterAsperges(b.b.base);
  await ajouterLigne(b, 'espece', { id: P.kiwi, ferme_id: FERME, famille_id: FAMILLE.rosacees, nom: 'Kiwi', categorie: 'petit_fruit', perenne: 1, unite_recolte: 'kg' });
  await ajouterLigne(b, 'zone', { id: P.verger, ferme_id: FERME, nom: 'Verger', type_abri: 'plein_champ', surface_m2: 500 });
  await ajouterLigne(b, 'zone', { id: P.serre1, ferme_id: FERME, nom: 'Serre 1', type_abri: 'hors_sol', surface_m2: 200 });
  const emplacement = (eid: string, zid: string, code: string, sorte: string) =>
    ajouterLigne(b, 'emplacement', { id: eid, ferme_id: FERME, zone_id: zid, code, sorte, longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2015-01-01', actif_au: null, remplace: '[]' });
  for (const [i, e] of P.rangsKiwi.entries()) await emplacement(e, P.verger, `K-0${String(i + 1)}`, 'rang');
  for (const [i, e] of P.gouttieres.entries()) await emplacement(e, P.serre1, `G-0${String(i + 1)}`, 'gouttiere');
  await planter(b, { id: P.asperges, espece: A.asperge, planches: rangs(), plantee: '2019-03-01' });
  await planter(b, { id: P.fraisesSerre, espece: ESPECE.fraise, planches: P.gouttieres, plantee: '2025-03-01' });
  await planter(b, { id: P.kiwis, espece: P.kiwi, planches: P.rangsKiwi, plantee: '2019-03-01' });
  await ajouterLigne(b, 'produit_phyto', { id: P.bordelaise, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: null, substance_active: 'cuivre', delai_avant_recolte_jours: 12, utilisable_en_bio: 1, dose_maximale: null });
  b.b.remiseAZero();
  return b;
}

/** Ce que le serveur lit de la ferme ; `asperges` : les rangs où une plantation est en terre aujourd'hui. */
export function fermeServeur(asperges: readonly string[] = rangs()): FermeDictee {
  const rang = (i: string, zoneId: string, code: string, espece: string | null, x: number) => ({ id: i, zoneId, code, rang: true, surPlan: { x, y: 100, capDeg: 0 }, occupee: espece !== null, especesEnPlace: espece === null ? [] : [espece] });
  return {
    zones: [{ id: D.serreE, nom: 'Serre à légumes E' }, { id: D.e1, nom: 'E1' }, { id: ZONE.tunnel2, nom: 'Tunnel 2' }, { id: A.zone, nom: 'Asperges' }, { id: P.verger, nom: 'Verger' }, { id: P.serre1, nom: 'Serre 1' }],
    emplacements: [
      ...D.planches.map((p, i) => ({ id: p, zoneId: D.e1, code: `P${String(i + 1)}` })),
      { id: EMPLACEMENT.t2p01, zoneId: ZONE.tunnel2, code: 'T2-P01' },
      { id: EMPLACEMENT.t2p03, zoneId: ZONE.tunnel2, code: 'T2-P03', occupee: true, especesEnPlace: [ESPECE.fraise] },
      ...P.gouttieres.map((g, i) => ({ id: g, zoneId: P.serre1, code: `G-0${String(i + 1)}`, occupee: true, especesEnPlace: [ESPECE.fraise] })),
      ...A.rangs.map((r, i) => rang(r, A.zone, codeRang(i), asperges.includes(r) ? A.asperge : null, 85.75 + 1.5 * i)),
      ...P.rangsKiwi.map((r, i) => rang(r, P.verger, `K-0${String(i + 1)}`, P.kiwi, 200 + 3 * i)),
    ],
    especes: [{ id: D.tomate, nom: 'Tomate' }, { id: D.radis, nom: 'Radis' }, { id: ESPECE.fraise, nom: 'Fraise', perenne: true }, { id: A.asperge, nom: 'Asperge', perenne: true }, { id: P.kiwi, nom: 'Kiwi', perenne: true }],
    varietes: [],
    itineraires: [],
  };
}

export type Mots = Readonly<Record<string, unknown>>;
export const recolter = (espece: string, quantite: number | null, unite: string | null = 'kg', plus: Mots = {}): Mots => ({ type: 'recolter', espece, quantite, unite, temps: 'passe', ...plus });

/** La phrase part, le « modèle » rend `modele`, le cœur du serveur le vérifie, l'écran propose. */
export async function dicter(b: BancDicter, phrase: string, modele: readonly Mots[], ferme: FermeDictee = fermeServeur()): Promise<void> {
  const r = verifierProposition({ actions: modele }, ferme, { aujourdhui: JOUR, ici: null });
  expect(r.ok, 'le cœur lit ces gestes').toBe(true);
  b.reponse = r.ok ? { ok: true, actions: r.actions } : { ok: true, actions: [] };
  await b.monter();
  await b.dicter(phrase);
  await attendre(() => b.lignes().length > 0, `proposition (message : ${texte(b.un('message-dictee'))})`);
  // Les lectures qui suivent la proposition (référence d'une quantité).
  await new Promise((f) => setTimeout(f, 30));
  await attendre(() => true, 'relecture');
}
