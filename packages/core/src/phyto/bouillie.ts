/**
 * Quantité à verser (T196) : dose × surface, volume de bouillie, cuves. Pur.
 * Tout se calcule en entiers : microlitres (volumes) ou microgrammes (masses), surface en cm², et en
 * BigInt pour les produits. Un seul arrondi, toujours vers le BAS : jamais au-dessus de la dose.
 * Une unité hors de la liste, une surface inconnue : pas de chiffre.
 */
import type { Quantite } from '../domaine/index.ts';

export type Grandeur = 'volume' | 'masse';

/** La dose ramenée à des microlitres (µg) pour `reference` cm² de sol, ou µL de bouillie. */
export interface DoseLue {
  readonly grandeur: Grandeur;
  readonly par: 'surface' | 'bouillie';
  readonly micro: bigint;
  readonly reference: bigint;
}

const HECTARE_CM2 = 100_000_000n;
const LITRE_UL = 1_000_000;

const MICRO = { l: ['volume', LITRE_UL], ml: ['volume', 1_000], kg: ['masse', 1_000_000_000], g: ['masse', 1_000_000] } as const;
const REFERENCES = {
  ha: ['surface', HECTARE_CM2],
  m2: ['surface', 10_000n],
  '10m2': ['surface', 100_000n],
  hl: ['bouillie', 100_000_000n],
  l: ['bouillie', 1_000_000n],
} as const;

/** Les unités calculées, une fois sans espaces ni majuscules (« mL / 10 m² » → « ml/10m2 »). */
const CALCULEES: ReadonlySet<string> = new Set(['l/ha', 'kg/ha', 'g/ha', 'ml/ha', 'g/m2', 'ml/m2', 'l/m2', 'g/10m2', 'ml/10m2', 'l/10m2', 'l/hl', 'kg/hl', 'ml/l', 'g/l']);

/** null : unité non calculable, ou dose nulle, négative ou illisible. */
export function lireDose(dose: Quantite): DoseLue | null {
  const unite = dose.unite.toLowerCase().replace(/\s+/g, '').replace(/²/g, '2');
  if (!CALCULEES.has(unite)) return null;
  const [mesure, par] = unite.split('/') as [keyof typeof MICRO, keyof typeof REFERENCES];
  const [grandeur, facteur] = MICRO[mesure];
  const micro = Math.round(dose.valeur * facteur);
  if (!Number.isSafeInteger(micro) || micro <= 0) return null;
  const [base, reference] = REFERENCES[par];
  return { grandeur, par: base, micro: BigInt(micro), reference };
}

/** `a` dépasse-t-elle `b` ? null : pas comparables (masse et volume, surface et bouillie, unité inconnue). */
export function doseDepasse(a: Quantite, b: Quantite): boolean | null {
  const x = lireDose(a);
  const y = lireDose(b);
  if (x === null || x.grandeur !== y?.grandeur || x.par !== y.par) return null;
  return x.micro * y.reference > y.micro * x.reference;
}

export interface DemandeAVerser {
  readonly dose: Quantite;
  /** Une surface par culture enregistrée, en m² ; 0 ou illisible : inconnue. */
  readonly surfacesM2: readonly number[];
  /** Volume de bouillie à l'hectare, en litres ; null : pas saisi. */
  readonly volumeLHa: number | null;
  /** Contenance de la cuve, en litres ; null : pas saisie. */
  readonly cuveL: number | null;
}

export interface Cuve {
  readonly bouillie: number;
  readonly produit: number;
}

export interface Cuves {
  readonly pleines: number;
  /** Une cuve pleine ; null s'il n'y en a aucune. */
  readonly pleine: Cuve | null;
  /** La dernière, partielle ; null si les pleines tombent juste. */
  readonly derniere: Cuve | null;
}

export type AVerser =
  /** Unité non calculable ; dose absente ; surface inconnue ; dose par volume sans volume de bouillie. */
  | { readonly sorte: 'unite' | 'dose' | 'surface' | 'volume' }
  | {
      readonly sorte: 'calcul';
      readonly grandeur: Grandeur;
      /** µL ou µg ; avec une cuve : exactement la somme des cuves. 0 : trop peu pour être mesuré. */
      readonly produit: number;
      /** µL ; null sans volume de bouillie. */
      readonly bouillie: number | null;
      readonly cuves: Cuves | null;
    };

const positif = (x: number | null, facteur: number): bigint | null => {
  const n = x === null ? Number.NaN : Math.round(x * facteur);
  return Number.isSafeInteger(n) && n > 0 ? BigInt(n) : null;
};

/** Arrondi vers le bas au pas mesurable de `repere` : 0,01 sous 10 mL (ou g), 0,1 sous 1 000, 1 au-delà. */
function auPas(micro: bigint, repere: bigint, grandeur: Grandeur): bigint {
  const unite = grandeur === 'volume' ? 1_000n : 1_000_000n;
  const pas = repere < 10n * unite ? unite / 100n : repere < 1_000n * unite ? unite / 10n : unite;
  return (micro / pas) * pas;
}

export function calculerAVerser({ dose, surfacesM2, volumeLHa, cuveL }: DemandeAVerser): AVerser {
  const lue = lireDose(dose);
  if (lue === null) return { sorte: lireDose({ valeur: 1, unite: dose.unite }) === null ? 'unite' : 'dose' };
  let surface = 0n;
  for (const s of surfacesM2) {
    const cm2 = positif(s, 10_000);
    if (cm2 === null) return { sorte: 'surface' };
    surface += cm2;
  }
  if (surface === 0n) return { sorte: 'surface' };
  // Bouillie exacte, en µL : volumeParHa × surface / HECTARE_CM2.
  const volumeParHa = positif(volumeLHa, LITRE_UL);
  const eau = volumeParHa === null ? null : volumeParHa * surface;
  if (lue.par === 'bouillie' && eau === null) return { sorte: 'volume' };
  // Produit exact = num / den.
  const num = lue.par === 'surface' ? lue.micro * surface : lue.micro * (eau ?? 0n);
  const den = lue.par === 'surface' ? lue.reference : lue.reference * HECTARE_CM2;
  const total = num / den;

  // La bouillie, au millilitre.
  const bouillie = eau === null ? null : (eau / HECTARE_CM2 / 1_000n) * 1_000n;
  const cuve = positif(cuveL, LITRE_UL);
  let cuves: Cuves | null = null;
  let produit = auPas(total, total, lue.grandeur);
  if (eau !== null && bouillie !== null && bouillie > 0n && cuve !== null) {
    const pleines = bouillie / cuve;
    const reste = bouillie - pleines * cuve;
    // Le produit d'une cuve, au prorata exact de sa bouillie (eau / HECTARE_CM2).
    const pour = (v: bigint): bigint => (num * v * HECTARE_CM2) / (den * eau);
    const pleine = pleines > 0n ? pour(cuve) : null;
    const derniere = reste > 0n ? pour(reste) : null;
    // Un même pas pour toutes les cuves : celui de la plus petite.
    const repere = [pleine, derniere].reduce<bigint>((min, p) => (p !== null && p < min ? p : min), total);
    const parPleine = pleine === null ? null : auPas(pleine, repere, lue.grandeur);
    const parDerniere = derniere === null ? null : auPas(derniere, repere, lue.grandeur);
    cuves = {
      pleines: Number(pleines),
      pleine: parPleine === null ? null : { bouillie: Number(cuve), produit: Number(parPleine) },
      derniere: parDerniere === null ? null : { bouillie: Number(reste), produit: Number(parDerniere) },
    };
    produit = pleines * (parPleine ?? 0n) + (parDerniere ?? 0n);
  }
  return { sorte: 'calcul', grandeur: lue.grandeur, produit: Number(produit), bouillie: bouillie === null ? null : Number(bouillie), cuves };
}

const decimal = (micro: number, unite: number): string => String(micro / unite).replace('.', ',');

/** « 480 mL », « 1,25 L », « 35 g », « 2,4 kg ». N'arrondit pas : `calculerAVerser` l'a fait. */
export function formaterQuantite(micro: number, grandeur: Grandeur): string {
  const [petite, grande] = grandeur === 'volume' ? (['mL', 'L'] as const) : (['g', 'kg'] as const);
  const unite = grandeur === 'volume' ? 1_000 : 1_000_000;
  if (micro <= 0) return `moins de 0,01 ${petite}`;
  return micro >= unite * 1_000 ? `${decimal(micro, unite * 1_000)} ${grande}` : `${decimal(micro, unite)} ${petite}`;
}
