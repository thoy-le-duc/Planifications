/**
 * Règles de la saisie d'un traitement (T52, T76, T78, T79), communes au formulaire (./SaisieTraitement.tsx) et à
 * la dictée (../../dicter/traitement.ts, T143b) : lecture des champs, usages e-phy d'une culture, délai avant
 * récolte proposé. Une seule écriture de ces règles : ce qui se dicte et ce qui se tape donnent le même registre.
 */
import { DAR_MAX_JOURS } from '@planif/core';
import { cleNom, uniteDite } from '@planif/core/dictee';
import { propositionsPourCultures, type CatalogueEphy, type UsageEphy } from '@planif/core/ephy';
import type { CultureEnPlace, ProduitUtilisable } from './donnees.ts';

/** Le catalogue e-phy : en chargement, lu, ou en échec (on peut réessayer). */
export type EtatCatalogue = { readonly sorte: 'chargement' } | { readonly sorte: 'lu'; readonly catalogue: CatalogueEphy } | { readonly sorte: 'echec' };

/** Ce que l'e-phy dit du produit pour une culture traitée. */
export interface UsagesCulture {
  readonly homologue: boolean;
  readonly candidats: readonly UsageEphy[];
  readonly dar: number | null;
}

/**
 * Ce que l'e-phy dit du produit pour chaque culture (T76 par culture, T78), par id de culture ; null :
 * produit hors e-phy (ou catalogue absent).
 */
export function usagesCultures(catalogue: CatalogueEphy | null, produit: ProduitUtilisable | null, cultures: readonly Pick<CultureEnPlace, 'cibleId' | 'espece'>[]): ReadonlyMap<string, UsagesCulture> | null {
  if (catalogue === null || produit === null || produit.numeroAmm === '') return null;
  const p = catalogue.produits.find((x) => x.amm.trim() === produit.numeroAmm);
  return p === undefined ? null : new Map(propositionsPourCultures(p, cultures.map((c) => ({ id: c.cibleId, espece: c.espece }))).map((x) => [x.id, x]));
}

/** Produit avec N° AMM, catalogue absent : l'usage de chaque culture est inconnu, rien n'est proposé. */
export const ephyInconnu = (produit: ProduitUtilisable | null, etat: EtatCatalogue): boolean => produit !== null && produit.numeroAmm !== '' && etat.sorte !== 'lu';

/**
 * DAR proposé pour une culture ; '' : à saisir. Jamais celui de la fiche pour un produit d'e-phy, ni celui
 * d'une autre culture (T76, Q47).
 */
export function darPropose(produit: ProduitUtilisable | null, inconnu: boolean, usages: UsagesCulture | null): string {
  if (produit === null || inconnu) return '';
  return usages === null ? String(produit.delaiAvantRecolteJours) : usages.dar === null ? '' : String(usages.dar);
}

/** Usages de DAR différents : à choisir. */
export const usageAChoisir = (usages: UsagesCulture | null): boolean => usages !== null && usages.dar === null && usages.candidats.length > 1;

/** Unité « par » quelque chose (« L/ha », « g/L », « kilos hectare », « % ») ; sinon une quantité totale. */
export const unitePorteeParSurface = (unite: string): boolean => /[/%]|\bpar\b/i.test(uniteDite(unite) ?? unite);

/** Les planches dont la surface ne se calcule pas (largeur ou longueur inconnue) : la surface proposée est incomplète. */
export const sansSurface = (emplacements: CultureEnPlace['emplacements']): readonly string[] => emplacements.filter((e) => e.largeurM === null || e.largeurM <= 0 || e.longueurM <= 0).map((e) => e.code);

/** Le produit dans une liste ; deux fiches du même nom se distinguent par leur N° AMM. */
export function libelleProduit(p: ProduitUtilisable, produits: readonly ProduitUtilisable[]): string {
  const homonyme = produits.some((x) => x.id !== p.id && cleNom(x.nomCommercial) === cleNom(p.nomCommercial));
  return `${p.nomCommercial}${p.bio ? ' · bio' : ''}${homonyme ? (p.numeroAmm === '' ? ' · sans AMM' : ` · AMM ${p.numeroAmm}`) : ''}`;
}

/** « 12 » → 12 ; vide, décimal, négatif ou au-delà d'un an → null. */
export function lireJours(texte: string): number | null {
  const t = texte.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= DAR_MAX_JOURS ? n : null;
}

/** « 2,5 » ou « 2.5 » → 2.5 ; texte vide ou illisible → null. */
export function lireNombre(texte: string): number | null {
  const t = texte.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const enFrancais = (n: number): string => String(n).replace('.', ',');
