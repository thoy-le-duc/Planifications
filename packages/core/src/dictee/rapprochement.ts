/**
 * T143b — rapprocher ce qui est dit des noms de la ferme (un produit phyto), et signaler ce qui est dit sans
 * être repris. Fait sur le téléphone : ces noms ne partent pas chez DeepSeek. Pur ; rien n'est inventé, un
 * mot mal entendu se demande.
 */
import { designes, motsDe } from './noms.ts';

export type Rapprochement =
  | { readonly sorte: 'unique'; readonly id: string }
  /** Plusieurs, ou approchant : à choisir, le plus ressemblant d'abord. */
  | { readonly sorte: 'choix'; readonly ids: readonly string[] }
  | { readonly sorte: 'aucun' };

/** Mots qui ne désignent aucun produit. */
const MOTS_VIDES = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'de', 'du', 'des', 'd', 'a', 'au', 'aux', 'avec', 'et', 'en', 'produit', 'traitement']);
const singulier = (m: string): string => (m.length > 3 ? m.replace(/[sx]$/, '') : m);
const motsUtiles = (t: string): readonly string[] => motsDe(t).map(singulier).filter((m) => !MOTS_VIDES.has(m));

/** Nombre de lettres à changer pour passer d'un mot à l'autre. */
function distance(a: string, b: string): number {
  let ligne = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const suivante = [i];
    for (let j = 1; j <= b.length; j++) {
      suivante.push(Math.min((ligne[j] ?? 0) + 1, (suivante[j - 1] ?? 0) + 1, (ligne[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    ligne = suivante;
  }
  return ligne[b.length] ?? 0;
}

/** Deux mots qui se confondent à l'oreille ou à la frappe : une lettre, deux pour un mot long ; jamais un nombre. */
const proches = (a: string, b: string): boolean => {
  if (a === b) return true;
  const court = Math.min(a.length, b.length);
  return court >= 4 && !/\d/.test(a + b) && distance(a, b) <= (court >= 8 ? 2 : 1);
};

/**
 * Le candidat dit. Retenu seul si son nom est dit en entier (casse, accents et pluriel ignorés), ou si tous
 * les mots dits, à la lettre, n'en désignent qu'un. Sinon ceux qui ressemblent, à choisir.
 */
export function rapprocherNom(dit: string, candidats: readonly { readonly id: string; readonly nom: string }[]): Rapprochement {
  const voulus = motsUtiles(dit);
  if (voulus.length === 0) return { sorte: 'aucun' };
  const exacts = designes(dit, candidats, true);
  const [seul] = exacts;
  if (seul !== undefined) return exacts.length === 1 ? { sorte: 'unique', id: seul.id } : { sorte: 'choix', ids: exacts.map((c) => c.id) };
  const connus = candidats.map((c) => ({ id: c.id, mots: motsUtiles(c.nom) }));
  // Un nombre seul (« 4 ») ne nomme rien.
  const complets = voulus.some((m) => /\p{L}{3}/u.test(m)) ? connus.filter((c) => voulus.every((m) => c.mots.includes(m))) : [];
  const [complet] = complets;
  if (complet !== undefined) return complets.length === 1 ? { sorte: 'unique', id: complet.id } : { sorte: 'choix', ids: complets.map((c) => c.id) };
  const ressemblants = connus
    .map((c) => ({ id: c.id, note: voulus.filter((m) => /\p{L}/u.test(m) && c.mots.some((x) => proches(m, x))).length }))
    .filter((c) => c.note > 0)
    .sort((a, b) => b.note - a.note);
  return ressemblants.length === 0 ? { sorte: 'aucun' } : { sorte: 'choix', ids: ressemblants.map((c) => c.id) };
}

/** Une suite de mots de plus de lettres d'abord : « Serre à légumes E » avant « Serre ». */
const cle = (nom: string): string => motsDe(nom).map(singulier).join('');

/**
 * Les noms de la ferme (cultures, zones) dits dans la phrase et absents de `repris`. Un nom repris couvre ses
 * mots : « Serre » n'est pas dit à part dans « Serre à légumes E ». Pluriel et « E 1 » pour « E1 » tolérés.
 */
export function nomsNonRepris(phrase: string, repris: readonly string[], noms: readonly string[]): string[] {
  const mots = motsDe(phrase).map(singulier);
  const couverts = mots.map(() => false);
  const connus = new Set(repris.map(cle));
  const cherches = [...repris.map((nom) => ({ nom, cle: cle(nom), repris: true })), ...noms.filter((n) => !connus.has(cle(n))).map((nom) => ({ nom, cle: cle(nom), repris: false }))]
    .filter((n) => n.cle.length >= 2)
    .sort((a, b) => b.cle.length - a.cle.length || Number(b.repris) - Number(a.repris));
  const trouves = new Map<string, { readonly nom: string; readonly ou: number }>();
  for (const n of cherches) {
    for (let i = 0; i < mots.length; i++) {
      let suite = '';
      for (let j = i; j < mots.length && couverts[j] === false && suite.length < n.cle.length; j++) {
        suite += mots[j] ?? '';
        if (suite !== n.cle) continue;
        couverts.fill(true, i, j + 1);
        if (!n.repris && !trouves.has(n.cle)) trouves.set(n.cle, { nom: n.nom, ou: i });
      }
    }
  }
  return [...trouves.values()].sort((a, b) => a.ou - b.ou).map((t) => t.nom);
}

const QUANTITE = /(\d+(?:[.,]\d+)?)\s*(kilogrammes?|kilos?|kg|grammes?|g|litres?|l|millilitres?|ml|hectolitres?|hl|hectares?|ha|ares?|m2|m²|mètres? carrés?|metres? carres?|%)(?![\p{L}\p{N}])/giu;
/** Un délai avant récolte dit : jamais repris, il vient de la fiche ou d'e-phy. */
const DELAI = /(?<![\p{L}])(?:d[ée]lai|dar)(?![\p{L}])|avant (?:la |de )?r[ée]colt/iu;

/** Quantités dites (« 300 litres ») dont le nombre n'est dans aucune ligne, et un délai avant récolte dit. */
export function quantitesNonReprises(phrase: string, nombres: readonly number[]): string[] {
  const dites = [...phrase.matchAll(QUANTITE)].filter((m) => !nombres.includes(Number((m[1] ?? '').replace(',', '.')))).map((m) => m[0]);
  return [...new Set(dites), ...(DELAI.test(phrase) ? ['délai avant récolte'] : [])];
}

const MESURES: Readonly<Record<string, string>> = { kg: 'kg', kilo: 'kg', kilogramme: 'kg', g: 'g', gramme: 'g', l: 'L', litre: 'L', ml: 'mL', millilitre: 'mL', cl: 'cL', centilitre: 'cL' };
const PAR: Readonly<Record<string, string>> = { ha: 'ha', hectare: 'ha', hl: 'hL', hecto: 'hL', hectolitre: 'hL' };

/** « kilos hectare », « KG/HA » → « kg/ha » ; ce qui ne se lit pas entièrement est rendu tel que dit. */
export function uniteDite(dit: string): string {
  const mots = motsDe(dit).map(singulier).filter((m) => !['par', 'a', 'l', 'de'].includes(m) || motsDe(dit).length === 1);
  // « l/ha » : le « l » est l'unité, pas l'article.
  const lus = /^l(?![\p{L}])/iu.test(dit.trim()) && mots[0] !== 'l' ? ['l', ...mots] : mots;
  const mesure = MESURES[lus[0] ?? ''];
  const par = lus[1] === undefined ? null : PAR[lus[1]];
  if (mesure === undefined || par === undefined || lus.length > 2) return dit.trim();
  return par === null ? mesure : `${mesure}/${par}`;
}
