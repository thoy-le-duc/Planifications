/**
 * Lectures de l'éditeur de placement (T28b) : requêtes surveillées de la porte et conversion des
 * lignes locales (snake_case, JSON en texte) en objets typés. Une ligne illisible est écartée.
 */
import { TYPES_BATIMENT, type TypeBatiment } from './coeur.ts';
import type { PorteDonnees, RequeteSurveillee } from '@planif/sync';
import type { Position, Point } from './tuiles.ts';

type Ligne = Readonly<Record<string, unknown>>;

export interface Batiment {
  readonly id: string;
  readonly nom: string;
  readonly type: TypeBatiment;
  readonly centre: Point;
  readonly orientationDeg: number;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly hauteurM: number;
  readonly zoneId: string | null;
  /** Posé dans le brouillon, pas encore écrit. */
  readonly nouveau: boolean;
  /**
   * T88 : la ligne lue, d'où le morceau de la zone (bandes-serre.ts, `grilleDe`) tire la grille de la serre (nb_chapelles,
   * nb_troncons, largeur_allee_m) ; absente pour un bâtiment du brouillon : une bande par sous-zone (T86). Gardée brute pour
   * ne pas alourdir le morceau de l'éditeur (budget.json).
   */
  readonly ligne?: Readonly<Record<string, unknown>>;
}

export interface Zone {
  readonly id: string;
  readonly nom: string;
  readonly contour: readonly Point[] | null;
  /** Zone qui contient celle-ci ; null (ou absent) : zone de premier niveau, éventuellement un site à part. */
  readonly parenteId?: string | null;
  /** Type d'abri de la zone (plein_champ, tunnel, serre, hors_sol) ; absent : inconnu. */
  readonly typeAbri?: string | null;
  /** T112b : place de la zone dans la grille de la serre de sa parente (serre-module), comptée de 1 ; nulles ou absentes : rangée par nom. */
  readonly chapelleDebut?: number | null;
  readonly chapelleFin?: number | null;
  readonly troncon?: number | null;
}

export interface Planche {
  readonly id: string;
  readonly zoneId: string;
  readonly code: string;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly placement: { readonly x: number; readonly y: number; readonly orientation_deg: number };
}

export interface FermeLue {
  readonly position: Position | null;
  readonly origine: Position | null;
}

export const TYPES: readonly { readonly valeur: TypeBatiment; readonly libelle: string }[] = [
  { valeur: 'serre_tunnel', libelle: 'Serre tunnel' },
  { valeur: 'serre_chapelle', libelle: 'Serre chapelle' },
  { valeur: 'hangar', libelle: 'Hangar' },
  { valeur: 'local', libelle: 'Local' },
  { valeur: 'chambre_froide', libelle: 'Chambre froide' },
  { valeur: 'magasin', libelle: 'Magasin' },
  { valeur: 'autre', libelle: 'Autre' },
];

const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const texte = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const entierOuNul = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

function json(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
}

function position(v: unknown): Position | null {
  const j = json(v);
  if (typeof j !== 'object' || j === null) return null;
  const { latitude, longitude } = j as { latitude?: unknown; longitude?: unknown };
  const la = nombre(latitude);
  const lo = nombre(longitude);
  return la === null || lo === null ? null : { latitude: la, longitude: lo };
}

/** Liste JSON de points {x, y} lue, avec `min` points au moins (contour : 3 ; chemin, T61 : 2) ; null sinon. */
function pointsDe(v: unknown, min = 3): Point[] | null {
  const j = json(v);
  if (!Array.isArray(j)) return null;
  const points: Point[] = [];
  for (const p of j as unknown[]) {
    const x = nombre((p as { x?: unknown } | null)?.x);
    const y = nombre((p as { y?: unknown } | null)?.y);
    if (x === null || y === null) return null;
    points.push({ x, y });
  }
  return points.length >= min ? points : null;
}

const estType = (v: unknown): v is TypeBatiment => (TYPES_BATIMENT as readonly unknown[]).includes(v);

export const requeteFerme = (fermeId: string): RequeteSurveillee<FermeLue | null> => ({
  sql: 'SELECT position, origine_plan FROM ferme WHERE id = ?',
  parametres: [fermeId],
  tables: ['ferme'],
  convertir: (l: Ligne) => ({ position: position(l.position), origine: position(l.origine_plan) }),
});

/** Rôle de l'utilisateur dans la ferme (une ligne par adhésion acceptée). */
export const requeteRoles = (fermeId: string, utilisateurId: string): RequeteSurveillee<string> => ({
  sql: "SELECT role FROM membre WHERE ferme_id = ? AND utilisateur_id = ? AND etat = 'accepte' AND supprime_le IS NULL",
  parametres: [fermeId, utilisateurId],
  tables: ['membre'],
  convertir: (l: Ligne) => texte(l.role) ?? '',
});

export const requeteBatiments = (fermeId: string): RequeteSurveillee<Batiment | null> => ({
  // T88 : toutes les colonnes (grille de la serre comprise) ; la liste explicite pesait sur le morceau de l'éditeur.
  sql: 'SELECT * FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id',
  parametres: [fermeId],
  tables: ['batiment'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    const nom = texte(l.nom);
    const [longueurM, largeurM, hauteurM, x, y, o] = [l.longueur_m, l.largeur_m, l.hauteur_m, l.centre_x_m, l.centre_y_m, l.orientation_deg].map(nombre);
    if (id === null || nom === null || !estType(l.type) || longueurM == null || largeurM == null || hauteurM == null || x == null || y == null || o == null) return null;
    return {
      id,
      nom,
      type: l.type,
      centre: { x, y },
      orientationDeg: o,
      longueurM,
      largeurM,
      hauteurM,
      zoneId: texte(l.zone_id),
      nouveau: false,
      ligne: l,
    };
  },
});

export const requeteZones = (fermeId: string): RequeteSurveillee<Zone | null> => ({
  sql: 'SELECT id, nom, contour, zone_parente_id, type_abri, chapelle_debut, chapelle_fin, troncon FROM zone WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY nom, id',
  parametres: [fermeId],
  tables: ['zone'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    if (id === null) return null;
    const zone: Zone = { id, nom: texte(l.nom) ?? '', contour: pointsDe(l.contour), parenteId: texte(l.zone_parente_id), typeAbri: texte(l.type_abri) };
    // T112b : la place dans une serre-module, posée seulement si la ligne en a une (une zone d'avant garde sa forme).
    const debut = entierOuNul(l.chapelle_debut);
    const fin = entierOuNul(l.chapelle_fin);
    const troncon = entierOuNul(l.troncon);
    return debut === null && fin === null && troncon === null ? zone : { ...zone, chapelleDebut: debut, chapelleFin: fin, troncon };
  },
});

export const requetePlanches = (fermeId: string): RequeteSurveillee<Planche | null> => ({
  sql: "SELECT id, zone_id, code, longueur_m, largeur_m, placement_x_m, placement_y_m, orientation_deg FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND sorte = 'planche' AND placement_x_m IS NOT NULL ORDER BY id",
  parametres: [fermeId],
  tables: ['emplacement'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    const zoneId = texte(l.zone_id);
    const [longueurM, largeurM, x, y, o] = [l.longueur_m, l.largeur_m, l.placement_x_m, l.placement_y_m, l.orientation_deg].map(nombre);
    if (id === null || zoneId === null || longueurM == null || largeurM == null || x == null || y == null || o == null) return null;
    return { id, zoneId, code: texte(l.code) ?? '', longueurM, largeurM, placement: { x, y, orientation_deg: o } };
  },
});

/** Un emplacement placé (planche, rang, gouttière…) : de quoi le replacer quand le contour de sa zone change. */
export interface EmplacementPlace {
  readonly id: string;
  readonly zoneId: string;
  readonly placement: { readonly x: number; readonly y: number; readonly orientation_deg: number };
}

/** Tous les emplacements placés, sans filtre de sorte ni de dimensions. */
export const requeteEmplacementsPlaces = (fermeId: string): RequeteSurveillee<EmplacementPlace | null> => ({
  sql: 'SELECT id, zone_id, placement_x_m, placement_y_m, orientation_deg FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND placement_x_m IS NOT NULL',
  parametres: [fermeId],
  tables: ['emplacement'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    const zoneId = texte(l.zone_id);
    const [x, y, o] = [l.placement_x_m, l.placement_y_m, l.orientation_deg].map(nombre);
    if (id === null || zoneId === null || x == null || y == null || o == null) return null;
    return { id, zoneId, placement: { x, y, orientation_deg: o } };
  },
});

/** T85 : un emplacement en service (non supprimé, `actif_au` nul) dont la longueur est connue, placé ou non. */
export interface EmplacementEnService {
  readonly id: string;
  readonly zoneId: string;
  readonly code: string;
  readonly longueurM: number;
  /** Inconnue ou nulle : 0,80 m pour le rangement. */
  readonly largeurM: number | null;
  readonly placement: { readonly x: number; readonly y: number; readonly orientation_deg: number } | null;
}

/** T57 : une vanne, sa position sur le plan (repère de la ferme) ou nulle, et les planches qu'elle arrose ce jour-là. */
export interface Vanne {
  readonly id: string;
  readonly nom: string;
  readonly position: Point | null;
  readonly planches: readonly string[];
}

/** Vannes non supprimées, par numéro ; leurs planches : liens non supprimés actifs le jour `jour`. */
export const requeteVannes = (fermeId: string, jour: string): RequeteSurveillee<Vanne | null> => ({
  sql: `SELECT v.id, v.nom, v.placement_x_m, v.placement_y_m,
          (SELECT json_group_array(se.emplacement_id) FROM secteur_emplacement se WHERE se.secteur_irrigation_id = v.id AND se.ferme_id = v.ferme_id
             AND se.supprime_le IS NULL AND se.du <= ? AND (se.au IS NULL OR se.au >= ?)) AS planches
        FROM secteur_irrigation v WHERE v.ferme_id = ? AND v.supprime_le IS NULL ORDER BY v.numero_vanne, v.id`,
  parametres: [jour, jour, fermeId],
  tables: ['secteur_irrigation', 'secteur_emplacement'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    const x = nombre(l.placement_x_m);
    const y = nombre(l.placement_y_m);
    const planches = json(l.planches);
    return id === null ? null : { id, nom: texte(l.nom) ?? '', position: x === null || y === null ? null : { x, y }, planches: Array.isArray(planches) ? planches.filter((p): p is string => typeof p === 'string') : [] };
  },
});

/** T61 : un chemin de la ferme (ligne ouverte, repère de la ferme). */
export interface Chemin {
  readonly id: string;
  readonly nom: string | null;
  readonly points: readonly Point[];
  readonly largeurM: number;
}

export const requeteChemins = (fermeId: string): RequeteSurveillee<Chemin | null> => ({
  sql: 'SELECT id, nom, points, largeur_m FROM chemin WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id',
  parametres: [fermeId],
  tables: ['chemin'],
  convertir: (l: Ligne) => {
    const id = texte(l.id);
    const largeurM = nombre(l.largeur_m);
    const points = pointsDe(l.points, 2);
    return id === null || largeurM === null || points === null ? null : { id, nom: texte(l.nom), points, largeurM };
  },
});

export interface Lectures {
  readonly ferme: FermeLue | null;
  readonly roles: readonly string[];
  readonly batiments: readonly Batiment[];
  readonly zones: readonly Zone[];
  readonly planches: readonly Planche[];
  readonly emplacements: readonly EmplacementPlace[];
  readonly vannes: readonly Vanne[];
  readonly chemins: readonly Chemin[];
}

export const sansNull = <T,>(l: readonly (T | null)[]): T[] => l.filter((x): x is T => x !== null);

/** Relit tout d'un coup (après une écriture : l'affichage ne passe pas par un état intermédiaire). */
export async function lireTout(porte: PorteDonnees, fermeId: string, utilisateurId: string, jour: string): Promise<Lectures> {
  const [rf, rr, rb, rz, rp, re, rv, rc] = await Promise.all([
    lireRequete(porte, requeteFerme(fermeId)),
    lireRequete(porte, requeteRoles(fermeId, utilisateurId)),
    lireRequete(porte, requeteBatiments(fermeId)),
    lireRequete(porte, requeteZones(fermeId)),
    lireRequete(porte, requetePlanches(fermeId)),
    lireRequete(porte, requeteEmplacementsPlaces(fermeId)),
    lireRequete(porte, requeteVannes(fermeId, jour)),
    lireRequete(porte, requeteChemins(fermeId)),
  ]);
  return { ferme: rf[0] ?? null, roles: rr, batiments: sansNull(rb), zones: sansNull(rz), planches: sansNull(rp), emplacements: sansNull(re), vannes: sansNull(rv), chemins: sansNull(rc) };
}

async function lireRequete<T>(porte: PorteDonnees, r: RequeteSurveillee<T>): Promise<T[]> {
  const lignes = await porte.lire<Ligne>(r.sql, r.parametres);
  return r.convertir === undefined ? (lignes as unknown as T[]) : lignes.map(r.convertir);
}

