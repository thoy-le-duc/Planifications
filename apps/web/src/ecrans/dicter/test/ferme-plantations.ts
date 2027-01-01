/**
 * T183c — une ferme où planter et semer au 2026-09-30, en plus de la ferme de la dictée (./ferme-dictee.ts) et des
 * asperges (./ferme-asperges.ts). Données fictives, planches libres.
 *   E1 (Serre à légumes E)  P1 à P4 ;        Jardin  J-01 à J-04 ;       Serre 1  S-01 ;
 *   Grand champ             C-01 et C-02 (des choux y sont prévus le 2026-10-01, pas encore plantés) ;
 *   F1                      F1-P01 et F1-P02 ;
 *   Tunnel 2                T2-P01 ;         Asperges  rangs A-01 à A-20, rien de planté.
 * Itinéraires : tomates et courgettes en plants achetés, poireaux en pépinière, radis, carottes et haricots semés en
 * place, salades des trois façons. Vanne 12.
 * Une AUTRE ferme a des échalotes et sa zone « Jardin » avec une planche « J-01 » : jamais vues.
 */
import type { FermeDictee } from '@planif/core/dictee';
import { EMPLACEMENT, ESPECE, FAMILLE, FERME, ITINERAIRE, PARAMETRES, SAISON, ZONE } from '../../serie/test/ferme-serie.ts';
import { A, ajouterAsperges, codeRang } from './ferme-asperges.ts';
import { BancDicter } from './banc.tsx';
import { D } from './ferme-dictee.ts';
import { ajouterLigne, S } from './ferme-saisies.ts';

const id = (n: number) => `0192f0c1-183c-7000-8000-${n.toString(16).padStart(12, '0')}`;

export const T = {
  jardin: id(0x101),
  serre1: id(0x102),
  champ: id(0x103),
  j: [id(0x110), id(0x111), id(0x112), id(0x113)] as const,
  s01: id(0x114),
  c: [id(0x115), id(0x116)] as const,
  salade: id(0x120),
  carotte: id(0x121),
  courgette: id(0x122),
  haricot: id(0x123),
  poireau: id(0x124),
  choux: id(0x130),
  autreZone: id(0x140),
  autrePlanche: id(0x141),
  autreEchalote: id(0x142),
  f1: id(0x150),
  f1p: [id(0x151), id(0x152)] as const,
} as const;

const COMMUN = { periodeUsage: null, typeAbri: null, dureeAvantRecolteJours: 60, fenetreRecolteJours: 30, margeSecurite: 10, rendementAttendu: null, perenne: null };
const ecartement = (rangs: number, cm: number) => ({ facon: 'ecartement', rangsParPlanche: rangs, ecartementSurRangCm: cm });
const LINEAIRE = { facon: 'metre_lineaire', rangsParPlanche: 4, grainesParMetre: 40 };
const PEPINIERE = { dureePepiniereJours: 28, grainesParMotte: 1, plantsParMotte: 1, pertePepiniere: 5, alveolesParPlaque: 104 };

export async function bancPlantations(): Promise<BancDicter> {
  const b = await BancDicter.creer();
  await ajouterAsperges(b.b.base);
  const zone = (zid: string, nom: string, abri: string, ferme: string = FERME) => ajouterLigne(b, 'zone', { id: zid, ferme_id: ferme, nom, type_abri: abri, surface_m2: 300 });
  await zone(T.jardin, 'Jardin', 'plein_champ');
  await zone(T.serre1, 'Serre 1', 'serre');
  await zone(T.champ, 'Grand champ', 'plein_champ');
  const planche = (eid: string, zid: string, code: string, ferme: string = FERME) =>
    ajouterLigne(b, 'emplacement', { id: eid, ferme_id: ferme, zone_id: zid, code, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]' });
  for (const [i, e] of T.j.entries()) await planche(e, T.jardin, `J-0${String(i + 1)}`);
  await planche(T.s01, T.serre1, 'S-01');
  await zone(T.f1, 'F1', 'serre');
  for (const [i, e] of T.f1p.entries()) await planche(e, T.f1, `F1-P0${String(i + 1)}`);
  for (const [i, e] of T.c.entries()) await planche(e, T.champ, `C-0${String(i + 1)}`);

  const espece = (eid: string, nom: string, unite: string, ferme: string = FERME) =>
    ajouterLigne(b, 'espece', { id: eid, ferme_id: ferme, famille_id: FAMILLE.valerianacees, nom, categorie: 'legume', perenne: 0, unite_recolte: unite });
  await espece(T.salade, 'Salade', 'piece');
  await espece(T.carotte, 'Carotte', 'kg');
  await espece(T.courgette, 'Courgette', 'kg');
  await espece(T.haricot, 'Haricot', 'kg');
  await espece(T.poireau, 'Poireau', 'piece');

  let n = 0x200;
  const itineraire = (especeId: string, mode: 'plant_achete' | 'plant_maison' | 'semis_direct', densite: object) =>
    ajouterLigne(b, 'itineraire', { id: id(n++), ferme_id: FERME, espece_id: especeId, variete_id: null, nom: `${mode} ${String(n)}`, mode, parametres: JSON.stringify({ mode, ...COMMUN, densite, ...(mode === 'plant_maison' ? PEPINIERE : {}), ...(mode === 'semis_direct' ? { grainesParPoquet: null } : {}) }) });
  await itineraire(T.salade, 'plant_achete', ecartement(3, 30));
  await itineraire(T.salade, 'plant_maison', ecartement(3, 30));
  await itineraire(T.salade, 'semis_direct', LINEAIRE);
  await itineraire(T.carotte, 'semis_direct', LINEAIRE);
  await itineraire(T.courgette, 'plant_achete', ecartement(1, 100));
  await itineraire(T.haricot, 'semis_direct', LINEAIRE);
  await itineraire(T.poireau, 'plant_maison', ecartement(3, 15));

  await ajouterLigne(b, 'serie', { id: T.choux, ferme_id: FERME, saison_id: SAISON.s2026, espece_id: ESPECE.chou, variete_id: null, itineraire_id: ITINERAIRE.chouAutomne, parametres: JSON.stringify(PARAMETRES.chouAutomne), ancre_type: 'plantation', ancre_date: '2026-10-01', prevu_mise_en_place: '2026-10-01', prevu_debut_recolte: '2026-12-30', prevu_fin_recolte: '2027-01-29', longueur_m: 60, statut: 'prevue' });
  for (const [i, e] of T.c.entries()) await ajouterLigne(b, 'occupation', { id: id(0x300 + i), ferme_id: FERME, emplacement_id: e, serie_id: T.choux, longueur_m: 30, prevu_du: '2026-10-01', prevu_au: '2027-01-29' });

  await zone(T.autreZone, 'Jardin', 'plein_champ', S.autreFerme);
  await planche(T.autrePlanche, T.autreZone, 'J-01', S.autreFerme);
  await espece(T.autreEchalote, 'Échalote', 'kg', S.autreFerme);
  await ajouterLigne(b, 'secteur_irrigation', { id: S.v12, ferme_id: FERME, numero_vanne: 12, nom: 'V12', debit_litres_heure: 1200 });
  b.b.remiseAZero();
  return b;
}

/** Ce que le serveur lit de cette ferme (apps/api/src/dictee) : la nôtre seule. */
export function fermePlantations(): FermeDictee {
  const p = (i: string, zoneId: string, code: string) => ({ id: i, zoneId, code });
  return {
    zones: [{ id: D.serreE, nom: 'Serre à légumes E' }, { id: D.e1, nom: 'E1' }, { id: T.jardin, nom: 'Jardin' }, { id: T.serre1, nom: 'Serre 1' }, { id: ZONE.tunnel2, nom: 'Tunnel 2' }, { id: T.champ, nom: 'Grand champ' }, { id: A.zone, nom: 'Asperges' }, { id: T.f1, nom: 'F1' }],
    emplacements: [
      ...D.planches.map((x, i) => p(x, D.e1, `P${String(i + 1)}`)),
      ...T.j.map((x, i) => p(x, T.jardin, `J-0${String(i + 1)}`)),
      p(T.s01, T.serre1, 'S-01'),
      ...T.f1p.map((x, i) => p(x, T.f1, `F1-P0${String(i + 1)}`)),
      p(EMPLACEMENT.t2p01, ZONE.tunnel2, 'T2-P01'),
      ...T.c.map((x, i) => p(x, T.champ, `C-0${String(i + 1)}`)),
      ...A.rangs.map((r, i) => ({ id: r, zoneId: A.zone, code: codeRang(i), rang: true, surPlan: { x: 85.75 + 1.5 * i, y: 100, capDeg: 0 }, occupee: false, especesEnPlace: [] })),
    ],
    especes: [
      { id: D.tomate, nom: 'Tomate' }, { id: D.radis, nom: 'Radis' }, { id: T.salade, nom: 'Salade' }, { id: T.carotte, nom: 'Carotte' }, { id: T.courgette, nom: 'Courgette' },
      { id: T.haricot, nom: 'Haricot' }, { id: T.poireau, nom: 'Poireau' }, { id: ESPECE.chou, nom: 'Chou' }, { id: ESPECE.fraise, nom: 'Fraise', perenne: true }, { id: A.asperge, nom: 'Asperge', perenne: true },
    ],
    varietes: [{ id: D.coeur, nom: 'Cœur de pigeon', especeId: D.tomate }, { id: D.capriccio, nom: 'Capriccio', especeId: D.tomate }],
    itineraires: [],
  };
}
