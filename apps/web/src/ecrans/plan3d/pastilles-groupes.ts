/**
 * Vue 3D (T114) — regroupement des pastilles de travaux qui se toucheraient sur l'écran : une seule
 * pastille « N travaux » à la place, posée au milieu des autres. Calcul pur (rectangles en pixels),
 * lancé par `placerPastilles` quand la caméra bouge ; aucune lecture de la page ici.
 */

/** Une pastille posée : centre (x, y), taille, nombre de travaux ; `fixe` : jamais regroupée (travail choisi, travaux des autres). */
export interface ElementPastille {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly largeur: number;
  readonly hauteur: number;
  readonly nombre: number;
  readonly fixe?: boolean;
}

/** Un groupe d'au moins deux pastilles : `chef` porte le texte « N travaux », les autres membres sont cachés. */
export interface GroupePastilles {
  readonly chef: string;
  readonly membres: readonly string[];
  readonly nombre: number;
  readonly x: number;
  readonly y: number;
}

/** Marge (px) à partir de laquelle deux pastilles « se touchent ». */
const MARGE_PX = 4;

/** « 3 travaux ». */
export function libelleGroupe(nombre: number): string {
  return `${String(nombre)} travaux`;
}

const touche = (a: ElementPastille, b: ElementPastille): boolean =>
  Math.abs(a.x - b.x) < (a.largeur + b.largeur) / 2 + MARGE_PX && Math.abs(a.y - b.y) < (a.hauteur + b.hauteur) / 2 + MARGE_PX;

/** Largeur (px) d'une pastille de groupe « N travaux » : un groupe peut en toucher une autre, qui le rejoint. */
export const LARGEUR_GROUPE_PX = 116;

/** Les groupes de pastilles qui se touchent (transitivement, groupes compris), dans l'ordre d'apparition ; les pastilles seules n'y sont pas. */
export function regrouper(elements: readonly ElementPastille[]): GroupePastilles[] {
  let courants: (ElementPastille & { readonly membres: readonly string[] })[] = elements.filter((e) => e.fixe !== true).map((e) => ({ ...e, membres: [e.id] }));
  for (let tour = 0; tour < 4; tour += 1) {
    const parent = courants.map((_, i) => i);
    const racine = (i: number): number => {
      let r = i;
      while ((parent[r] ?? r) !== r) r = parent[r] ?? r;
      return r;
    };
    for (let i = 0; i < courants.length; i += 1) {
      for (let j = i + 1; j < courants.length; j += 1) {
        const a = courants[i];
        const b = courants[j];
        if (a !== undefined && b !== undefined && touche(a, b)) parent[racine(j)] = racine(i);
      }
    }
    const parRacine = new Map<number, (typeof courants)[number][]>();
    courants.forEach((e, i) => {
      const r = racine(i);
      parRacine.set(r, [...(parRacine.get(r) ?? []), e]);
    });
    if (parRacine.size === courants.length) break;
    courants = [...parRacine.values()].flatMap((m) => {
      const chef = m[0];
      if (chef === undefined) return [];
      if (m.length === 1) return [chef];
      return [
        {
          id: chef.id,
          x: m.reduce((s, e) => s + e.x, 0) / m.length,
          y: m.reduce((s, e) => s + e.y, 0) / m.length,
          largeur: LARGEUR_GROUPE_PX,
          hauteur: Math.max(...m.map((e) => e.hauteur)),
          nombre: m.reduce((s, e) => s + e.nombre, 0),
          membres: m.flatMap((e) => e.membres),
        },
      ];
    });
  }
  return courants.filter((e) => e.membres.length > 1).map((e) => ({ chef: e.membres[0] ?? e.id, membres: e.membres, nombre: e.nombre, x: e.x, y: e.y }));
}
