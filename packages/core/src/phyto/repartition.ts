/** T143b — une quantité totale dite pour plusieurs cultures, répartie selon leur surface traitée. Pur. */

/**
 * Les parts de `total`, dans l'ordre des surfaces, proportionnelles, dont la somme fait exactement `total`.
 * Arrondies à trois chiffres utiles du total (2 kg : au gramme). null : total ou surface illisible, ou une part nulle.
 */
export function repartirQuantite(total: number, surfaces: readonly number[]): readonly number[] | null {
  const somme = surfaces.reduce((s, x) => s + x, 0);
  if (!(total > 0) || !Number.isFinite(total) || surfaces.length === 0 || !Number.isFinite(somme) || surfaces.some((s) => !(s > 0))) return null;
  const decimalesDites = /\.(\d+)$/.exec(String(total))?.[1]?.length ?? 0;
  const decimales = Math.min(9, Math.max(decimalesDites, 3 - Math.floor(Math.log10(total)), 0));
  const pas = 10 ** decimales;
  const entier = Math.round(total * pas);
  const exactes = surfaces.map((s) => (entier * s) / somme);
  const parts = exactes.map(Math.floor);
  // Ce que l'arrondi a laissé va aux plus grands restes, la première culture d'abord.
  const ordre = exactes.map((x, i) => ({ i, reste: x - Math.floor(x) })).sort((a, b) => b.reste - a.reste || a.i - b.i);
  const manque = entier - parts.reduce((s, x) => s + x, 0);
  for (const { i } of ordre.slice(0, manque)) parts[i] = (parts[i] ?? 0) + 1;
  return parts.some((p) => p <= 0) ? null : parts.map((p) => Number((p / pas).toFixed(decimales)));
}
