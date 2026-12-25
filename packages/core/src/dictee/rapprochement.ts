/**
 * T143b — rapprocher ce qui est dit des noms de la ferme (un produit phyto), et signaler ce qui est dit sans
 * être repris. Fait sur le téléphone : ces noms ne partent pas chez DeepSeek. Pur ; rien n'est inventé, un
 * mot mal entendu se demande.
 */
import { motsDe } from './noms.ts';
import { memeQuantite, quantitesDites } from './quantites.ts';

export type Rapprochement =
  | { readonly sorte: 'unique'; readonly id: string }
  /** Plusieurs, ou approchant : à choisir, le plus ressemblant d'abord. */
  | { readonly sorte: 'choix'; readonly ids: readonly string[] }
  | { readonly sorte: 'aucun' };

/** Mots qui ne désignent aucun produit : en tête de ce qui est dit, et entre les mots pour ceux de plusieurs lettres. */
const MOTS_VIDES = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'de', 'du', 'des', 'd', 'a', 'au', 'aux', 'avec', 'et', 'en', 'produit', 'traitement']);
const singulier = (m: string): string => (m.length > 3 ? m.replace(/[sx]$/, '') : m);
/** Les lettres et les chiffres isolés comptent (« Topas A », « Success 4 »), sauf l'article du début (« à la bouillie »). */
function motsUtiles(t: string): readonly string[] {
  const mots = motsDe(t).map(singulier);
  const debut = mots.findIndex((m) => !MOTS_VIDES.has(m));
  return debut < 0 ? [] : mots.slice(debut).filter((m) => m.length === 1 || !MOTS_VIDES.has(m));
}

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
  return court >= 5 && !/\d/.test(a + b) && distance(a, b) <= (court >= 8 ? 2 : 1);
};

/**
 * Le candidat dit. Retenu seul si son nom est dit en entier (casse, accents et pluriel ignorés), ou si au moins deux
 * de ses mots sont dits à la lettre, qu'aucun autre candidat ne les a, et que ce qui manque n'est ni un chiffre ni
 * une lettre isolée (« bouillie bordelaise » pour « Bouillie bordelaise RSR »). Tout le reste se choisit : un seul
 * mot (« Decis » pour « Decis Protech »), une lettre qui change (« Topas A », « Topas B »), un mot mal entendu.
 */
export function rapprocherNom(dit: string, candidats: readonly { readonly id: string; readonly nom: string }[]): Rapprochement {
  const voulus = motsUtiles(dit);
  // Un nombre seul (« 4 ») ne nomme rien.
  if (!voulus.some((m) => /\p{L}/u.test(m))) return { sorte: 'aucun' };
  const connus = candidats.map((c) => ({ id: c.id, mots: motsDe(c.nom).map(singulier).filter((m) => m.length === 1 || !MOTS_VIDES.has(m)) }));
  const entiers = connus.filter((c) => c.mots.join('') === voulus.join(''));
  const [entier] = entiers;
  if (entier !== undefined) return entiers.length === 1 ? { sorte: 'unique', id: entier.id } : { sorte: 'choix', ids: entiers.map((c) => c.id) };
  const complets = connus.filter((c) => voulus.every((m) => c.mots.includes(m)));
  const [complet] = complets;
  const manquants = complet?.mots.filter((m) => !voulus.includes(m)) ?? [];
  if (complet !== undefined && complets.length === 1 && voulus.filter((m) => /\p{L}{3}/u.test(m)).length >= 2 && manquants.every((m) => m.length > 1 && !/\d/.test(m))) return { sorte: 'unique', id: complet.id };
  const ressemblants = connus
    .map((c) => ({ id: c.id, note: voulus.filter((m) => /\p{L}{2}/u.test(m) && c.mots.some((x) => proches(m, x))).length }))
    .filter((c) => c.note > 0)
    .sort((a, b) => b.note - a.note);
  return ressemblants.length === 0 ? { sorte: 'aucun' } : { sorte: 'choix', ids: ressemblants.map((c) => c.id) };
}

/** Un mélange (« Success 4 et bouillie bordelaise ») : un texte par produit. Un seul produit : tel quel. */
export function partiesProduit(dit: string, produits: readonly { readonly id: string; readonly nom: string }[]): readonly string[] {
  if (rapprocherNom(dit, produits).sorte === 'unique') return [dit];
  const parties = dit.split(/\s+(?:et|plus|avec|puis)\s+|\s*[+&;]\s*|,\s+/i).map((p) => p.trim()).filter((p) => motsUtiles(p).length > 0);
  return parties.length < 2 ? [dit] : parties;
}

/**
 * Un seul de ces mots ne nomme pas un produit : « dans la bouillie », « pucerons noirs » pour « Savon noir ».
 * Avec un autre mot du nom, si.
 */
/** Exporté pour le téléphone : un mot générique seul ne désigne aucune fiche. */
export const estGenerique = (mot: string): boolean => GENERIQUES.has(singulier(mot));
const GENERIQUES = new Set(['bouillie', 'savon', 'huile', 'purin', 'extrait', 'decoction', 'poudre', 'solution', 'melange', 'noir', 'noire', 'vert', 'verte', 'jaune', 'rouge', 'blanc', 'blanche', 'brun', 'brune', 'gri', 'bleu', 'bleue', 'plante', 'mouillable'].map(singulier));

/**
 * Les produits de la ferme dits dans la phrase et retenus par aucune ligne. Un produit retenu ne couvre que les mots
 * où il est dit : dans « Success 4 et bouillie bordelaise », retenir le premier laisse le second.
 */
export function produitsNonRepris(phrase: string, produits: readonly { readonly id: string; readonly nom: string }[], retenus: readonly string[], cibles: readonly string[] = []): readonly string[] {
  const mots = motsDe(phrase).map(singulier);
  // Les mots de la cible (« pucerons noirs ») ne désignent pas un produit.
  const couverts = mots.map(() => false);
  for (const c of cibles) {
    const siens = motsDe(c).map(singulier);
    for (let i = 0; siens.length > 0 && i + siens.length <= mots.length; i++) if (siens.every((m, k) => proches(m, mots[i + k] ?? ''))) couverts.fill(true, i, i + siens.length);
  }
  /** La plus longue suite de mots de la phrase qui sont dans ce nom, hors de ce qui est déjà couvert. */
  const suiteDe = (nom: string): readonly number[] => {
    const siens = motsDe(nom).map(singulier);
    let meilleure: readonly number[] = [];
    let courante: number[] = [];
    for (let i = 0; i <= mots.length; i++) {
      const m = mots[i];
      if (m !== undefined && couverts[i] === false && siens.some((x) => proches(m, x))) courante.push(i);
      else if (m === undefined || couverts[i] !== false || !MOTS_VIDES.has(m) || m === 'et') {
        if (courante.length > meilleure.length) meilleure = courante;
        courante = [];
      }
    }
    // Il faut un vrai mot du nom : ni « 4 », ni « de ».
    const vrais = meilleure.filter((i) => /\p{L}{4}/u.test(mots[i] ?? ''));
    return vrais.length === 0 || (vrais.length === 1 && siens.length > 1 && siens.some((x) => GENERIQUES.has(x) && proches(x, mots[vrais[0] ?? 0] ?? ''))) ? [] : meilleure;
  };
  for (const p of produits.filter((x) => retenus.includes(x.id)).sort((a, b) => suiteDe(b.nom).length - suiteDe(a.nom).length)) for (const i of suiteDe(p.nom)) couverts[i] = true;
  const dits = produits.filter((p) => !retenus.includes(p.id)).map((p) => ({ id: p.id, ou: suiteDe(p.nom) })).filter((p) => p.ou.length > 0);
  // Aux mêmes mots, le nom le mieux dit l'emporte ; à égalité, tous.
  return dits.filter((p) => !dits.some((q) => q !== p && q.ou.length > p.ou.length && q.ou.some((i) => p.ou.includes(i)))).sort((a, b) => (a.ou[0] ?? 0) - (b.ou[0] ?? 0)).map((p) => p.id);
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

/** Un délai avant récolte dit : jamais repris, il vient de la fiche ou d'e-phy. */
const DELAI = /(?<![\p{L}])(?:d[ée]lai|dar)(?![\p{L}])|avant (?:la |de )?r[ée]colt/iu;

/** Quantités dites (« 300 litres ») qu'aucune ligne ne porte, unité comprise, et un délai avant récolte dit. */
export function quantitesNonReprises(phrase: string, reprises: readonly { readonly valeur: number; readonly unite: string | null }[], noms: readonly string[] = []): string[] {
  const dites = quantitesDites(phrase, noms).filter((q) => !reprises.some((r) => (r.unite === null ? r.valeur === q.valeur : memeQuantite({ valeur: r.valeur, unite: r.unite }, q))));
  return [...new Set(dites.map((q) => q.texte)), ...(DELAI.test(phrase) ? ['délai avant récolte'] : [])];
}

/**
 * Ce que la phrase dit vraiment d'un texte rendu par le modèle : ses mots, tels qu'entendus. `entier` : tous s'y
 * trouvent à la lettre (pluriel toléré). '' : rien. Un mot approchant est rendu comme il est dit.
 */
export function entendu(dit: string, phrase: string): { readonly texte: string; readonly entier: boolean } {
  const connus = motsDe(phrase);
  let entier = true;
  const mots = motsDe(dit).flatMap((m): string[] => {
    if (connus.some((x) => singulier(x) === singulier(m))) return [m];
    entier = false;
    const proche = connus.find((x) => proches(singulier(x), singulier(m)));
    return proche === undefined ? [] : [proche];
  });
  while (mots.length > 0 && MOTS_VIDES.has(mots.at(-1) ?? '') && mots.at(-1)?.length !== 1) mots.pop();
  return { texte: mots.some((m) => !MOTS_VIDES.has(m)) ? mots.join(' ') : '', entier };
}
