/**
 * T105 — comparer un nom dicté à ceux de la ferme : sans accents ni casse, « œ » = « oe », ponctuation
 * ignorée, pluriel toléré (« tomates »). Un nom qui en désigne plusieurs n'est pas tranché.
 */

/** Mots en minuscules, sans accents ni ponctuation. */
export function motsDe(texte: string): string[] {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((m) => m !== '');
}

const ARTICLES = new Set(['le', 'la', 'les', 'l', 'un', 'une']);
const singulier = (m: string): string => (m.length > 3 ? m.replace(/[sx]$/, '') : m);

/** Formes d'un nom, de la plus fidèle à la plus tolérante. */
function formes(nom: string, sansArticle: boolean): readonly string[] {
  const tous = motsDe(nom);
  const mots = sansArticle && tous.length > 1 && ARTICLES.has(tous[0] ?? '') ? tous.slice(1) : tous;
  return [mots.join(' '), mots.map(singulier).join(' '), mots.map(singulier).join('')];
}

/** Deux noms de même clé sont la même culture : « asperge », « Asperges », « ASPERGE ». */
export const cleNom = (nom: string): string => motsDe(nom).map(singulier).join('');

/** Lignes désignées par `dit` : celles de la première forme qui en trouve. */
export function designes<T extends { readonly nom: string }>(dit: string, lignes: readonly T[], sansArticle = false): readonly T[] {
  const voulues = formes(dit, sansArticle);
  if ((voulues[0] ?? '') === '') return [];
  const connues = lignes.map((l) => formes(l.nom, sansArticle));
  for (const [i, forme] of voulues.entries()) {
    const trouvees = lignes.filter((_, k) => connues[k]?.[i] === forme);
    if (trouvees.length > 0) return trouvees;
  }
  return [];
}
