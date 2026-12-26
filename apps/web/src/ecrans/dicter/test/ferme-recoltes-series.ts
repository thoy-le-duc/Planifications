/**
 * T183b — une ferme de séries au 2026-09-30 (un mercredi), en plus de la ferme de la dictée (./ferme-dictee.ts).
 * Données fictives.
 *   E1 (Serre à légumes E)  tomates P1 et P2, radis P4 (P3 vide) ;
 *   Jardin                  carottes J-01, salades J-02 et J-03, courgettes J-04 ;
 *   Serre 1                 courgettes S-01 (les courgettes sont donc à deux endroits) ;
 *   Tunnel 2                haricots T2-P01 ;
 *   Grand champ             choux C-01 et C-02.
 * Traitées, sous délai (permis le 10/10) : P2, J-03, S-01.
 * Une AUTRE ferme a ses tomates sur une planche « P1 » d'une zone « E1 » et des poivrons : jamais vus.
 */
import type { FermeDictee } from '@planif/core/dictee';
import { CREE_LE, EMPLACEMENT, ESPECE, FAMILLE, FERME, SAISON, UTILISATEUR, ZONE } from '../../serie/test/ferme-serie.ts';
import { preparerFait } from '../../aujourdhui/ecritures.ts';
import { lireDonnees } from '../lecture.ts';
import { BancDicter, JOUR } from './banc.tsx';
import { D } from './ferme-dictee.ts';
import { ajouterLigne, S } from './ferme-saisies.ts';

const id = (n: number) => `0192f0c1-183b-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const R = {
  jardin: id(1),
  serre1: id(2),
  champ: id(3),
  j: [id(10), id(11), id(12), id(13)] as const,
  s01: id(14),
  c: [id(15), id(16)] as const,
  salade: id(20),
  carotte: id(21),
  courgette: id(22),
  haricot: id(23),
  produit: id(30),
  autreZone: id(40),
  autrePlanche: id(41),
  autreSerie: id(42),
  autrePoivron: id(43),
} as const;

/** Planches traitées, sous délai. */
export const TRAITEES: readonly string[] = [D.planches[1], R.j[2], R.s01];

export async function traiter(b: BancDicter, n: number, planches: readonly string[]): Promise<void> {
  await b.b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'traitement', '2026-09-28', '2026-09-28T07:00:00.000Z', ?, 'tap', NULL, NULL, ?, '[]', ?, ?)`,
    [id(0x400 + n), FERME, UTILISATEUR, JSON.stringify(planches), JSON.stringify({ produitPhytoId: R.produit, dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 24, cible: 'rouille', operateur: '', recolteAutoriseeLe: '2026-10-10' }), CREE_LE],
  );
}

/** `traitees` : les planches sous délai dès le départ. */
export async function bancSeries(traitees: readonly string[] = TRAITEES): Promise<BancDicter> {
  const b = await BancDicter.creer();
  const zone = (zid: string, nom: string, abri: string, ferme: string = FERME) => ajouterLigne(b, 'zone', { id: zid, ferme_id: ferme, nom, type_abri: abri, surface_m2: 300 });
  await zone(R.jardin, 'Jardin', 'plein_champ');
  await zone(R.serre1, 'Serre 1', 'serre');
  await zone(R.champ, 'Grand champ', 'plein_champ');
  const planche = (eid: string, zid: string, code: string, ferme: string = FERME) =>
    ajouterLigne(b, 'emplacement', { id: eid, ferme_id: ferme, zone_id: zid, code, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]' });
  for (const [i, e] of R.j.entries()) await planche(e, R.jardin, `J-0${String(i + 1)}`);
  await planche(R.s01, R.serre1, 'S-01');
  for (const [i, e] of R.c.entries()) await planche(e, R.champ, `C-0${String(i + 1)}`);
  const espece = (eid: string, nom: string, unite: string, ferme: string = FERME) =>
    ajouterLigne(b, 'espece', { id: eid, ferme_id: ferme, famille_id: FAMILLE.valerianacees, nom, categorie: 'legume', perenne: 0, unite_recolte: unite });
  await espece(R.salade, 'Salade', 'piece');
  await espece(R.carotte, 'Carotte', 'kg');
  await espece(R.courgette, 'Courgette', 'kg');
  await espece(R.haricot, 'Haricot', 'kg');

  const serie = async (n: number, especeId: string, planches: readonly string[], fin = '2026-11-30', ferme: string = FERME, sid: string = id(0x100 + n)): Promise<void> => {
    await ajouterLigne(b, 'serie', { id: sid, ferme_id: ferme, saison_id: SAISON.s2026, espece_id: especeId, variete_id: especeId === D.tomate ? D.coeur : null, itineraire_id: especeId === D.radis ? D.itRadis : D.itTomate, parametres: JSON.stringify({ mode: especeId === D.radis ? 'semis_direct' : 'plant_achete' }), ancre_type: 'plantation', ancre_date: '2026-07-01', prevu_mise_en_place: '2026-07-01', prevu_debut_recolte: '2026-08-15', prevu_fin_recolte: fin, longueur_m: 30, statut: 'en_cours' });
    for (const [i, e] of planches.entries()) await ajouterLigne(b, 'occupation', { id: id(0x200 + n * 8 + i), ferme_id: ferme, emplacement_id: e, serie_id: sid, longueur_m: 30, prevu_du: '2026-07-01', prevu_au: fin });
  };
  await serie(1, D.tomate, [D.planches[0], D.planches[1]]);
  // Fini de récolter la veille : les radis s'arrachent à la voix.
  await serie(2, D.radis, [D.planches[3]], '2026-09-29');
  await serie(3, R.carotte, [R.j[0]]);
  await serie(4, R.salade, [R.j[1], R.j[2]]);
  await serie(5, R.courgette, [R.j[3]]);
  await serie(6, R.courgette, [R.s01]);
  await serie(7, R.haricot, [EMPLACEMENT.t2p01]);
  await serie(8, ESPECE.chou, R.c);

  await zone(R.autreZone, 'E1', 'serre', S.autreFerme);
  await planche(R.autrePlanche, R.autreZone, 'P1', S.autreFerme);
  await espece(R.autrePoivron, 'Poivron', 'kg', S.autreFerme);
  await serie(9, D.tomate, [R.autrePlanche], '2026-11-30', S.autreFerme, R.autreSerie);
  await serie(10, R.autrePoivron, [R.autrePlanche], '2026-11-30', S.autreFerme);

  await ajouterLigne(b, 'secteur_irrigation', { id: S.v12, ferme_id: FERME, numero_vanne: 12, nom: 'V12', debit_litres_heure: 1200 });
  await ajouterLigne(b, 'produit_phyto', { id: R.produit, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: null, substance_active: 'cuivre', delai_avant_recolte_jours: 12, utilisable_en_bio: 1, dose_maximale: null });
  for (const [i, e] of traitees.entries()) await traiter(b, i, [e]);
  b.b.remiseAZero();
  return b;
}

/** Le semis des radis et une récolte sont notés faits : le travail qui reste est leur arrachage (comme ./table-arrachage.ts). Le banc seul : l'écran compte les récoltes notées. */
export async function radisAArracher(b: BancDicter): Promise<void> {
  for (const { culture, tache } of (await lireDonnees(b.b.porte, FERME, JOUR, [JOUR])).taches) {
    if (tache.etape !== 'semis_direct') continue;
    const { ordres, verification } = preparerFait({ porte: b.b.porte, fermeId: FERME, aujourdhui: tache.datePrevue, source: 'tap' }, culture, tache.etape);
    await b.b.porte.ecrireEnsemble(ordres, verification);
  }
  await b.b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'recolte', '2026-08-20', '2026-08-20T07:00:00.000Z', ?, 'tap', ?, NULL, '[]', '[]', ?, ?)`,
    [id(0x600), FERME, UTILISATEUR, id(0x102), JSON.stringify({ quantite: 4, unite: 'botte', categorie: null }), CREE_LE],
  );
  b.b.remiseAZero();
}

/** Ce que le serveur lit de cette ferme (apps/api/src/dictee) : la nôtre seule. */
export function fermeSeries(): FermeDictee {
  const p = (i: string, zoneId: string, code: string) => ({ id: i, zoneId, code });
  return {
    zones: [{ id: D.serreE, nom: 'Serre à légumes E' }, { id: D.e1, nom: 'E1' }, { id: R.jardin, nom: 'Jardin' }, { id: R.serre1, nom: 'Serre 1' }, { id: ZONE.tunnel2, nom: 'Tunnel 2' }, { id: R.champ, nom: 'Grand champ' }],
    emplacements: [
      ...D.planches.map((x, i) => p(x, D.e1, `P${String(i + 1)}`)),
      ...R.j.map((x, i) => p(x, R.jardin, `J-0${String(i + 1)}`)),
      p(R.s01, R.serre1, 'S-01'),
      p(EMPLACEMENT.t2p01, ZONE.tunnel2, 'T2-P01'),
      ...R.c.map((x, i) => p(x, R.champ, `C-0${String(i + 1)}`)),
    ],
    especes: [{ id: D.tomate, nom: 'Tomate' }, { id: D.radis, nom: 'Radis' }, { id: R.salade, nom: 'Salade' }, { id: R.carotte, nom: 'Carotte' }, { id: R.courgette, nom: 'Courgette' }, { id: R.haricot, nom: 'Haricot' }, { id: ESPECE.chou, nom: 'Chou' }],
    varietes: [{ id: D.coeur, nom: 'Cœur de pigeon', especeId: D.tomate }, { id: D.capriccio, nom: 'Capriccio', especeId: D.tomate }],
    itineraires: [],
  };
}
