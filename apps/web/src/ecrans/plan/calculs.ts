/**
 * Calculs de la vue 2D planches × semaines (T11). Fonctions pures : ni React, ni PowerSync, ni
 * réseau, ni objet Date (dates calendaires de @planif/core, en jours entiers). Contrat :
 * ./test/contrat.ts.
 *
 * Les conflits viennent du moteur de T03 (`detecterConflits`), jamais d'une règle réécrite ici ;
 * la période d'une occupation, de `periodeOccupation` (le réel prime sur le prévu), après `occupationsReelles`
 * (T157 : plantée et arrachée quand `reel_du` et `reel_au` le disent ; le journal ne se lit pas ici).
 */
import {
  ajouterJours,
  detecterConflits,
  type Conflit,
  painsParDefaut,
  jourAbsolu,
  lundiDeSemaine,
  occupationsReelles,
  periodeOccupation,
  semaineIso,
  serieClose,
  type DateCalendaire,
  type Emplacement,
  type Id,
  type Instant,
  type Occupation,
  type OccupantEmplacement,
  type PeriodeOccupation,
  type PlaceOccupee,
  type SorteConflit,
  type TypeBatiment,
} from '@planif/core';
import { libellePlantee } from '@planif/core/plantation';
import { lireCouverture, lireGrilleDetail, type Couverture, type GrilleDetail } from '@planif/core/placement';
import { placeLibre } from '@planif/core/place-libre';
import type { PorteDonnees } from '@planif/sync';
import { dessinDeCulture } from '../../ui/cultures.ts';
import type { CleFamille } from '../../ui/jetons.ts';
import type { StructureDetaillee } from '../plan3d/structure-serre.ts';
import { structureDetaillee } from './structure-detaillee.ts';

// ── Types (contrat : ./test/contrat.ts) ──────────────────────────────────────────────────────

export type { CleFamille };
export type { SorteConflit };

/** Ligne de la base locale telle que la porte la lit (snake_case, valeurs SQLite). */
export type LigneLocale = Readonly<Record<string, string | number | null>>;

/** Lignes de la ferme lues par chargerPlan (bibliothèque de référence comprise : ferme_id nul). */
export interface DonneesPlan {
  readonly zone: readonly LigneLocale[];
  readonly emplacement: readonly LigneLocale[];
  readonly occupation: readonly LigneLocale[];
  readonly serie: readonly LigneLocale[];
  readonly plantation: readonly LigneLocale[];
  readonly espece: readonly LigneLocale[];
  readonly variete: readonly LigneLocale[];
  readonly famille: readonly LigneLocale[];
  /** Bâtiments de la ferme (T28c) : facultatif, une ferme qui ne place rien n'en a pas. */
  readonly batiment?: readonly LigneLocale[];
  /** T61 : chemins de la ferme (`points` en texte JSON) : facultatif. */
  readonly chemin?: readonly LigneLocale[];
  /** T111 : arbres, bassins et cours de la ferme (`contour` en texte JSON) : facultatifs. */
  readonly arbre?: readonly LigneLocale[];
  readonly surface_plan?: readonly LigneLocale[];
}

export interface SaisonPlan {
  readonly id: string;
  readonly nom: string;
  readonly debut: string;
  readonly fin: string;
}

export interface SemainePlan {
  readonly annee: number;
  readonly semaine: number;
  /** 'S01' … 'S53'. */
  readonly libelle: string;
  /** Lundi, 'AAAA-MM-JJ'. */
  readonly lundi: string;
}

export interface ConflitPlan {
  readonly sorte: SorteConflit;
  readonly nom: string;
  /** T144 : « de 0 à 10 m » ; vide : la place des cultures n'est pas notée. */
  readonly metres?: string;
  readonly occupations: readonly string[];
  readonly du: string;
  readonly au: string | null;
}

export interface BarrePlan {
  readonly occupationId: string;
  readonly serieId: string | null;
  readonly plantationId: string | null;
  readonly libelle: string;
  /** T142 : « plantée en 2019 », « plantée le 15/03/2019 », « à planter le 15/03/2027 » (T154) ; absent : pas une plantation. */
  readonly plantee?: string;
  readonly famille: string | null;
  readonly cleFamille: CleFamille | null;
  readonly etat: 'reel' | 'prevu';
  readonly du: string;
  readonly au: string | null;
  readonly debutJour: number;
  readonly finJour: number;
  readonly enConflit: boolean;
  /** T157 : « peut-être encore occupée » : fin atteinte sans arrachage noté. */
  readonly aVerifier?: true;
  /** T157 : arrachage noté pour cette planche. */
  readonly arracheeLe?: string;
  /** T157 : ce qui était prévu, quand le réel s'en écarte. */
  readonly prevu?: { readonly du: string; readonly au: string };
  /** T164 : l'espèce seule, écrite quand le libellé entier ne tient pas dans la barre. */
  readonly espece?: string;
  /** T164 : nom du dessin de la culture (public/cultures/, T172). */
  readonly dessin?: string;
  /** T164 : semis en pépinière prévu, en jours comme `debutJour`, avant la mise en place. */
  readonly semisJour?: number;
  /** T164 : première récolte prévue, glissée du même écart que la mise en place réelle, dans la barre. */
  readonly recolteJour?: number;
}

/** Point du repère de la ferme (T28a) : mètres, x vers l'est, y vers le nord. */
export interface PointPlan {
  readonly x: number;
  readonly y: number;
}

/** Placement d'une planche dans le repère de sa zone racine (T28a) ; l'orientation est relative à l'axe de la zone. */
export interface PlacementPlan {
  readonly x: number;
  readonly y: number;
  readonly orientationDeg: number;
}

export interface LigneZonePlan {
  readonly sorte: 'zone' | 'chapelle';
  readonly id: string;
  readonly nom: string;
  /** T28c : contour de la zone (repère de la ferme), recopié de la base ; absent = zone sans contour. */
  readonly contour?: readonly PointPlan[] | null;
}

/** T86 : une zone qui a une zone parente, avec celle-ci : la 3D en fait les bandes d'une serre, même sans planche. */
export interface SousZonePlan {
  readonly id: string;
  readonly nom: string;
  readonly parenteId: string;
  /** T91 : contour de la sous-zone (repère de la ferme), s'il y en a un : c'est le repère de ses planches hors serre. */
  readonly contour?: readonly PointPlan[] | null;
  /** T112b : place de la sous-zone dans la grille de la serre de sa parente (serre-module), comptée de 1 ; absente : rangée par nom. */
  readonly chapelleDebut?: number | null;
  readonly chapelleFin?: number | null;
  readonly troncon?: number | null;
}

/** Bâtiment non supprimé de la ferme (T28a), recopié de la base sans calcul (T28c). */
export interface BatimentPlan {
  readonly id: string;
  readonly nom: string;
  readonly type: TypeBatiment;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly hauteurM: number;
  readonly centre: PointPlan;
  /** Cap de la longueur, degrés, sens horaire depuis le nord. */
  readonly orientationDeg: number;
  /** Zone racine abritée, ou nul. */
  readonly zoneId: string | null;
  /**
   * T88 : la grille de la serre, chapelles × tronçons, allées entre les tronçons (m) ; absente = une bande par sous-zone (T86).
   * La 3D en tire les cases (casesDeSerre du cœur), une par sous-zone.
   */
  readonly nbChapelles?: number;
  readonly nbTroncons?: number;
  readonly largeurAlleeM?: number;
  /** T127 : la forme détaillée d'une grande serre (tronçons inégaux, chapelles absentes) ; absente : grille simple. */
  readonly grilleDetail?: GrilleDetail;
  /** T128 : la couverture ; absente : l'aspect d'avant. */
  readonly couverture?: Couverture;
  /** Ce que la vue 3D en dessine, calculé ici (./structure-detaillee.ts). */
  readonly structure?: StructureDetaillee;
}

export interface LigneEmplacementPlan {
  readonly sorte: 'emplacement';
  readonly id: string;
  readonly code: string;
  /** Zone racine. */
  readonly zoneId: string;
  /** Chapelle (sous-zone) de rattachement, null si l'emplacement est directement dans la zone. */
  readonly chapelleId: string | null;
  /** T91 : la zone où l'emplacement est rangé, quand ce n'est pas la racine (sous-zone de n'importe quelle profondeur) ; absent = la racine. */
  readonly zoneDirecteId?: string;
  /** Longueur de l'emplacement (m), recopiée de la base (T27 : taille des volumes de la 3D). */
  readonly longueurM: number;
  /** Largeur de l'emplacement (m), nulle si non renseignée (T27). */
  readonly largeurM: number | null;
  /** T28c : placement dans le repère de la zone racine, recopié de la base ; absent = rangement automatique. */
  readonly placement?: PlacementPlan | null;
  readonly barres: readonly BarrePlan[];
  readonly conflits: readonly ConflitPlan[];
  /** T164 : place libre toute la semaine courante (T143), en cm ; absente : gouttière, hors saison, ou pas sûre. */
  readonly libreCm?: number;
  /** T157 : une culture finie avant la saison affichée (donc sans barre), et peut-être encore là. */
  readonly encore?: BarrePlan;
  /** T157 : les autres dans ce cas, plus anciennes : à noter avec elle, dans la liste des cultures finies. */
  readonly encoreAussi?: readonly BarrePlan[];
}

export type LignePlan = LigneZonePlan | LigneEmplacementPlan;

export interface Plan {
  readonly saison: SaisonPlan;
  readonly semaines: readonly SemainePlan[];
  readonly semaineCourante: number | null;
  readonly lignes: readonly LignePlan[];
  /** T28c : bâtiments non supprimés de la ferme (ordre : nom puis id) ; absent = aucun. */
  readonly batiments?: readonly BatimentPlan[];
  /** T61 : chemins non supprimés (nom, sans nom en dernier, puis id) ; absent = aucun. */
  readonly chemins?: readonly CheminPlan[];
  /** T86 : zones non supprimées qui ont une zone parente (nom, puis id) ; absent = aucune. */
  readonly sousZones?: readonly SousZonePlan[];
  /** T111 : arbres, bassins et cours non supprimés (ordre de lecture) ; absents = aucun. Montrés par la 3D seulement. */
  readonly arbres?: readonly ArbrePlan[];
  readonly surfaces?: readonly SurfaceDuPlan[];
}

/** T111 : un arbre (repère de la ferme). */
export interface ArbrePlan {
  readonly id: string;
  readonly sorte: string;
  readonly x: number;
  readonly y: number;
  readonly rayonM: number;
  readonly hauteurM: number;
}
/** T111 : un bassin ou une cour (repère de la ferme). */
export interface SurfaceDuPlan {
  readonly id: string;
  readonly genre: string;
  readonly contour: readonly PointPlan[];
}

/** T61 : un chemin, ligne ouverte dans le repère de la ferme. */
export interface CheminPlan {
  readonly id: string;
  readonly nom: string | null;
  readonly points: readonly PointPlan[];
  readonly largeurM: number;
  /** T133 : absente : un chemin de la ferme. */
  readonly nature?: 'route' | 'piste';
}

export interface OptionsPlan {
  readonly saison: SaisonPlan;
  /** 'AAAA-MM-JJ'. */
  readonly aujourdhui: string;
}

// ── Constantes ───────────────────────────────────────────────────────────────────────────────

/**
 * Hauteur de chaque ligne : 48 px (la maquette Plan en dessinait 44), la cible de l'étiquette
 * d'une planche en conflit, touchable avec des gants.
 */
export const HAUTEUR_LIGNE_PX = 48;
/** T164 : à la souris sur un grand écran, des lignes plus serrées : 14 planches tiennent à 1 440 × 900. */
export const HAUTEUR_LIGNE_BUREAU_PX = 38;

/** Largeur d'une semaine sur le plan, en px (T12 : semaine sous le doigt d'un appui long). */
export const LARGEUR_SEMAINE_PX = 24;

/** Largeur de la colonne des codes, en px (T12 : un appui long dessus n'ouvre rien). */
export const LARGEUR_ETIQUETTE_PX = 80;

/** Nom de chaque sorte de conflit de T03, tel que l'écran le montre. */
export const NOMS_CONFLITS: Readonly<Record<SorteConflit, string>> = {
  chevauchement: 'Chevauchement',
  surcharge: 'Surcharge',
  depassement: 'Dépasse la planche',
  emplacement_inactif: 'Emplacement inactif',
  periode_invalide: 'Dates inversées',
};

/**
 * T144 : les mètres en cause, « de 0 à 10 m » : là où deux cultures placées se recouvrent, ou ce qui dépasse
 * la planche. Vide quand la place des cultures n'est pas notée. Le conflit, lui, vient de T03.
 */
export function metresEnCause(c: Pick<Conflit, 'sorte' | 'occupations'>, emplacement: Emplacement, occupations: readonly Occupation[]): string {
  if (emplacement.sorte === 'gouttiere' || (c.sorte !== 'chevauchement' && c.sorte !== 'depassement')) return '';
  const places = occupations.flatMap((o) => (c.occupations.includes(o.id) && o.positionM !== null && o.place.unite === 'longueur' ? [{ de: o.positionM, a: o.positionM + o.place.longueurM }] : [])).sort((x, y) => x.de - y.de);
  let de = c.sorte === 'depassement' ? emplacement.longueurM : Infinity;
  let a = c.sorte === 'depassement' ? Math.max(...places.map((p) => p.a)) : 0;
  let bord = places[0]?.a ?? 0;
  if (c.sorte === 'chevauchement') {
    for (const p of places.slice(1)) {
      if (p.de < bord) {
        de = Math.min(de, p.de);
        a = Math.max(a, Math.min(bord, p.a));
      }
      bord = Math.max(bord, p.a);
    }
  }
  const metres = (m: number) => String(Math.round(m * 100) / 100).replace('.', ',');
  return a > de ? `de ${metres(de)} à ${metres(a)} m` : '';
}

/**
 * Libellé court de chaque sorte, tel que la colonne des codes le montre (relecture C1) : il tient
 * dans la colonne à 360 px ; le nom complet est dans le détail des conflits de la planche.
 */
export const LIBELLES_COURTS_CONFLITS: Readonly<Record<SorteConflit, string>> = {
  chevauchement: 'Chevauche',
  depassement: 'Trop long',
  surcharge: 'Surcharge',
  emplacement_inactif: 'Inactif',
  periode_invalide: 'Dates',
};

/** Tri « naturel » : « Tunnel 2 » avant « Tunnel 10 ». */
const COLLATEUR = new Intl.Collator('fr', { numeric: true });

// ── Lecture des lignes locales ───────────────────────────────────────────────────────────────

type Valeur = string | number | null | undefined;

const texte = (v: Valeur): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const texteOuNul = (v: Valeur): string | null => (v === null || v === undefined ? null : texte(v));
const entierOuNul = (v: Valeur): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

/** T112b : chapelles et tronçon d'une sous-zone de serre-module, posés seulement quand la ligne en a (une zone d'avant garde sa forme). */
function placeDansLaSerre(z: LigneLocale): { chapelleDebut?: number | null; chapelleFin?: number | null; troncon?: number | null } {
  const [chapelleDebut, chapelleFin, troncon] = [entierOuNul(z.chapelle_debut), entierOuNul(z.chapelle_fin), entierOuNul(z.troncon)];
  return chapelleDebut === null && chapelleFin === null && troncon === null ? {} : { chapelleDebut, chapelleFin, troncon };
}
const nombre = (v: Valeur): number => (typeof v === 'number' ? v : Number(v));
const nombreOuNul = (v: Valeur): number | null => (v === null || v === undefined ? null : nombre(v));

/** Contour d'une zone : texte JSON `[{"x":…,"y":…},…]` de la base ; nul s'il est absent ou illisible (le moteur le valide à l'écriture). */
/** Liste JSON de points {x, y} d'au moins `min` points (contour : 3 ; chemin, T61 : 2), ou null. */
function lireContour(v: Valeur, min = 3): readonly PointPlan[] | null {
  if (typeof v !== 'string' || v === '') return null;
  try {
    const brut: unknown = JSON.parse(v);
    if (!Array.isArray(brut) || brut.length < min) return null;
    const points: PointPlan[] = [];
    for (const p of brut as unknown[]) {
      const x = (p as { x?: unknown } | null)?.x;
      const y = (p as { y?: unknown } | null)?.y;
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      points.push({ x, y });
    }
    return points;
  } catch {
    return null;
  }
}

/** Placement d'une planche : les trois colonnes ensemble, sinon nul (un placement partiel n'est pas un placement). */
function lirePlacement(l: LigneLocale): PlacementPlan | null {
  const x = nombreOuNul(l.placement_x_m);
  const y = nombreOuNul(l.placement_y_m);
  const orientationDeg = nombreOuNul(l.orientation_deg);
  return x === null || y === null || orientationDeg === null || !Number.isFinite(x + y + orientationDeg) ? null : { x, y, orientationDeg };
}

const TYPES_BATIMENT_PLAN: ReadonlySet<string> = new Set<TypeBatiment>(['serre_tunnel', 'serre_chapelle', 'hangar', 'local', 'chambre_froide', 'magasin', 'autre']);

function versBatiment(l: LigneLocale): BatimentPlan {
  const type = texte(l.type);
  const detail = lireGrilleDetail(l.grille_detail);
  let batiment: BatimentPlan = {
    id: texte(l.id),
    nom: texte(l.nom),
    type: TYPES_BATIMENT_PLAN.has(type) ? (type as TypeBatiment) : 'autre',
    longueurM: nombre(l.longueur_m),
    largeurM: nombre(l.largeur_m),
    hauteurM: nombre(l.hauteur_m),
    centre: { x: nombre(l.centre_x_m), y: nombre(l.centre_y_m) },
    orientationDeg: nombre(l.orientation_deg),
    zoneId: texteOuNul(l.zone_id),
    // T88 : la grille, seulement si elle est renseignée (une serre sans grille garde la forme de T86).
    ...(typeof l.nb_chapelles === 'number' ? { nbChapelles: l.nb_chapelles } : {}),
    ...(typeof l.nb_troncons === 'number' ? { nbTroncons: l.nb_troncons } : {}),
    ...(typeof l.largeur_allee_m === 'number' ? { largeurAlleeM: l.largeur_allee_m } : {}),
    ...(detail === null ? {} : { grilleDetail: detail }),
  };
  const couverture = lireCouverture(batiment.type, l.couverture);
  if (couverture !== null) batiment = { ...batiment, couverture };
  const structure = batiment.type === 'serre_chapelle' ? structureDetaillee(batiment) : null;
  return structure === null ? batiment : { ...batiment, structure };
}

/** Ligne `emplacement` locale → Emplacement de T01 (partagé avec le formulaire d'une série, T12). */
export function versEmplacement(l: LigneLocale): Emplacement {
  const commun = {
    id: texte(l.id) as Id<'Emplacement'>,
    fermeId: texte(l.ferme_id) as Id<'Ferme'>,
    supprimeLe: texteOuNul(l.supprime_le) as Instant | null,
    zoneId: texte(l.zone_id) as Id<'Zone'>,
    code: texte(l.code),
    longueurM: nombre(l.longueur_m),
    largeurM: nombreOuNul(l.largeur_m),
    actifDu: texte(l.actif_du) as DateCalendaire,
    actifAu: texteOuNul(l.actif_au) as DateCalendaire | null,
    remplace: [],
    // Placement dans le repère de la zone (T28a) : nul tant que la planche n'est pas placée.
    placementXM: nombreOuNul(l.placement_x_m),
    placementYM: nombreOuNul(l.placement_y_m),
    orientationDeg: nombreOuNul(l.orientation_deg),
  };
  if (l.sorte === 'gouttiere') {
    // T51 : une gouttière se remplit par pains ; sans pains encore reçus du serveur, 1 par mètre.
    const pains = nombreOuNul(l.nombre_pains);
    return { ...commun, sorte: 'gouttiere', nombrePains: pains ?? painsParDefaut(commun.longueurM), nombrePlaces: nombreOuNul(l.nombre_places) };
  }
  return { ...commun, sorte: l.sorte === 'rang' ? 'rang' : 'planche' };
}

/** Ligne `occupation` locale → Occupation de T01, sur son emplacement (partagé avec T12). `anneeSeule` : l'année seule de sa plantation est connue (T142). */
export function versOccupation(l: LigneLocale, emplacement: Emplacement, anneeSeule = false): Occupation {
  const serieId = texteOuNul(l.serie_id);
  const plantationId = texteOuNul(l.plantation_id);
  const occupant: OccupantEmplacement =
    serieId !== null
      ? { sorte: 'serie', serieId: serieId as Id<'Serie'> }
      : plantationId !== null
        ? { sorte: 'plantation', plantationId: plantationId as Id<'Plantation'> }
        : { sorte: 'couverture', evenementId: texte(l.evenement_id) as Id<'Evenement'> };
  const place: PlaceOccupee =
    emplacement.sorte === 'gouttiere'
      ? { unite: 'places', nombrePlaces: nombre(l.nombre_places) }
      : { unite: 'longueur', longueurM: nombre(l.longueur_m) };
  const reelDu = texteOuNul(l.reel_du);
  return {
    id: texte(l.id) as Id<'Occupation'>,
    fermeId: texte(l.ferme_id) as Id<'Ferme'>,
    supprimeLe: texteOuNul(l.supprime_le) as Instant | null,
    emplacementId: emplacement.id,
    occupant,
    place,
    positionM: nombreOuNul(l.position_m),
    prevuDu: texte(l.prevu_du) as DateCalendaire,
    prevuAu: texte(l.prevu_au) as DateCalendaire,
    reel: reelDu === null ? null : { du: reelDu as DateCalendaire, au: texteOuNul(l.reel_au) as DateCalendaire | null },
    ...(anneeSeule ? { anneeSeule: true } : {}),
    // T154 : notée en terre ce jour-là, elle l'était au plus tard ce jour-là.
    ...(anneeSeule && reelDu !== null && typeof l.cree_le === 'string' ? { saisieLe: l.cree_le.slice(0, 10) as DateCalendaire } : {}),
  };
}

function parId(lignes: readonly LigneLocale[]): Map<string, LigneLocale> {
  const m = new Map<string, LigneLocale>();
  for (const l of lignes) m.set(texte(l.id), l);
  return m;
}

// ── Saisons, semaines ────────────────────────────────────────────────────────────────────────

function comparerSaisons(a: SaisonPlan, b: SaisonPlan): number {
  return a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Saison affichée par défaut : celle qui contient aujourd'hui ; sinon la plus récente commencée
 * avant aujourd'hui ; sinon la première ; aucune → null. Dates 'AAAA-MM-JJ' : l'ordre du texte
 * est celui des jours.
 */
export function saisonParDefaut(saisons: readonly SaisonPlan[], aujourdhui: string): SaisonPlan | null {
  const triees = [...saisons].sort(comparerSaisons);
  let contient: SaisonPlan | null = null;
  let commencee: SaisonPlan | null = null;
  for (const s of triees) {
    if (s.debut <= aujourdhui && aujourdhui <= s.fin) contient = s;
    if (s.debut <= aujourdhui) commencee = s;
  }
  return contient ?? commencee ?? triees[0] ?? null;
}

function semainesDe(saison: SaisonPlan): SemainePlan[] {
  const premiere = semaineIso(saison.debut as DateCalendaire);
  const derniere = semaineIso(saison.fin as DateCalendaire);
  const lundiFin = lundiDeSemaine(derniere.annee, derniere.semaine);
  const semaines: SemainePlan[] = [];
  // Sept jours entre deux lundis : on avance semaine par semaine, sans trou.
  for (let lundi = lundiDeSemaine(premiere.annee, premiere.semaine); lundi <= lundiFin; lundi = ajouterJours(lundi, 7)) {
    const s = semaineIso(lundi);
    semaines.push({ annee: s.annee, semaine: s.semaine, libelle: `S${String(s.semaine).padStart(2, '0')}`, lundi });
  }
  return semaines;
}

// ── Familles ─────────────────────────────────────────────────────────────────────────────────

/** Nom sans accents ni casse : « Astéracées » → 'asteracees'. */
function normaliser(nom: string): string {
  return nom
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Clé de couleur de la famille (jetons FAMILLES, T27b) : les 4 de T16 (Astéracées = salades,
 * Brassicacées ou Crucifères = cruciferes, Apiacées = racines), les autres familles de la
 * bibliothèque commune sous leur nom sans accents, et « autre » pour tout le reste (famille propre
 * à la ferme, inconnue, absente).
 */
const CLES_PAR_NOM: ReadonlyMap<string, CleFamille> = new Map<string, CleFamille>([
  ['asteracees', 'salades'],
  ['brassicacees', 'cruciferes'],
  ['cruciferes', 'cruciferes'],
  ['apiacees', 'racines'],
  ...(
    ['solanacees', 'alliacees', 'amaranthacees', 'asparagacees', 'convolvulacees', 'cucurbitacees', 'fabacees', 'lamiacees', 'paeoniacees', 'poacees', 'polygonacees', 'rosacees', 'valerianacees'] as const
  ).map((cle) => [cle, cle] as const),
]);

export function cleFamille(nomFamille: string | null): CleFamille {
  return (nomFamille === null ? undefined : CLES_PAR_NOM.get(normaliser(nomFamille))) ?? 'autre';
}

// ── Plan ─────────────────────────────────────────────────────────────────────────────────────

/** Emplacement actif sur la saison : [actif_du, actif_au[ recoupe la saison. */
function actifSurSaison(l: LigneLocale, saison: SaisonPlan): boolean {
  if (l.supprime_le !== null && l.supprime_le !== undefined) return false;
  const du = texte(l.actif_du);
  const au = texteOuNul(l.actif_au);
  return du <= saison.fin && (au === null || au > saison.debut);
}

/** [du, au[ recoupe [début, fin + 1 jour[ de la saison ? (au nul : sans fin.) */
function recoupe(du: string, au: string | null, saison: SaisonPlan): boolean {
  return du <= saison.fin && (au === null || au > saison.debut);
}

/**
 * Les occupations d'une planche qui peuvent peser sur un conflit de la saison : celles qui la touchent, et celles qui
 * les croisent (elles en découpent les dates). Les autres années n'ont rien à y dire : cinq fois moins à comparer.
 */
function autourDeLaSaison(occupations: readonly Occupation[], periodes: readonly PeriodeOccupation[], saison: SaisonPlan): readonly Occupation[] {
  let debut = saison.debut;
  let fin: string | null = saison.fin;
  for (const { du, au } of periodes) {
    if (!recoupe(du, au, saison)) continue;
    if (du < debut) debut = du;
    if (au === null || (fin !== null && au > fin)) fin = au;
  }
  return occupations.filter((_, i) => {
    const p = periodes[i];
    return p === undefined || ((fin === null || p.du <= fin) && (p.au === null || p.au >= debut));
  });
}

interface Culture {
  readonly libelle: string;
  readonly famille: string | null;
  readonly cleFamille: CleFamille;
  readonly plantee?: string;
  readonly dessin: string;
  readonly espece?: string;
}

const COUVERTURE: Culture = { libelle: 'Couverture', famille: null, cleFamille: 'autre', dessin: 'pousse' };

/**
 * Libellé et famille de chaque occupation : série ou plantation → espèce, variété, famille.
 * Calculés à la demande (barres de la saison, noms des conflits) et retenus par série ou
 * plantation : le plan en lit quelques centaines, pas les 3 000 occupations.
 */
function cultures(donnees: DonneesPlan, aujourdhui: string): (occupation: LigneLocale) => Culture {
  const series = parId(donnees.serie);
  const plantations = parId(donnees.plantation);
  const especes = parId(donnees.espece);
  const varietes = parId(donnees.variete);
  const familles = parId(donnees.famille);
  const parOccupant = new Map<string, Culture>();

  function depuis(occupant: LigneLocale | undefined): Culture {
    const especeId = occupant === undefined ? null : texteOuNul(occupant.espece_id);
    const varieteId = occupant === undefined ? null : texteOuNul(occupant.variete_id);
    const espece = especeId === null ? undefined : especes.get(especeId);
    const variete = varieteId === null ? undefined : varietes.get(varieteId);
    const nomEspece = espece === undefined ? 'Culture' : texte(espece.nom);
    const familleId = espece === undefined ? null : texteOuNul(espece.famille_id);
    const ligneFamille = familleId === null ? undefined : familles.get(familleId);
    const famille = ligneFamille === undefined ? null : texte(ligneFamille.nom);
    return { libelle: variete === undefined ? nomEspece : `${nomEspece} ${texte(variete.nom)}`, famille, cleFamille: cleFamille(famille), dessin: dessinDeCulture(nomEspece, famille), espece: nomEspece, ...(texteOuNul(occupant?.date_plantation) === null ? {} : { plantee: libellePlantee(texte(occupant?.date_plantation), texteOuNul(occupant?.precision_date), aujourdhui) }) };
  }

  function retenue(id: string, table: ReadonlyMap<string, LigneLocale>): Culture {
    let c = parOccupant.get(id);
    if (c === undefined) {
      c = depuis(table.get(id));
      parOccupant.set(id, c);
    }
    return c;
  }

  return (o) => {
    const serieId = texteOuNul(o.serie_id);
    if (serieId !== null) return retenue(serieId, series);
    const plantationId = texteOuNul(o.plantation_id);
    if (plantationId !== null) return retenue(plantationId, plantations);
    return COUVERTURE;
  };
}

function comparerTexte(a: string, ida: string, b: string, idb: string): number {
  return COLLATEUR.compare(a, b) || (ida < idb ? -1 : ida > idb ? 1 : 0);
}

/**
 * Lignes groupées : zone racine, ses emplacements directs, puis ses chapelles (sous-zones),
 * chacune suivie de ses emplacements ; une sous-zone plus profonde se range sous sa chapelle.
 */
function grouper(donnees: DonneesPlan, actifs: readonly LigneLocale[]): { zoneId: string; chapelleId: string | null; lignes: LigneLocale[] }[] {
  const zones = parId(donnees.zone);
  /** Zone racine et chapelle de chaque zone (null pour une racine). */
  const rattachement = new Map<string, { racine: string; chapelle: string | null }>();
  function rattacher(zoneId: string): { racine: string; chapelle: string | null } | null {
    const connu = rattachement.get(zoneId);
    if (connu !== undefined) return connu;
    // Remonte jusqu'à la racine ; la chapelle est la zone juste sous elle.
    const chemin: string[] = [];
    let courante: string | null = zoneId;
    const vues = new Set<string>();
    while (courante !== null) {
      if (vues.has(courante)) return null; // Boucle dans les zones : ligne ignorée.
      vues.add(courante);
      const z = zones.get(courante);
      if (z === undefined) return null;
      chemin.push(courante);
      courante = texteOuNul(z.zone_parente_id);
    }
    const racine = chemin[chemin.length - 1] ?? zoneId;
    const chapelle = chemin.length >= 2 ? (chemin[chemin.length - 2] ?? null) : null;
    const r = { racine, chapelle };
    rattachement.set(zoneId, r);
    return r;
  }

  const groupes = new Map<string, { zoneId: string; chapelleId: string | null; lignes: LigneLocale[] }>();
  for (const e of actifs) {
    const r = rattacher(texte(e.zone_id));
    if (r === null) continue;
    const cle = `${r.racine}|${r.chapelle ?? ''}`;
    let g = groupes.get(cle);
    if (g === undefined) {
      g = { zoneId: r.racine, chapelleId: r.chapelle, lignes: [] };
      groupes.set(cle, g);
    }
    g.lignes.push(e);
  }
  const nom = (id: string) => texte(zones.get(id)?.nom);
  return [...groupes.values()].sort(
    (a, b) =>
      comparerTexte(nom(a.zoneId), a.zoneId, nom(b.zoneId), b.zoneId) ||
      // Emplacements directs de la zone d'abord, puis les chapelles.
      (a.chapelleId === null ? (b.chapelleId === null ? 0 : -1) : b.chapelleId === null ? 1 : comparerTexte(nom(a.chapelleId), a.chapelleId, nom(b.chapelleId), b.chapelleId)),
  );
}

/** Le plan de la saison : semaines en colonnes, lignes groupées, barres et conflits de T03. */
export function construirePlan(donnees: DonneesPlan, options: OptionsPlan): Plan {
  const { saison, aujourdhui } = options;
  const semaines = semainesDe(saison);
  const jour0 = semaines[0] === undefined ? 0 : jourAbsolu(semaines[0].lundi as DateCalendaire);
  const joursTotal = 7 * semaines.length;
  const jourAujourdhui = jourAbsolu(aujourdhui as DateCalendaire) - jour0;
  const indexCourant = Math.floor(jourAujourdhui / 7);
  const semaineCourante = jourAujourdhui >= 0 && indexCourant < semaines.length ? indexCourant : null;
  const borner = (j: number) => Math.min(joursTotal, Math.max(0, j));

  const actifs = donnees.emplacement.filter((e) => actifSurSaison(e, saison));
  const occupationsPar = new Map<string, LigneLocale[]>();
  for (const o of donnees.occupation) {
    if (o.supprime_le !== null && o.supprime_le !== undefined) continue;
    const cle = texte(o.emplacement_id);
    const liste = occupationsPar.get(cle);
    if (liste === undefined) occupationsPar.set(cle, [o]);
    else liste.push(o);
  }
  const culture = cultures(donnees, aujourdhui);
  const series = parId(donnees.serie);
  const jourDe = (date: Valeur): number | null => (typeof date === 'string' && date !== '' ? jourAbsolu(date as DateCalendaire) - jour0 : null);
  // T164 : la semaine courante, du lundi au dimanche, pour les mètres libres de chaque zone.
  const lundi = semaineCourante === null ? undefined : (semaines[semaineCourante]?.lundi as DateCalendaire | undefined);
  const cetteSemaine = lundi === undefined ? null : { du: lundi, au: ajouterJours(lundi, 6) };
  const zones = parId(donnees.zone);
  const anneeSeule = new Set(donnees.plantation.filter((p) => p.precision_date === 'annee').map((p) => p.id));

  // T157 : toute la ferme en une fois, la suite d'une culture se cherche sur sa planche.
  const emplacements = new Map(actifs.map((e) => [texte(e.id), versEmplacement(e)]));
  const notees = [...emplacements.values()].flatMap((e) => (occupationsPar.get(e.id) ?? []).map((o) => versOccupation(o, e, anneeSeule.has(o.plantation_id ?? null))));
  const closes = new Set(donnees.serie.flatMap((x) => (serieClose(x.statut) ? [texte(x.id)] : [])));
  const reelles = occupationsReelles({ occupations: notees, aujourdhui, closes, emplacements: emplacements.values() });
  const reellesPar = new Map<string, Occupation[]>();
  for (const o of reelles) {
    const siennes = reellesPar.get(o.emplacementId);
    if (siennes === undefined) reellesPar.set(o.emplacementId, [o]);
    else siennes.push(o);
  }

  function ligneEmplacement(e: LigneLocale, zoneId: string, chapelleId: string | null): LigneEmplacementPlan {
    const emplacement = emplacements.get(texte(e.id)) ?? versEmplacement(e);
    const placement = lirePlacement(e);
    const siennes = occupationsPar.get(emplacement.id) ?? [];
    // Dans l'ordre de `siennes`.
    const occupations = reellesPar.get(emplacement.id) ?? [];

    const periodes = occupations.map(periodeOccupation);
    const trouves = detecterConflits(emplacement, autourDeLaSaison(occupations, periodes, saison)).filter((c) => recoupe(c.du, c.au, saison));
    let conflits: ConflitPlan[] = [];
    if (trouves.length > 0) {
      const lignesParId = new Map(siennes.map((o) => [texte(o.id), o]));
      const libelle = (id: string) => {
        const o = lignesParId.get(id);
        return o === undefined ? '' : culture(o).libelle;
      };
      conflits = trouves.map((c) => ({
        sorte: c.sorte,
        nom: `${NOMS_CONFLITS[c.sorte]} : ${c.occupations.map(libelle).join(' et ')}`,
        metres: metresEnCause(c, emplacement, occupations),
        occupations: c.occupations,
        du: c.du,
        au: c.au,
      }));
    }
    const enCause = new Set(conflits.flatMap((c) => c.occupations));

    const barres: BarrePlan[] = [];
    let encore: BarrePlan | undefined;
    const encoreAussi: BarrePlan[] = [];
    for (let i = 0; i < occupations.length; i++) {
      const o = occupations[i];
      const ligne = siennes[i];
      const periode = periodes[i];
      if (o === undefined || ligne === undefined || periode === undefined) continue;
      const { du, au } = periode;
      // Période vide ou inversée : pas de barre (T03 la signale en « période invalide »).
      if (au !== null && au <= du) continue;
      const dansLaSaison = recoupe(du, au, saison);
      if (!dansLaSaison && !(o.aVerifier === true && au !== null && au <= saison.debut)) continue;
      const c = culture(ligne);
      const debutJour = borner(jourAbsolu(du) - jour0);
      const finJour = au === null ? joursTotal : borner(jourAbsolu(au) - jour0);
      const serie = o.occupant.sorte === 'serie' ? series.get(o.occupant.serieId) : undefined;
      const semis = jourDe(serie?.prevu_semis_pepiniere);
      const recolte = jourDe(serie?.prevu_debut_recolte);
      // Plantée plus tôt ou plus tard que prévu, la récolte suit ; le semis, lui, est passé.
      const premiere = recolte === null ? null : borner(recolte + jourAbsolu(du) - jourAbsolu(o.prevuDu));
      const barre: BarrePlan = {
        occupationId: o.id,
        serieId: o.occupant.sorte === 'serie' ? o.occupant.serieId : null,
        plantationId: o.occupant.sorte === 'plantation' ? o.occupant.plantationId : null,
        libelle: c.libelle,
        ...(c.plantee === undefined ? {} : { plantee: c.plantee }),
        famille: c.famille,
        cleFamille: c.cleFamille,
        // T154 : une plantation prévue est « plantée » une fois son jour venu, comme le dit son libellé.
        etat: o.reel === null && !(o.occupant.sorte === 'plantation' && du <= aujourdhui) ? 'prevu' : 'reel',
        du,
        au,
        debutJour,
        finJour,
        dessin: c.dessin,
        ...(c.espece === undefined || c.espece === c.libelle ? {} : { espece: c.espece }),
        ...(semis !== null && Math.max(0, semis) < debutJour ? { semisJour: Math.max(0, semis) } : {}),
        ...(premiere !== null && premiere < finJour ? { recolteJour: Math.max(debutJour, premiere) } : {}),
        enConflit: enCause.has(o.id),
        ...(o.aVerifier === true ? { aVerifier: true as const } : {}),
        ...(o.arracheeLe === undefined ? {} : { arracheeLe: o.arracheeLe }),
        ...(o.occupant.sorte === 'serie' && (du !== o.prevuDu || au !== o.prevuAu) ? { prevu: { du: o.prevuDu, au: o.prevuAu } } : {}),
      };
      if (dansLaSaison) barres.push(barre);
      else if (encore === undefined || (encore.au ?? '') < (barre.au ?? '')) {
        if (encore !== undefined) encoreAussi.push(encore);
        encore = barre;
      } else encoreAussi.push(barre);
    }
    barres.sort((a, b) => a.debutJour - b.debutJour || (a.occupationId < b.occupationId ? -1 : a.occupationId > b.occupationId ? 1 : 0));
    const place = cetteSemaine === null ? null : placeLibre(emplacement, occupations, cetteSemaine);
    return {
      sorte: 'emplacement',
      id: emplacement.id,
      code: emplacement.code,
      zoneId,
      chapelleId,
      ...(texte(e.zone_id) === zoneId ? {} : { zoneDirecteId: texte(e.zone_id) }),
      longueurM: emplacement.longueurM,
      largeurM: emplacement.largeurM,
      ...(placement === null ? {} : { placement }),
      barres,
      conflits,
      ...(place?.unite === 'cm' && place.inconnue === undefined ? { libreCm: place.libreCm } : {}),
      ...(encore === undefined ? {} : { encore }),
      ...(encoreAussi.length === 0 ? {} : { encoreAussi }),
    };
  }

  const lignes: LignePlan[] = [];
  let zoneCourante: string | null = null;
  for (const g of grouper(donnees, actifs)) {
    if (g.zoneId !== zoneCourante) {
      zoneCourante = g.zoneId;
      const contour = lireContour(zones.get(g.zoneId)?.contour);
      lignes.push({ sorte: 'zone', id: g.zoneId, nom: texte(zones.get(g.zoneId)?.nom), ...(contour === null ? {} : { contour }) });
    }
    if (g.chapelleId !== null) lignes.push({ sorte: 'chapelle', id: g.chapelleId, nom: texte(zones.get(g.chapelleId)?.nom) });
    const tries = [...g.lignes].sort((a, b) => comparerTexte(texte(a.code), texte(a.id), texte(b.code), texte(b.id)));
    for (const e of tries) lignes.push(ligneEmplacement(e, g.zoneId, g.chapelleId));
  }

  // Bâtiments (T28c) : recopiés, sans calcul ; le champ n'existe que si la ferme en a.
  const batiments = (donnees.batiment ?? [])
    .filter((b) => b.supprime_le === null || b.supprime_le === undefined)
    .map(versBatiment)
    .sort((a, b) => comparerTexte(a.nom, a.id, b.nom, b.id));
  // T61 : chemins recopiés de même (tracé relu) ; sans nom, en dernier.
  const chemins = (donnees.chemin ?? []).flatMap((c): CheminPlan[] => {
    const points = c.supprime_le == null ? lireContour(c.points, 2) : null;
    const largeurM = c.largeur_m;
    return points === null || typeof largeurM !== 'number' ? [] : [{ id: texte(c.id), nom: texteOuNul(c.nom), points, largeurM, ...(c.nature === 'route' || c.nature === 'piste' ? { nature: c.nature } : {}) }];
  });
  chemins.sort((a, b) => (a.nom === null) !== (b.nom === null) ? (a.nom === null ? 1 : -1) : comparerTexte(a.nom ?? '', a.id, b.nom ?? '', b.id));
  // T111 : le décor, recopié de même.
  const vivantes = (l: readonly LigneLocale[] | undefined): readonly LigneLocale[] => (l ?? []).filter((a) => a.supprime_le == null);
  const arbres = vivantes(donnees.arbre).map((a): ArbrePlan => ({ id: texte(a.id), sorte: texte(a.sorte), x: nombre(a.x_m), y: nombre(a.y_m), rayonM: nombre(a.rayon_m), hauteurM: nombre(a.hauteur_m) }));
  const surfaces = vivantes(donnees.surface_plan).flatMap((s): SurfaceDuPlan[] => {
    const contour = lireContour(s.contour);
    return contour === null ? [] : [{ id: texte(s.id), genre: texte(s.genre), contour }];
  });
  // T86 : les sous-zones, recopiées de même (la 3D dessine une bande par sous-zone d'une serre, qu'elle ait des planches ou non).
  const sousZones = donnees.zone
    .flatMap((z): SousZonePlan[] => {
      const parenteId = texteOuNul(z.zone_parente_id);
      if (z.supprime_le != null || parenteId === null) return [];
      const contour = lireContour(z.contour);
      const place = placeDansLaSerre(z);
      return [{ id: texte(z.id), nom: texte(z.nom), parenteId, ...(contour === null ? {} : { contour }), ...place }];
    })
    .sort((a, b) => comparerTexte(a.nom, a.id, b.nom, b.id));
  return {
    saison,
    semaines,
    semaineCourante,
    lignes,
    ...(batiments.length === 0 ? {} : { batiments }),
    ...(chemins.length === 0 ? {} : { chemins }),
    ...(sousZones.length === 0 ? {} : { sousZones }),
    ...(arbres.length === 0 ? {} : { arbres }),
    ...(surfaces.length === 0 ? {} : { surfaces }),
  };
}

// ── Lecture par la porte ─────────────────────────────────────────────────────────────────────

/** Saisons de la ferme, non supprimées, triées par début. */
export async function chargerSaisons(porte: PorteDonnees, fermeId: string): Promise<SaisonPlan[]> {
  const lignes = await porte.lire<LigneLocale>(
    'SELECT id, nom, debut, fin FROM saison WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY debut, id',
    [fermeId],
  );
  return lignes.map((l) => ({ id: texte(l.id), nom: texte(l.nom), debut: texte(l.debut), fin: texte(l.fin) })).sort(comparerSaisons);
}

/** Lignes qui décrivent la ferme : zones, emplacements, bibliothèque (espèces, variétés, familles). */
type StructurePlan = Pick<DonneesPlan, 'zone' | 'emplacement' | 'espece' | 'variete' | 'famille' | 'chemin' | 'arbre' | 'surface_plan'> & { readonly batiment: readonly LigneLocale[] };
/** Ce qui occupe les emplacements : occupations, et les séries et plantations qu'elles portent. */
type OccupationsPlan = Pick<DonneesPlan, 'occupation' | 'serie' | 'plantation'>;

/** Colonnes lues : seules celles dont le plan se sert (moins de données à faire passer du worker). */
const COLONNES = {
  zone: 'id, nom, zone_parente_id, contour, chapelle_debut, chapelle_fin, troncon, supprime_le',
  emplacement:
    'id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, nombre_pains, actif_du, actif_au, supprime_le, placement_x_m, placement_y_m, orientation_deg',
  batiment: 'id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, grille_detail, couverture, supprime_le',
  occupation:
    'id, ferme_id, emplacement_id, serie_id, plantation_id, evenement_id, longueur_m, nombre_places, position_m, prevu_du, prevu_au, reel_du, reel_au, supprime_le, cree_le',
  occupant: 'id, espece_id, variete_id',
  dates: 'prevu_semis_pepiniere, prevu_debut_recolte',
  reference: 'id, nom',
} as const;

/**
 * T11b : zones vivantes, c'est-à-dire non supprimées et dont aucune zone parente n'est supprimée
 * (ni absente) : une zone supprimée emporte ses sous-zones et ses emplacements, comme les autres
 * lignes supprimées. Rend ces zones et les emplacements qui s'y rattachent, et les bâtiments
 * sans zone ou rattachés à l'une d'elles (T11f).
 */
function sansZonesSupprimees(
  zones: readonly LigneLocale[],
  emplacements: readonly LigneLocale[],
  batiments: readonly LigneLocale[],
): { zone: LigneLocale[]; emplacement: LigneLocale[]; batiment: LigneLocale[] } {
  const parId = new Map(zones.map((z) => [texte(z.id), z]));
  const vivante = new Map<string, boolean>();
  function estVivante(id: string, profondeur: number): boolean {
    const connue = vivante.get(id);
    if (connue !== undefined) return connue;
    const z = parId.get(id);
    // Zone absente, supprimée, ou chaîne de parentes trop longue (boucle) : pas vivante.
    let r = z !== undefined && texteOuNul(z.supprime_le) === null && profondeur < parId.size;
    if (r && z !== undefined) {
      const parente = texteOuNul(z.zone_parente_id);
      r = parente === null || estVivante(parente, profondeur + 1);
    }
    vivante.set(id, r);
    return r;
  }
  return {
    zone: zones.filter((z) => estVivante(texte(z.id), 0)),
    emplacement: emplacements.filter((e) => estVivante(texte(e.zone_id), 0)),
    // T11f : un bâtiment sans zone reste ; rattaché à une zone, il suit son sort.
    batiment: batiments.filter((b) => {
      const zone = texteOuNul(b.zone_id);
      return zone === null || estVivante(zone, 0);
    }),
  };
}

/** Zones, emplacements et bibliothèque de la ferme (référence commune comprise : ferme_id nul). */
async function lireStructure(porte: PorteDonnees, fermeId: string): Promise<StructurePlan> {
  const [zones, emplacements, espece, variete, famille, batiment, chemin, arbre, surface_plan] = await Promise.all([
    porte.lire<LigneLocale>(`SELECT ${COLONNES.zone} FROM zone WHERE ferme_id = ?`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.emplacement} FROM emplacement WHERE ferme_id = ?`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.reference}, famille_id FROM espece WHERE ferme_id = ? OR ferme_id IS NULL`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.reference} FROM variete WHERE ferme_id = ? OR ferme_id IS NULL`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.reference} FROM famille WHERE ferme_id = ? OR ferme_id IS NULL`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.batiment} FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL`, [fermeId]),
    porte.lire<LigneLocale>('SELECT id, nom, points, largeur_m, nature, supprime_le FROM chemin WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
    porte.lire<LigneLocale>('SELECT id, x_m, y_m, rayon_m, hauteur_m, sorte FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
    porte.lire<LigneLocale>('SELECT id, genre, contour FROM surface_plan WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
  ]);
  return { ...sansZonesSupprimees(zones, emplacements, batiment), espece, variete, famille, chemin, arbre, surface_plan };
}

const marques = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/**
 * Occupations non supprimées de la ferme, toutes saisons confondues (les conflits de T03 se
 * calculent sur toutes), avec leurs séries et plantations.
 */
async function lireOccupations(porte: PorteDonnees, fermeId: string): Promise<OccupationsPlan> {
  const [occupation, serie, plantation] = await Promise.all([
    porte.lire<LigneLocale>(`SELECT ${COLONNES.occupation} FROM occupation WHERE ferme_id = ? AND supprime_le IS NULL`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.occupant}, statut, ${COLONNES.dates} FROM serie WHERE ferme_id = ?`, [fermeId]),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.occupant}, date_plantation, precision_date FROM plantation WHERE ferme_id = ?`, [fermeId]),
  ]);
  return { occupation, serie, plantation };
}

/**
 * Occupations de ces emplacements (toutes saisons), avec l'espèce et la variété de leur série ou
 * plantation, en une seule requête (index sur l'emplacement, jointures sur l'id).
 */
async function lireOccupationsDesEmplacements(porte: PorteDonnees, fermeId: string, emplacementIds: readonly string[]): Promise<OccupationsPlan> {
  if (emplacementIds.length === 0) return { occupation: [], serie: [], plantation: [] };
  const lignes = await porte.lire<LigneLocale>(
    `SELECT ${COLONNES.occupation.split(', ').map((c) => `o.${c}`).join(', ')},
       s.espece_id AS s_espece_id, s.variete_id AS s_variete_id, s.statut AS s_statut, s.prevu_semis_pepiniere AS s_semis, s.prevu_debut_recolte AS s_recolte, p.espece_id AS p_espece_id, p.variete_id AS p_variete_id,
       p.date_plantation AS p_date, p.precision_date AS p_precision
     FROM occupation o
     LEFT JOIN serie s ON s.id = o.serie_id
     LEFT JOIN plantation p ON p.id = o.plantation_id
     WHERE o.emplacement_id IN (${marques(emplacementIds.length)})`,
    [...emplacementIds],
  );
  const occupation: LigneLocale[] = [];
  const serie = new Map<string, LigneLocale>();
  const plantation = new Map<string, LigneLocale>();
  for (const l of lignes) {
    if (l.ferme_id !== fermeId || (l.supprime_le !== null && l.supprime_le !== undefined)) continue;
    const { s_espece_id, s_variete_id, s_statut, s_semis, s_recolte, p_espece_id, p_variete_id, p_date, p_precision, ...o } = l;
    occupation.push(o);
    const serieId = texteOuNul(o.serie_id);
    if (serieId !== null) serie.set(serieId, { id: serieId, espece_id: s_espece_id ?? null, variete_id: s_variete_id ?? null, statut: s_statut ?? null, prevu_semis_pepiniere: s_semis ?? null, prevu_debut_recolte: s_recolte ?? null });
    const plantationId = texteOuNul(o.plantation_id);
    if (plantationId !== null) plantation.set(plantationId, { id: plantationId, espece_id: p_espece_id ?? null, variete_id: p_variete_id ?? null, date_plantation: p_date ?? null, precision_date: p_precision ?? null });
  }
  return { occupation, serie: [...serie.values()], plantation: [...plantation.values()] };
}

/** Toutes les lignes de la ferme dont le plan se sert, quelle que soit la saison. */
export async function lireDonneesPlan(porte: PorteDonnees, fermeId: string): Promise<DonneesPlan> {
  const [structure, occupations] = await Promise.all([lireStructure(porte, fermeId), lireOccupations(porte, fermeId)]);
  return { ...structure, ...occupations };
}

/** Lit les lignes de la ferme par la porte, puis construit le plan. */
export async function chargerPlan(porte: PorteDonnees, fermeId: string, options: OptionsPlan): Promise<Plan> {
  return construirePlan(await lireDonneesPlan(porte, fermeId), options);
}

/** Début du plan, et la structure de toute la ferme (zones et emplacements, sans occupation). */
export interface DonneesDebutDePlan extends DonneesPlan {
  /**
   * Toutes les zones et tous les emplacements, sans occupation : le plan construit dessus a
   * exactement les lignes du plan complet (elles ne dépendent pas des occupations), de quoi
   * réserver sa hauteur avant qu'il soit lu.
   */
  readonly structure: DonneesPlan;
}

/**
 * T13u : découpe des lectures du début du plan en petites requêtes. La base n'a qu'une connexion
 * et une requête partie ne s'interrompt pas : à froid sur la grande ferme, tous les emplacements
 * d'un coup la tenaient 0,2 à 0,45 s, et les occupations du début 0,5 à 0,7 s. Découpées, une
 * saisie n'attend jamais qu'un morceau (le préchargement cède entre deux, `prechargerPlan`).
 * Sans découpe (Infinity), une requête de chaque : le moins d'allers-retours.
 */
export interface DecoupeDebut {
  /** Emplacements par page, pour la structure (toute la ferme). */
  readonly emplacementsParPage: number;
  /** Emplacements par requête des occupations du début. */
  readonly emplacementsParLot: number;
}

export const SANS_DECOUPE: DecoupeDebut = { emplacementsParPage: Infinity, emplacementsParLot: Infinity };
/** Découpe du préchargement (travail de fond qui cède aux saisies). */
export const DECOUPE_FOND: DecoupeDebut = { emplacementsParPage: 150, emplacementsParLot: 4 };

/**
 * Tous les emplacements de la ferme ; par pages (dans l'ordre des id, par l'index de la clé) si
 * `decoupe()` le demande. Relue avant chaque page : une découpe levée en route lit tout le reste
 * d'un coup.
 */
async function lireEmplacements(porte: PorteDonnees, fermeId: string, decoupe: () => DecoupeDebut): Promise<LigneLocale[]> {
  const tous: LigneLocale[] = [];
  for (let apres = ''; ; ) {
    const n = decoupe().emplacementsParPage;
    const page =
      apres === '' && !Number.isFinite(n)
        ? await porte.lire<LigneLocale>(`SELECT ${COLONNES.emplacement} FROM emplacement WHERE ferme_id = ?`, [fermeId])
        : await porte.lire<LigneLocale>(
            `SELECT ${COLONNES.emplacement} FROM emplacement WHERE ferme_id = ?1 AND id > ?2 ORDER BY id LIMIT ${Number.isFinite(n) ? String(n) : '-1'}`,
            [fermeId, apres],
          );
    tous.push(...page);
    const derniere = page.at(-1);
    if (!Number.isFinite(n) || page.length < n || derniere === undefined) return tous;
    apres = texte(derniere.id);
  }
}

/**
 * Lignes du début du plan, pour le premier affichage : celles des premières zones seulement
 * (dans l'ordre du plan), jusqu'à au moins `emplacements` emplacements, avec toutes leurs
 * occupations : le plan construit dessus est exact pour ces lignes-là (les conflits d'un
 * emplacement ne dépendent que des siennes). Peu de lignes à lire : il s'affiche vite, le plan
 * complet le remplace ensuite. Indépendantes de la saison.
 */
export async function lireDebutDePlan(
  porte: PorteDonnees,
  fermeId: string,
  emplacements: number,
  decoupe: () => DecoupeDebut = () => SANS_DECOUPE,
): Promise<DonneesDebutDePlan> {
  // Peu de requêtes : chacune coûte un aller-retour vers le worker de la base.
  const [petites, emplacementsLus, batimentsLus] = await Promise.all([
    porte.lire<LigneLocale>(
      `SELECT 'zone' AS t, id, nom, zone_parente_id AS lien, contour, supprime_le, chapelle_debut, chapelle_fin, troncon FROM zone WHERE ferme_id = ?1
       UNION ALL SELECT 'espece', id, nom, famille_id, NULL, NULL, NULL, NULL, NULL FROM espece WHERE ferme_id = ?1 OR ferme_id IS NULL
       UNION ALL SELECT 'variete', id, nom, NULL, NULL, NULL, NULL, NULL, NULL FROM variete WHERE ferme_id = ?1 OR ferme_id IS NULL
       UNION ALL SELECT 'famille', id, nom, NULL, NULL, NULL, NULL, NULL, NULL FROM famille WHERE ferme_id = ?1 OR ferme_id IS NULL`,
      [fermeId],
    ),
    lireEmplacements(porte, fermeId, decoupe),
    porte.lire<LigneLocale>(`SELECT ${COLONNES.batiment} FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL`, [fermeId]),
  ]);
  const de = (t: string) => petites.filter((l) => l.t === t);
  const {
    zone: zones,
    emplacement: tous,
    batiment,
  } = sansZonesSupprimees(
    de('zone').map((l) => ({
      id: l.id ?? null,
      nom: l.nom ?? null,
      zone_parente_id: l.lien ?? null,
      contour: l.contour ?? null,
      supprime_le: l.supprime_le ?? null,
      chapelle_debut: l.chapelle_debut ?? null,
      chapelle_fin: l.chapelle_fin ?? null,
      troncon: l.troncon ?? null,
    })),
    emplacementsLus,
    batimentsLus,
  );
  const espece = de('espece').map((l) => ({ id: l.id ?? null, nom: l.nom ?? null, famille_id: l.lien ?? null }));
  const variete = de('variete').map((l) => ({ id: l.id ?? null, nom: l.nom ?? null }));
  const famille = de('famille').map((l) => ({ id: l.id ?? null, nom: l.nom ?? null }));

  const emplacementsDe = new Map<string, LigneLocale[]>();
  for (const e of tous) {
    const z = texte(e.zone_id);
    emplacementsDe.set(z, [...(emplacementsDe.get(z) ?? []), e]);
  }
  const enfants = new Map<string, string[]>();
  for (const z of zones) {
    const parente = texteOuNul(z.zone_parente_id);
    if (parente !== null) enfants.set(parente, [...(enfants.get(parente) ?? []), texte(z.id)]);
  }
  const racines = zones
    .filter((z) => texteOuNul(z.zone_parente_id) === null)
    .sort((a, b) => comparerTexte(texte(a.nom), texte(a.id), texte(b.nom), texte(b.id)));
  // Premières zones racines (avec leurs sous-zones) jusqu'au nombre d'emplacements voulu.
  const vues = new Set<string>();
  const emplacement: LigneLocale[] = [];
  for (const racine of racines) {
    if (emplacement.length >= emplacements) break;
    const pile = [texte(racine.id)];
    while (pile.length > 0) {
      const id = pile.pop();
      if (id === undefined || vues.has(id)) continue;
      vues.add(id);
      emplacement.push(...(emplacementsDe.get(id) ?? []));
      pile.push(...(enfants.get(id) ?? []));
    }
  }
  // T13u : occupations lues par lots si `decoupe()` le demande (une requête par lot).
  const ids = emplacement.map((e) => texte(e.id));
  const parLot = Math.max(1, decoupe().emplacementsParLot);
  const lots: string[][] = [];
  for (let i = 0; i < ids.length; i += parLot) lots.push(ids.slice(i, i + parLot));
  const lus = await Promise.all(lots.map((lot) => lireOccupationsDesEmplacements(porte, fermeId, lot)));
  const occupations: OccupationsPlan = {
    occupation: lus.flatMap((l) => l.occupation),
    serie: [...new Map(lus.flatMap((l) => l.serie).map((x) => [texte(x.id), x])).values()],
    plantation: [...new Map(lus.flatMap((l) => l.plantation).map((x) => [texte(x.id), x])).values()],
  };
  const bibliotheque = { zone: zones, espece, variete, famille, batiment };
  return {
    ...bibliotheque,
    emplacement,
    ...occupations,
    structure: { ...bibliotheque, emplacement: tous, occupation: [], serie: [], plantation: [] },
  };
}

// ── Virtualisation ───────────────────────────────────────────────────────────────────────────

/**
 * Lignes à dessiner : [debut, fin[ couvre toutes celles qui recoupent la vue, plus au plus
 * `marge` de chaque côté, borné à [0, total].
 */
export function fenetreVisible(o: {
  readonly defilement: number;
  readonly hauteurVue: number;
  readonly hauteurLigne: number;
  readonly total: number;
  readonly marge: number;
}): { readonly debut: number; readonly fin: number } {
  if (o.total <= 0 || o.hauteurLigne <= 0) return { debut: 0, fin: 0 };
  const borner = (n: number) => Math.min(o.total, Math.max(0, n));
  const premiere = borner(Math.floor(o.defilement / o.hauteurLigne));
  const derniere = borner(Math.ceil((o.defilement + Math.max(0, o.hauteurVue)) / o.hauteurLigne));
  const debut = borner(premiere - o.marge);
  return { debut, fin: Math.max(debut, borner(derniere + o.marge)) };
}
