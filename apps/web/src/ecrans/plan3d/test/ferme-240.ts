/**
 * Ferme fictive de T122a : 240 planches de 50 m sous huit grandes serres à cinq chapelles, onze cultures à des stades décalés, plus de
 * huit planches sur dix cultivées en pleine saison ; et, en plein champ, douze rangs d'asperges de 150 m. Aucune donnée réelle : noms, dates et cultures sont inventés. Sert à régler et
 * mesurer la 3D à l'échelle d'une vraie ferme : page /diagnostic/amorcer.html?jeu=ferme-240 (src/donnees/amorcer.ts).
 */
import { TABLES_LOCALES, type BaseLocale, type NomTableLocale } from '@planif/sync';

type LigneLocale = Readonly<Record<string, string | number | null>>;
const id = (n: number): string => `0192f0c1-2400-7000-8000-${n.toString(16).padStart(12, '0')}`;
const UTILISATEUR = id(1);
const FERME = id(2);
const SERRES = 8;
const PLANCHES_PAR_SERRE = 30;
const PAS_PLANCHES_M = 1.3;
const LONGUEUR_M = 50;
const SERRE = { longueur: 54, largeur: 40, hauteur: 4.6 } as const;

/** Espèce, rangs, écartement (cm), jour de la première mise en place (1 = 1er janvier), jours avant récolte, jours de récolte. */
const CULTURES = [
  ['Tomate', 2, 50, 95, 75, 100],
  ['Laitue', 4, 30, 120, 45, 20],
  ['Carotte', 5, 5, 100, 80, 30],
  ['Concombre', 2, 50, 115, 50, 80],
  ['Chou pommé', 3, 45, 110, 75, 30],
  ['Radis', 6, 5, 140, 30, 15],
  ['Courgette', 1, 90, 125, 45, 70],
  ['Oignon', 4, 10, 85, 110, 25],
  ['Poireau', 3, 12, 150, 100, 60],
  ['Aubergine', 2, 50, 130, 65, 80],
  ['Betterave', 4, 10, 115, 70, 40],
] as const;

/** `couverture` (T128) : celle des serres, avec un hangar solaire ; nulle : la ferme d'avant. */
export function ferme240(annee: number, couverture: string | null = null): { readonly utilisateurId: string; readonly fermeId: string; readonly lignes: Readonly<Partial<Record<NomTableLocale, readonly LigneLocale[]>>> } {
  const cree = `${String(annee)}-01-01T08:00:00.000Z`;
  const horo = { cree_le: cree, modifie_le: cree, supprime_le: null };
  const jour = (n: number): string => new Date(Date.UTC(annee, 0, n)).toISOString().slice(0, 10);
  const lignes: Partial<Record<NomTableLocale, LigneLocale[]>> = {};
  const ajouter = (table: NomTableLocale, l: LigneLocale): void => {
    (lignes[table] ??= []).push(l);
  };
  const origine = '{"latitude":46.5,"longitude":2.5}';
  ajouter('utilisateur', { id: UTILISATEUR, nom: 'Maraîcher fictif (240 planches)', ...horo });
  ajouter('ferme', { id: FERME, nom: 'Ferme fictive, 240 planches', fuseau_horaire: 'Europe/Paris', position: origine, origine_plan: origine, unites: '{"longueur":"m","masse":"kg"}', ...horo });
  ajouter('membre', { id: id(3), utilisateur_id: UTILISATEUR, ferme_id: FERME, role: 'gerant', etat: 'accepte', invite_par: null, invite_le: null, ...horo });
  ajouter('saison', { id: id(4), ferme_id: FERME, nom: String(annee), debut: jour(1), fin: `${String(annee)}-12-31`, ...horo });
  ajouter('famille', { id: id(5), ferme_id: null, nom: 'Astéracées', delai_retour_minimal_ans: 2, delai_retour_conseille_ans: 3, ...horo });
  CULTURES.forEach(([nom], c) => {
    ajouter('espece', { id: id(0x10 + c), ferme_id: null, famille_id: id(5), nom, categorie: 'legume', perenne: 0, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, profil_croissance: null, ...horo });
  });
  for (let s = 0; s < SERRES; s += 1) {
    const zone = id(0x100 + s);
    ajouter('zone', { id: zone, ferme_id: FERME, nom: `Serre ${String(s + 1)}`, zone_parente_id: null, type_abri: 'serre', surface_m2: SERRE.longueur * SERRE.largeur, contour: null, ...horo });
    ajouter('batiment', {
      id: id(0x200 + s),
      ferme_id: FERME,
      nom: `Serre ${String(s + 1)}`,
      type: 'serre_chapelle',
      longueur_m: SERRE.longueur,
      largeur_m: SERRE.largeur,
      hauteur_m: SERRE.hauteur,
      centre_x_m: ((s % 4) - 1.5) * (SERRE.largeur + 6),
      centre_y_m: (Math.floor(s / 4) - 0.5) * (SERRE.longueur + 10),
      orientation_deg: 0,
      zone_id: zone,
      nb_chapelles: 5,
      nb_troncons: 1,
      largeur_allee_m: 0,
      couverture,
      ...horo,
    });
    for (let p = 0; p < PLANCHES_PAR_SERRE; p += 1) {
      const n = s * PLANCHES_PAR_SERRE + p;
      const planche = id(0x1000 + n);
      ajouter('emplacement', {
        id: planche,
        ferme_id: FERME,
        zone_id: zone,
        code: `S${String(s + 1)}-P${String(p + 1).padStart(2, '0')}`,
        sorte: 'planche',
        longueur_m: LONGUEUR_M,
        largeur_m: 0.9,
        nombre_places: null,
        actif_du: jour(1),
        actif_au: null,
        remplace: '[]',
        placement_x_m: Math.round((p - (PLANCHES_PAR_SERRE - 1) / 2) * PAS_PLANCHES_M * 1000) / 1000,
        placement_y_m: 0,
        orientation_deg: 0,
        ...horo,
      });
      // Une planche sur huit reste vide ; une sur dix porte deux cultures, chacune sur sa moitié.
      if (n % 8 === 7) continue;
      const parts = n % 10 === 3 ? 2 : 1;
      for (let k = 0; k < parts; k += 1) {
        const c = (Math.floor(p / 3) + s * 2 + k * 5) % CULTURES.length;
        const [, rangs, ecart, debut, avant, recolte] = CULTURES[c] ?? CULTURES[0];
        const du = debut + ((n * 7) % 5) * 7;
        const serie = id(0x4000 + 2 * n + k);
        const longueur = LONGUEUR_M / parts;
        ajouter('serie', {
          id: serie,
          ferme_id: FERME,
          saison_id: id(4),
          espece_id: id(0x10 + c),
          variete_id: null,
          itineraire_id: null,
          parametres: JSON.stringify({ densite: { facon: 'ecartement', rangsParPlanche: rangs, ecartementSurRangCm: ecart } }),
          ancre_type: 'plantation',
          ancre_date: jour(du),
          prevu_semis_pepiniere: null,
          prevu_mise_en_place: jour(du),
          prevu_debut_recolte: jour(du + avant),
          prevu_fin_recolte: jour(du + avant + recolte),
          longueur_m: longueur,
          nombre_plants: null,
          statut: 'prevue',
          rotation_acceptee: null,
          ...horo,
        });
        ajouter('occupation', { id: id(0x8000 + 2 * n + k), ferme_id: FERME, emplacement_id: planche, serie_id: serie, plantation_id: null, evenement_id: null, longueur_m: longueur, nombre_places: null, position_m: null, prevu_du: jour(du), prevu_au: jour(du + avant + recolte + 7), reel_du: null, reel_au: null, ...horo });
      }
    }
  }
  if (couverture !== null) {
    ajouter('batiment', { id: id(0x220), ferme_id: FERME, nom: 'Hangar', type: 'hangar', longueur_m: 30, largeur_m: 14, hauteur_m: 7, centre_x_m: -120, centre_y_m: 20, orientation_deg: 90, zone_id: null, nb_chapelles: null, nb_troncons: null, largeur_allee_m: null, couverture: 'solaire', ...horo });
  }
  // Le champ d'asperges, à l'est des serres : un rang par planche.
  const champ = id(0x180);
  const plantation = id(0x190);
  const [gauche, droite, haut] = [105, 135, 78];
  const contour = [[gauche, -haut], [droite, -haut], [droite, haut], [gauche, haut]].map(([x = 0, y = 0]) => ({ x, y }));
  ajouter('zone', { id: champ, ferme_id: FERME, nom: 'Champ d’asperges', zone_parente_id: null, type_abri: 'plein_champ', surface_m2: null, contour: JSON.stringify(contour), ...horo });
  ajouter('espece', { id: id(0x30), ferme_id: null, famille_id: id(5), nom: 'Asperge', categorie: 'legume', perenne: 1, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, profil_croissance: null, ...horo });
  ajouter('plantation', { id: plantation, ferme_id: FERME, espece_id: id(0x30), variete_id: null, date_plantation: `${String(annee - 4)}-04-01`, nombre_plants: null, date_arrachage: null, ...horo });
  ajouter('campagne', { id: id(0x191), ferme_id: FERME, plantation_id: plantation, annee, debut_recolte_prevu: `${String(annee)}-04-10`, fin_recolte_prevue: `${String(annee)}-06-10`, rendement_prevu: null, ...horo });
  for (let r = 0; r < 12; r += 1) {
    const rang = id(0x2000 + r);
    ajouter('emplacement', { id: rang, ferme_id: FERME, zone_id: champ, code: `A${String(r + 1)}`, sorte: 'planche', longueur_m: 150, largeur_m: 0.6, nombre_places: null, actif_du: jour(1), actif_au: null, remplace: '[]', placement_x_m: (r - 5.5) * 2.2, placement_y_m: 0, orientation_deg: 0, ...horo });
    ajouter('occupation', { id: id(0x9000 + r), ferme_id: FERME, emplacement_id: rang, serie_id: null, plantation_id: plantation, evenement_id: null, longueur_m: 150, nombre_places: null, position_m: null, prevu_du: `${String(annee - 4)}-04-01`, prevu_au: `${String(annee + 6)}-12-31`, reel_du: null, reel_au: null, ...horo });
  }
  return { utilisateurId: UTILISATEUR, fermeId: FERME, lignes };
}

export async function ecrireFerme240(base: Pick<BaseLocale, 'writeTransaction'>, annee: number, couverture: string | null = null): Promise<void> {
  for (const [table, liste] of Object.entries(ferme240(annee, couverture).lignes) as [NomTableLocale, readonly LigneLocale[]][]) {
    const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table])];
    const sql = `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`;
    await base.writeTransaction(async (tx) => {
      for (const l of liste) await tx.execute(sql, colonnes.map((c) => l[c] ?? null));
    });
  }
}
