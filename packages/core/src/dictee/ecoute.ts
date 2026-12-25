/**
 * T143b — ce que la phrase dit du lieu et des doses, relu sur le téléphone : une zone rendue par le modèle n'est
 * retenue que si elle est dite ; deux doses vont chacune au nom qu'elles touchent. Pur ; au doute, rien.
 */
import { nombre } from './dates.ts';
import { lemme } from './explication.ts';
import { motsDe } from './noms.ts';
import { estSurface, plate, quantitesDites, type QuantiteDite } from './quantites.ts';

/** Mots sans pluriel, nombres en chiffres : « Tunnel deux » → tunnel, 2. */
const motsLus = (t: string): readonly string[] => motsDe(t).map((m) => (/^une?$/.test(m) ? m : String(nombre(m) ?? lemme(m))));
const colle = (t: string): string => motsLus(t).join('');
const LIAISONS = new Set(['a', 'au', 'aux', 'la', 'le', 'les', 'l', 'de', 'du', 'des', 'd', 'en', 'dans', 'sur', 'et']);

/** Dite en entier (« E 1 » vaut « E1 »), ou par des mots qui ne désignent qu'elle parmi `zones` (« la serre à légumes »). */
export function zoneEntendue(zone: string, phrase: string, zones: readonly string[]): boolean {
  const mots = motsLus(phrase);
  const cle = colle(zone);
  for (let i = 0; cle !== '' && i < mots.length; i++) {
    let suite = '';
    for (let j = i; j < mots.length && suite.length < cle.length; j++) {
      suite += mots[j] ?? '';
      if (suite === cle) return true;
    }
  }
  // Le premier mot du nom (« serre », « tunnel ») doit être dit : « les légumes » ne dit pas la serre à légumes.
  const siens = motsLus(zone).filter((m) => !LIAISONS.has(m));
  const [tete] = siens;
  if (tete === undefined || !/\p{L}{3}/u.test(tete)) return false;
  const ou = mots.indexOf(tete);
  // « tunnel 3 » n'est pas « Tunnel 2 », même si la ferme n'a que celui-là.
  if (ou < 0 || (/^\d+$/.test(mots[ou + 1] ?? '') && !siens.includes(mots[ou + 1] ?? ''))) return false;
  const dits = siens.filter((m) => mots.includes(m));
  return zones.filter((z) => dits.every((m) => motsLus(z).includes(m))).length === 1;
}

/** Les zones dites, la plus précise : « la serre E » dit « Serre à légumes E », pas « Serre ». */
export function zonesEntendues(phrase: string, zones: readonly string[]): readonly string[] {
  const dites = zones.filter((z) => zoneEntendue(z, phrase, zones)).map((nom) => ({ nom, mots: motsLus(nom) }));
  return dites.filter((z) => !dites.some((x) => x.mots.length > z.mots.length && z.mots.every((m) => x.mots.includes(m)))).map((z) => z.nom);
}

/** « toutes les tomates », « partout » : tous les endroits où pousse la culture. */
export const partoutDit = (phrase: string): boolean => motsDe(phrase).some((m) => ['partout', 'toutes', 'tous'].includes(m));

/** Des repères de deux sortes, regroupés quand la même sorte se suit. */
function enSuites<T>(reperes: readonly T[], sorteDe: (r: T) => string): readonly { readonly sorte: string; readonly reperes: readonly T[] }[] {
  const suites: { readonly sorte: string; readonly reperes: T[] }[] = [];
  for (const r of reperes) {
    const sorte = sorteDe(r);
    const derniere = suites.at(-1);
    if (derniere?.sorte === sorte) derniere.reperes.push(r);
    else suites.push({ sorte, reperes: [r] });
  }
  return suites;
}

/**
 * T143d — la valeur de chaque nom, quand une valeur peut valoir pour plusieurs noms de suite (« la 12 et la 13, 20
 * minutes », « la 12 20 minutes, la 14 30 minutes ») : son rang dans `valeurs`. Une seule valeur au milieu ne vaut que pour ceux d'avant ; au doute, null.
 */
export function apparier(noms: readonly number[], valeurs: readonly number[]): readonly (number | null)[] {
  const suites = enSuites([...noms.map((ou, i) => ({ ou, nom: i })), ...valeurs.map((ou, i) => ({ ou, valeur: i }))].sort((a, b) => a.ou - b.ou), (r) => ('nom' in r ? 'nom' : 'valeur'));
  const resultat: (number | null)[] = noms.map(() => null);
  if (suites.some((s) => s.sorte === 'valeur' && s.reperes.length > 1)) return resultat;
  for (let i = 0; i + 1 < suites.length; i += 2) {
    const paire = [suites[i], suites[i + 1]].flatMap((s) => s?.reperes ?? []);
    const valeur = paire.flatMap((r) => ('valeur' in r ? [r.valeur] : []))[0];
    if (valeur !== undefined) for (const r of paire) if ('nom' in r) resultat[r.nom] = valeur;
  }
  // « 20 minutes la 12, 30 minutes la 13 et la 14 » va ; « 20 minutes la 12, 30 » laisse un reste : rien n'est sûr.
  return suites.length > 2 && suites.length % 2 === 1 && suites[0]?.sorte === 'valeur' ? noms.map(() => null) : resultat;
}

/**
 * La dose dite pour chaque nom (produit, ou culture quand le produit est le même). Un nom et une dose qui se suivent
 * seuls vont ensemble ; deux noms ou deux doses de suite : on ne sait pas, null.
 */
export function associerDoses(phrase: string, noms: readonly string[], produits: readonly string[] = noms): readonly (QuantiteDite | null)[] {
  const dite = plate(phrase);
  const reperes: { readonly ou: number; readonly nom?: number; readonly dose?: QuantiteDite }[] = quantitesDites(phrase, produits)
    .filter((q) => !estSurface(q) && q.dans !== true)
    .map((dose) => ({ ou: dose.debut, dose }));
  for (const [nom, texte] of noms.entries()) {
    const motif = motsDe(texte).map((m) => (m.length > 3 ? `${m.replace(/e?[sx]?$/, '')}(?:e?[sx]?|iers?)` : m)).join('[^\\p{L}\\p{N}]*');
    const ou = motif === '' ? -1 : dite.search(new RegExp(`(?<![\\p{L}\\p{N}])${motif}(?![\\p{L}\\p{N}])`, 'u'));
    if (ou < 0) return noms.map(() => null);
    reperes.push({ ou, nom });
  }
  reperes.sort((a, b) => a.ou - b.ou);
  const suites = enSuites(reperes, (r) => (r.nom === undefined ? 'dose' : 'nom'));
  const resultat: (QuantiteDite | null)[] = noms.map(() => null);
  for (let i = 0; i + 1 < suites.length; i += 2) {
    const [a, b] = [suites[i], suites[i + 1]];
    if (a?.reperes.length !== 1 || b?.reperes.length !== 1) continue;
    const nom = (a.reperes[0] ?? b.reperes[0])?.nom ?? b.reperes[0]?.nom;
    const dose = a.reperes[0]?.dose ?? b.reperes[0]?.dose;
    if (nom !== undefined && dose !== undefined) resultat[nom] = dose;
  }
  // « 2 kilos de success 4 et bouillie » : une dose en tête et un nom de trop, elle vaut peut-être pour les deux.
  const doses = reperes.filter((r) => r.dose !== undefined).length;
  return suites.some((s) => s.reperes.length > 1) || (suites[0]?.sorte === 'dose' && doses !== noms.length) ? noms.map(() => null) : resultat;
}

/** Une mention d'un produit, ou d'un lieu (culture, zone, planches), à sa place dans la phrase. */
export interface Mention {
  readonly debut: number;
  readonly sorte: 'produit' | 'lieu';
  readonly cle: string;
}

/**
 * « planche 1 au Success 4 et planche 2 à la bouillie » : les lieux de chaque produit, quand la phrase alterne. Une
 * suite de lieux touche le produit d'à côté ; rien (absent du résultat) quand tous les produits valent pour tous les lieux.
 */
export function lieuxParProduit(mentions: readonly Mention[]): ReadonlyMap<string, readonly string[]> {
  const suites = enSuites([...mentions].sort((a, b) => a.debut - b.debut), (m) => m.sorte).map((s) => ({ sorte: s.sorte, cles: s.reperes.map((m) => m.cle) }));
  const produits = suites.filter((s) => s.sorte === 'produit');
  const lieux = suites.filter((s) => s.sorte === 'lieu');
  if (produits.length < 2 || lieux.length < 2) return new Map();
  const resultat = new Map<string, readonly string[]>();
  suites.forEach((s, i) => {
    if (s.sorte !== 'produit') return;
    // Autant de lieux que de produits : par paires, dans l'ordre dit ; sinon ceux d'à côté.
    const voisins = produits.length === lieux.length ? [suites[suites[0]?.sorte === 'produit' ? i + 1 : i - 1]] : [suites[i - 1], suites[i + 1]];
    for (const p of s.cles) resultat.set(p, [...(resultat.get(p) ?? []), ...voisins.flatMap((v) => v?.cles ?? [])]);
  });
  return resultat;
}
