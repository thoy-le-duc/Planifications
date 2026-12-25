/**
 * T143 — la ferme des questions, au format des tables (schéma local ; les tests MCP la recopient dans
 * Postgres). Aujourd'hui : mercredi 2026-06-10. Longueurs des planches : 30 m.
 *
 * Serre à légumes ⊃ E1 (P1…P4), E2 (P1) ; Champ Nord (N1, N2) ; Fraises hors-sol (G1, 20 pains).
 *   E1 P1 : tomates 30 m, 01/05 → 01/10          libre : 0 m
 *   E1 P2 : laitue 10 m à 5 m, 01/05 → 01/07     libre : 20 m (trous 0–5 et 15–30 : 15 m)
 *   E1 P3 : radis 12,5 m, 01/06 → 15/06          libre : 17,5 m ; semaine du 15 : 30 m
 *   E1 P4 : radis 8 m, 17/06 → 30/07             libre : 30 m ; semaine du 15 : 22 m
 *           (+ une occupation supprimée de 30 m, qui ne compte pas)
 *   E1 en tout : 67,5 m aujourd'hui, 72 m la semaine prochaine.
 *   E2 P1 : basilic à planter le 10/06 (30 m)    N1 : tomates 20 m    N2 : poireaux à planter le 10/06
 *   G1 : fraises sur 14 pains → 6 pains libres.
 *   Récoltes de fraises, semaine du 8 au 14 : 12,5 kg (08) + 4 kg (09, corrigée de 40) + 8 kg (10)
 *   = 24,5 kg, et 3 barquettes (10) ; une récolte de 50 kg annulée ; 100 kg le dimanche 07.
 *   Traitements : E1 P1 le 08/06, récolte à partir du 15/06 ; E2 P1 le 09/06, délai inconnu.
 *   Ferme voisine : une zone « E1 » de 100 m, des fraises (999 kg), « Verger-voisin ».
 */
export const AUJOURDHUI = '2026-06-10';
const CREE_LE = '2026-01-02T08:00:00.000Z';

const id = (n: number): string => `0192f0c1-0143-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const Q = {
  ferme: id(1),
  voisine: id(2),
  utilisateur: id(3),
  serre: id(10),
  e1: id(11),
  e2: id(12),
  champ: id(13),
  horsSol: id(14),
  p1: id(20),
  p2: id(21),
  p3: id(22),
  p4: id(23),
  e2p1: id(24),
  n1: id(25),
  n2: id(26),
  g1: id(27),
  tomate: id(30),
  radis: id(31),
  laitue: id(32),
  basilic: id(33),
  poireau: id(34),
  fraise: id(35),
  zoneVoisine: id(90),
  zoneVoisine2: id(91),
  plancheVoisine: id(92),
} as const;

export type Valeur = string | number | null;
export type Lignes = Readonly<Record<string, readonly Readonly<Record<string, Valeur>>[]>>;

/** Ordre d'écriture (clés étrangères). */
export const ORDRE = ['utilisateur', 'ferme', 'saison', 'zone', 'emplacement', 'famille', 'espece', 'itineraire', 'serie', 'occupation', 'produit_phyto', 'evenement'] as const;

const parametres = (mode: 'plant_achete' | 'semis_direct'): string =>
  JSON.stringify({
    mode,
    periodeUsage: null,
    typeAbri: 'serre',
    dureeAvantRecolteJours: 60,
    fenetreRecolteJours: 60,
    margeSecurite: 10,
    rendementAttendu: null,
    perenne: null,
    ...(mode === 'semis_direct'
      ? { densite: { facon: 'metre_lineaire', rangsParPlanche: 4, grainesParMetre: 40 }, grainesParPoquet: null }
      : { densite: { facon: 'ecartement', rangsParPlanche: 1, ecartementSurRangCm: 50 } }),
  });

export function fermeQuestions(): Lignes {
  const t: Record<string, Record<string, Valeur>[]> = {};
  const horo = { cree_le: CREE_LE, modifie_le: CREE_LE, supprime_le: null };
  const ajouter = (table: string, l: Record<string, Valeur>): void => {
    (t[table] ??= []).push({ ...l, ...horo });
  };

  ajouter('utilisateur', { id: Q.utilisateur, nom: 'Test questions' });
  for (const [ferme, nom] of [[Q.ferme, 'Ferme des questions'], [Q.voisine, 'Ferme voisine']] as const) {
    ajouter('ferme', { id: ferme, nom, fuseau_horaire: 'Europe/Paris', position: '{"latitude":44.35,"longitude":2.57}', unites: '{"longueur":"m","masse":"kg"}' });
  }
  const saisonDe = (f: string): string => id(f === Q.ferme ? 4 : 5);
  const familleDe = (f: string): string => id(f === Q.ferme ? 6 : 7);
  for (const f of [Q.ferme, Q.voisine] as const) {
    ajouter('saison', { id: saisonDe(f), ferme_id: f, nom: '2026', debut: '2026-01-01', fin: '2026-12-31' });
    ajouter('famille', { id: familleDe(f), ferme_id: f, nom: 'Diverses', delai_retour_minimal_ans: 2, delai_retour_conseille_ans: 3 });
  }
  const zone = (zid: string, ferme: string, nom: string, parente: string | null): void => {
    ajouter('zone', { id: zid, ferme_id: ferme, nom, zone_parente_id: parente, type_abri: 'serre', surface_m2: 300 });
  };
  zone(Q.serre, Q.ferme, 'Serre à légumes', null);
  zone(Q.e1, Q.ferme, 'E1', Q.serre);
  zone(Q.e2, Q.ferme, 'E2', Q.serre);
  zone(Q.champ, Q.ferme, 'Champ Nord', null);
  zone(Q.horsSol, Q.ferme, 'Fraises hors-sol', null);
  zone(Q.zoneVoisine, Q.voisine, 'E1', null);
  zone(Q.zoneVoisine2, Q.voisine, 'Verger-voisin', null);

  const planche = (pid: string, ferme: string, z: string, code: string, longueur: number, gouttiere = false): void => {
    ajouter('emplacement', {
      id: pid, ferme_id: ferme, zone_id: z, code, sorte: gouttiere ? 'gouttiere' : 'planche', longueur_m: longueur,
      largeur_m: gouttiere ? null : 0.8, nombre_places: null, nombre_pains: gouttiere ? 20 : null, actif_du: '2020-01-01', actif_au: null,
    });
  };
  planche(Q.p1, Q.ferme, Q.e1, 'P1', 30);
  planche(Q.p2, Q.ferme, Q.e1, 'P2', 30);
  planche(Q.p3, Q.ferme, Q.e1, 'P3', 30);
  planche(Q.p4, Q.ferme, Q.e1, 'P4', 30);
  planche(Q.e2p1, Q.ferme, Q.e2, 'P1', 30);
  planche(Q.n1, Q.ferme, Q.champ, 'N1', 30);
  planche(Q.n2, Q.ferme, Q.champ, 'N2', 30);
  planche(Q.g1, Q.ferme, Q.horsSol, 'G1', 20, true);
  planche(Q.plancheVoisine, Q.voisine, Q.zoneVoisine, 'P1', 100);

  const especeVoisine = { tomate: id(93), fraise: id(94) };
  const espece = (eid: string, ferme: string, nom: string): void => {
    ajouter('espece', { id: eid, ferme_id: ferme, famille_id: familleDe(ferme), nom, categorie: 'legume', perenne: 0, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null });
  };
  for (const [eid, nom] of [[Q.tomate, 'Tomate'], [Q.radis, 'Radis'], [Q.laitue, 'Laitue'], [Q.basilic, 'Basilic'], [Q.poireau, 'Poireau'], [Q.fraise, 'Fraise']] as const) espece(eid, Q.ferme, nom);
  espece(especeVoisine.tomate, Q.voisine, 'Tomate');
  espece(especeVoisine.fraise, Q.voisine, 'Fraise');

  const journal: Record<string, Valeur>[] = [];
  t.evenement = journal;
  let n = 100;
  const serie = (ferme: string, especeId: string, emplacementId: string, du: string, au: string, place: { longueur?: number; position?: number; pains?: number }, mode: 'plant_achete' | 'semis_direct' = 'plant_achete', faite = true): string => {
    const sid = id(n++);
    const itineraire = id(n++);
    ajouter('itineraire', { id: itineraire, ferme_id: ferme, espece_id: especeId, variete_id: null, nom: `Itinéraire ${String(n)}`, mode, parametres: parametres(mode) });
    ajouter('serie', {
      id: sid, ferme_id: ferme, saison_id: saisonDe(ferme), espece_id: especeId, variete_id: null, itineraire_id: itineraire, parametres: parametres(mode),
      ancre_type: mode === 'semis_direct' ? 'semis' : 'plantation', ancre_date: du, prevu_semis_pepiniere: null, prevu_mise_en_place: du,
      prevu_debut_recolte: au < '2026-07-15' ? au : '2026-07-15', prevu_fin_recolte: au, longueur_m: place.longueur ?? null, nombre_plants: place.longueur === undefined ? 42 : null, statut: faite ? 'en_cours' : 'prevue',
    });
    ajouter('occupation', {
      id: id(n++), ferme_id: ferme, emplacement_id: emplacementId, serie_id: sid, plantation_id: null, evenement_id: null,
      longueur_m: place.longueur ?? null, nombre_places: place.pains ?? null, position_m: place.position ?? null, prevu_du: du, prevu_au: au, reel_du: null, reel_au: null,
    });
    if (faite) evenement(ferme, 'realise', du, { etape: mode === 'semis_direct' ? 'semis_direct' : 'plantation', quantiteReelle: null }, sid, [emplacementId]);
    return sid;
  };
  function evenement(ferme: string, type: string, date: string, detail: Record<string, unknown>, serieId: string | null, emplacements: readonly string[], remplace?: { id: string; sorte: 'correction' | 'annulation' }): string {
    const eid = id(n++);
    const horodatage = `${date}T07:${String(n % 60).padStart(2, '0')}:00.000Z`;
    journal.push({
      id: eid, ferme_id: ferme, type, date, horodatage, auteur_id: Q.utilisateur, source: 'tap', serie_id: serieId, campagne_id: null,
      emplacement_ids: JSON.stringify(emplacements), note: null, photos: '[]', remplace_sorte: remplace?.sorte ?? null,
      remplace_evenement_id: remplace?.id ?? null, detail: JSON.stringify(detail), cree_le: horodatage, origine_id: null,
    });
    return eid;
  }

  serie(Q.ferme, Q.tomate, Q.p1, '2026-05-01', '2026-10-01', { longueur: 30 });
  serie(Q.ferme, Q.laitue, Q.p2, '2026-05-01', '2026-07-01', { longueur: 10, position: 5 });
  serie(Q.ferme, Q.radis, Q.p3, '2026-06-01', '2026-06-15', { longueur: 12.5 }, 'semis_direct');
  const radisP4 = serie(Q.ferme, Q.radis, Q.p4, '2026-06-17', '2026-07-30', { longueur: 8 }, 'semis_direct', false);
  serie(Q.ferme, Q.basilic, Q.e2p1, AUJOURDHUI, '2026-09-01', { longueur: 30 }, 'plant_achete', false);
  serie(Q.ferme, Q.tomate, Q.n1, '2026-05-15', '2026-10-01', { longueur: 20 });
  serie(Q.ferme, Q.poireau, Q.n2, AUJOURDHUI, '2026-11-01', { longueur: 30 }, 'plant_achete', false);
  const fraises = serie(Q.ferme, Q.fraise, Q.g1, '2026-03-01', '2026-11-01', { pains: 14 });
  serie(Q.voisine, especeVoisine.tomate, Q.plancheVoisine, '2026-05-01', '2026-10-01', { longueur: 7 });
  const fraisesVoisines = serie(Q.voisine, especeVoisine.fraise, Q.plancheVoisine, '2026-03-01', '2026-11-01', { longueur: 3 });

  // L'occupation supprimée de P4 (une série annulée).
  ajouter('occupation', { id: id(n++), ferme_id: Q.ferme, emplacement_id: Q.p4, serie_id: radisP4, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2026-06-01', prevu_au: '2026-09-01', reel_du: null, reel_au: null });
  const annulee = t.occupation?.at(-1);
  if (annulee !== undefined) annulee.supprime_le = CREE_LE;

  const recolte = (ferme: string, date: string, quantite: number, unite: string, serieId: string, planches: readonly string[], remplace?: { id: string; sorte: 'correction' | 'annulation' }): string =>
    evenement(ferme, 'recolte', date, { quantite, unite, categorie: null }, serieId, planches, remplace);
  recolte(Q.ferme, '2026-06-07', 100, 'kg', fraises, [Q.g1]);
  recolte(Q.ferme, '2026-06-08', 12.5, 'kg', fraises, [Q.g1]);
  const fausse = recolte(Q.ferme, '2026-06-09', 40, 'kg', fraises, [Q.g1]);
  recolte(Q.ferme, '2026-06-09', 4, 'kg', fraises, [Q.g1], { id: fausse, sorte: 'correction' });
  const defaite = recolte(Q.ferme, '2026-06-09', 50, 'kg', fraises, [Q.g1]);
  recolte(Q.ferme, '2026-06-09', 50, 'kg', fraises, [Q.g1], { id: defaite, sorte: 'annulation' });
  recolte(Q.ferme, AUJOURDHUI, 8, 'kg', fraises, [Q.g1]);
  recolte(Q.ferme, AUJOURDHUI, 3, 'barquette', fraises, [Q.g1]);
  recolte(Q.voisine, '2026-06-09', 999, 'kg', fraisesVoisines, [Q.plancheVoisine]);

  const produit = id(n++);
  ajouter('produit_phyto', { id: produit, ferme_id: Q.ferme, nom_commercial: 'Bouillie temoin', numero_amm: '2010427', substance_active: 'cuivre', delai_avant_recolte_jours: 7, utilisable_en_bio: 1, dose_maximale: null });
  const dose = { valeur: 2, unite: 'kg/ha' };
  evenement(Q.ferme, 'traitement', '2026-06-08', { produitPhytoId: produit, recolteAutoriseeLe: '2026-06-15', dose, surfaceTraiteeM2: 24 }, null, [Q.p1]);
  // Sans date de récolte : le serveur le refuse, seul un téléphone peut le porter (donnée abîmée).
  evenement(Q.ferme, 'traitement', '2026-06-09', { produitPhytoId: produit, dose, surfaceTraiteeM2: 24 }, null, [Q.e2p1]);
  return t;
}
