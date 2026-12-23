/**
 * T120 — de quoi « prévoir » dans la démo : au prochain avril qui n'a pas commencé, deux semis de
 * carottes et une plantation de tomates, sur des planches libres. Les lignes reprennent la carotte
 * et la tomate déjà dans la démo (culture, variété, itinéraire) ; seules les dates, la densité de
 * la carotte (au mètre linéaire) et les planches changent. Données fictives.
 */
import type { Ligne } from './fusion.ts';

const id = (n: number): string => `0192f0c1-1200-7000-8000-${n.toString(16).padStart(12, '0')}`;

interface Semis {
  readonly culture: 'Carotte' | 'Tomate';
  /** 'MM-JJ' ; pépinière pour la tomate seulement. */
  readonly pepiniere: string | null;
  readonly miseEnPlace: string;
  readonly debutRecolte: string;
  readonly finRecolte: string;
  readonly densite?: Readonly<Record<string, unknown>>;
}

const carotte = (miseEnPlace: string, debutRecolte: string, finRecolte: string): Semis => ({
  culture: 'Carotte',
  pepiniere: null,
  miseEnPlace,
  debutRecolte,
  finRecolte,
  densite: { facon: 'metre_lineaire', rangsParPlanche: 4, grainesParMetre: 80, ecartEntreRangsCm: 25 },
});

const SEMIS: readonly Semis[] = [
  carotte('04-12', '07-05', '08-02'),
  carotte('04-26', '07-19', '08-16'),
  { culture: 'Tomate', pepiniere: '02-22', miseEnPlace: '04-19', debutRecolte: '07-12', finRecolte: '09-27' },
];

export function ajouterAPrevoir(tables: Map<string, Ligne[]>, jour: string): Map<string, Ligne[]> {
  const lignes = (table: string): Ligne[] => tables.get(table) ?? [];
  const annee = Number(jour.slice(0, 4)) + (jour.slice(5) < '04-01' ? 0 : 1);
  const a = String(annee);
  const series = [...lignes('serie')];
  const occupations = [...lignes('occupation')];
  let saisons = lignes('saison');
  const ferme = series[0]?.ferme_id;
  if (ferme === undefined) return tables;
  let saison = saisons.find((s) => s.ferme_id === ferme && String(s.debut) <= `${a}-04-15` && `${a}-04-15` <= String(s.fin));
  if (saison === undefined) {
    saison = { ...saisons[0], id: id(1), ferme_id: ferme, nom: a, debut: `${a}-01-01`, fin: `${a}-12-31`, supprime_le: null };
    saisons = [...saisons, saison];
  }
  // Des planches de plein champ ou d'abri, libres tout l'été visé.
  const prises = new Set(occupations.filter((o) => o.supprime_le === null && String(o.prevu_au ?? '9999') > `${a}-02-01` && String(o.prevu_du) < `${a}-10-01`).map((o) => o.emplacement_id));
  const libres = lignes('emplacement')
    .filter((e) => e.ferme_id === ferme && e.sorte === 'planche' && e.supprime_le === null && e.actif_au === null && !prises.has(e.id))
    .sort((x, y) => String(x.code).localeCompare(String(y.code), 'fr', { numeric: true }));
  SEMIS.forEach((s, i) => {
    const espece = lignes('espece').find((e) => e.nom === s.culture);
    const modele = series.find((l) => l.ferme_id === ferme && l.espece_id === espece?.id);
    const planche = libres[i];
    if (modele === undefined || planche === undefined) return;
    const parametres = JSON.parse(String(modele.parametres)) as Record<string, unknown>;
    const serieId = id(0x10 + i);
    const longueur = typeof planche.longueur_m === 'number' ? planche.longueur_m : 30;
    series.push({
      ...modele,
      id: serieId,
      saison_id: saison.id ?? null,
      parametres: JSON.stringify(s.densite === undefined ? parametres : { ...parametres, densite: s.densite }),
      ancre_type: 'mise_en_place',
      ancre_date: `${a}-${s.miseEnPlace}`,
      prevu_semis_pepiniere: s.pepiniere === null ? null : `${a}-${s.pepiniere}`,
      prevu_mise_en_place: `${a}-${s.miseEnPlace}`,
      prevu_debut_recolte: `${a}-${s.debutRecolte}`,
      prevu_fin_recolte: `${a}-${s.finRecolte}`,
      longueur_m: longueur,
      nombre_plants: null,
      statut: 'prevue',
    });
    const occupation = occupations.find((o) => o.serie_id === modele.id);
    occupations.push({
      ...occupation,
      id: id(0x20 + i),
      ferme_id: ferme,
      emplacement_id: planche.id ?? null,
      serie_id: serieId,
      plantation_id: null,
      evenement_id: null,
      longueur_m: longueur,
      nombre_places: null,
      position_m: null,
      prevu_du: `${a}-${s.miseEnPlace}`,
      prevu_au: `${a}-${s.finRecolte}`,
      reel_du: null,
      reel_au: null,
    });
  });
  // Poids de mille graines d'une carotte (le jeu de test d'origine en met un de 3 g, celui d'un radis).
  const carottes = new Set(series.filter((l) => String(l.id).startsWith(id(0x10).slice(0, -2))).map((l) => l.variete_id));
  const varietes = lignes('variete').map((v) => (carottes.has(v.id ?? null) && v.nom === 'Nantaise' ? { ...v, poids_mille_graines_g: 1.3 } : v));
  return new Map(tables).set('saison', saisons).set('serie', series).set('occupation', occupations).set('variete', varietes);
}
