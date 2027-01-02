/** Lecture d'un nombre tapé (T196, T195, T198) : une seule règle pour la dose, la surface, la bouillie, la cuve, les lignes dictées et le stock de produits. */

/** `ambigu` : les deux lectures possibles de « 1.000 » ; rien n'est alors calculé ni écrit. */
export interface NombreLu {
  readonly valeur: number | null;
  readonly ambigu: readonly [string, string] | null;
}

/** « 2,5 » ou « 2.5 » → 2.5 ; texte vide ou illisible → null. */
function lireNombre(texte: string): number | null {
  const t = texte.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** « 1 000 » (espaces, insécables compris) vaut mille ; « 1.000 » n'est pas lu « 1 ». */
export function lireNombreSansDoute(texte: string): NombreLu {
  const t = texte.trim().replace(/(?<=\d)\s+(?=\d{3}(?!\d))/g, '');
  const m = /^([1-9]\d{0,2})\.(\d{3})$/.exec(t);
  if (m !== null) return { valeur: null, ambigu: [`${m[1] ?? ''}${m[2] ?? ''}`, String(Number(t)).replace('.', ',')] };
  return { valeur: lireNombre(t), ambigu: null };
}

export const phraseAmbigue = (texte: string, [a, b]: readonly [string, string]): string => `« ${texte.trim()} » est ambigu. Écrivez ${a} ou ${b}.`;
