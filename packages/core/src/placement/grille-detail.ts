/**
 * T127 : la forme réelle d'une grande serre. Une grille détaillée (`batiment.grille_detail`) dit la longueur de chaque tronçon, la
 * largeur de chaque allée, et les cases absentes ou raccourcies. Contrat : ./test/contrat-serre-un-batiment.ts. Tout se calcule en
 * millimètres entiers. Une grille simple n'a pas de détail : sa forme est le rectangle du bâtiment.
 *
 * Ici, la valeur rangée ; ses cases sont dans ./cases.ts (`formeDetaillee`), l'emprise et la règle « dans la serre » dans
 * ./grille-emprise.ts, les règles de saisie dans ./grille-regles.ts : chaque écran ne charge que ce dont il se sert.
 * Repère du bâtiment (celui des cases, ./cases.ts) : origine au centre, chapelle 1 côté x négatif, tronçon 1 côté y négatif.
 */
/** Des chapelles d'un tronçon absentes (longueur et début nuls) ou raccourcies ; comptées de 1, bornes comprises. */
export interface ExceptionDeCase {
  readonly troncon: number;
  readonly chapelle_debut: number;
  readonly chapelle_fin: number;
  /** Depuis le début (côté y négatif) du tronçon, en mètres. */
  readonly debut_m: number;
  readonly longueur_m: number;
}

/** La forme rangée en base (mètres, au millimètre) : une longueur par tronçon, une largeur par allée, les exceptions. */
export interface GrilleDetail {
  readonly troncons_m: readonly number[];
  readonly allees_m: readonly number[];
  readonly exceptions: readonly ExceptionDeCase[];
}

/** Le détail lu d'une colonne (texte JSON du téléphone, ou objet) ; null s'il est absent ou n'en a pas la forme. */
export function lireGrilleDetail(v: unknown): GrilleDetail | null {
  try {
    const d = (typeof v === 'string' ? JSON.parse(v) : v) as GrilleDetail | null | undefined;
    return d != null && [d.troncons_m, d.allees_m, d.exceptions].every(Array.isArray) && d.exceptions.every(Boolean) ? d : null;
  } catch {
    return null;
  }
}
