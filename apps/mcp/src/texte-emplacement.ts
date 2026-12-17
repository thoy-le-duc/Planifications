/**
 * Lecture d'un emplacement dicté ou tapé (T104, outil `trouver_emplacement`) : « E1 »,
 * « planche 3 du tunnel 2 », « rang 4 dans la serre E ». Fonctions pures, sans base.
 *
 * Règle de Q27 : un code n'est unique que dans sa zone. Ce module ne choisit donc jamais : il
 * dit quels codes et quelle zone chercher, et le serveur rend tous les candidats.
 */

/** Minuscules, sans accents, espaces resserrés, apostrophe droite. */
export function normaliser(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Forme comparable d'un code d'emplacement : normalisé, sans aucun espace. */
export function formeCode(code: string): string {
  return normaliser(code).replace(/ /g, '');
}

/** Nom de zone comparable : normalisé, sans article de tête (« la serre E » = « Serre E »). */
export function formeZone(nom: string): string {
  return normaliser(nom).replace(/^(?:le |la |les |l')/, '');
}

/**
 * Codes qu'un bout de texte peut désigner. « planche 3 », « rang 3 », « p3 », « 3 » : `P3`,
 * `3`, et leurs formes à zéros (`P03`, `003`…). Sinon, le texte lui-même, sans espace.
 */
export function codesPossibles(partie: string): string[] {
  const p = normaliser(partie);
  const numero = /^(?:planche|rang|pl\.?|p|n°|no)? ?0*(\d{1,6})$/.exec(p);
  if (numero?.[1] === undefined) return [formeCode(p)];
  const n = numero[1];
  const nombres = [n, n.padStart(2, '0'), n.padStart(3, '0')];
  return [...new Set([...nombres.map((x) => `p${x}`), ...nombres])];
}

const SEPARATEUR = / (?:du|de la|de l'|des|de|dans le|dans la|dans l'|dans|en|sous le|sous la|sous)(?: |(?<='))(.+)$/;

export interface TexteEmplacement {
  /** Le texte entier, lu comme un code (« E1 », « T2-P03 »). */
  readonly codeEntier: string;
  /** « <emplacement> du <zone> », s'il y a un séparateur : codes possibles et zone voulue. */
  readonly avecZone: { readonly codes: readonly string[]; readonly zone: string } | null;
  /** Le texte entier, lu comme « planche N » ou comme un code, sans zone. */
  readonly sansZone: readonly string[];
}

export function lireTexteEmplacement(texte: string): TexteEmplacement {
  const t = normaliser(texte);
  const m = SEPARATEUR.exec(t);
  const avant = m === null ? '' : t.slice(0, m.index);
  const zone = m?.[1] === undefined ? '' : formeZone(m[1]);
  return {
    codeEntier: formeCode(t),
    avecZone: avant !== '' && zone !== '' ? { codes: codesPossibles(avant), zone } : null,
    sansZone: codesPossibles(t),
  };
}
