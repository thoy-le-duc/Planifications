/**
 * Quantité à verser (T196) : dose × surface, volume de bouillie, cuves. Pur.
 * Les nombres saisis sont repris tels qu'ils s'écrivent, en fractions exactes de BigInt (microlitres
 * ou microgrammes, cm²). Rien n'est arrondi avant le résultat, et l'arrondi est toujours vers le BAS :
 * jamais au-dessus de la dose. Une unité hors de la liste, une surface inconnue : pas de chiffre.
 */
import type { Quantite } from '../domaine/index.ts';

export type Grandeur = 'volume' | 'masse';

/** Une fraction exacte, dénominateur positif. */
interface Fraction {
  readonly num: bigint;
  readonly den: bigint;
}

/** La dose : microlitres (µg) par cm² de sol, ou par µL de bouillie. */
export interface DoseLue extends Fraction {
  readonly grandeur: Grandeur;
  readonly par: 'surface' | 'bouillie';
}

const MICRO = { l: ['volume', 1_000_000n], ml: ['volume', 1_000n], kg: ['masse', 1_000_000_000n], g: ['masse', 1_000_000n] } as const;
const REFERENCES = {
  ha: ['surface', 100_000_000n],
  m2: ['surface', 10_000n],
  '10m2': ['surface', 100_000n],
  '100m2': ['surface', 1_000_000n],
  hl: ['bouillie', 100_000_000n],
  l: ['bouillie', 1_000_000n],
} as const;

/** Les unités calculées, une fois sans espaces ni majuscules (« mL / 10 m² » → « ml/10m2 »). */
const CALCULEES: ReadonlySet<string> = new Set(['l/ha', 'kg/ha', 'g/ha', 'ml/ha', 'g/m2', 'ml/m2', 'l/m2', 'g/10m2', 'ml/10m2', 'l/10m2', 'g/100m2', 'ml/100m2', 'l/100m2', 'l/hl', 'kg/hl', 'g/hl', 'ml/hl', 'ml/l', 'g/l']);

/** Le nombre tel qu'il s'écrit (« 0.0015 », « 4e-7 ») ; null : nul, négatif ou illisible. */
function fraction(x: number | null): Fraction | null {
  if (x === null || !Number.isFinite(x) || x <= 0) return null;
  const [mantisse = '', exposant = '0'] = String(x).split('e');
  const [entier = '', decimales = ''] = mantisse.split('.');
  const e = Number(exposant) - decimales.length;
  const n = BigInt(entier + decimales);
  return e >= 0 ? { num: n * 10n ** BigInt(e), den: 1n } : { num: n, den: 10n ** BigInt(-e) };
}

/** null : unité non calculable, ou dose nulle, négative ou illisible. */
export function lireDose(dose: Quantite): DoseLue | null {
  const unite = dose.unite.toLowerCase().replace(/\s+/g, '').replace(/²/g, '2');
  const valeur = fraction(dose.valeur);
  if (!CALCULEES.has(unite) || valeur === null) return null;
  const [mesure, par] = unite.split('/') as [keyof typeof MICRO, keyof typeof REFERENCES];
  const [grandeur, facteur] = MICRO[mesure];
  const [base, reference] = REFERENCES[par];
  return { grandeur, par: base, num: valeur.num * facteur, den: valeur.den * reference };
}

/** Microlitres de bouillie par cm² : volume à l'hectare (L) × 10⁶ µL ÷ 10⁸ cm². */
const parCm2 = (volumeLHa: Fraction): Fraction => ({ num: volumeLHa.num, den: volumeLHa.den * 100n });

/**
 * `a` dépasse-t-elle `b` ? null : pas comparables (masse et volume, unité inconnue, ou dose par volume
 * de bouillie face à une dose par surface sans volume à l'hectare).
 */
export function doseDepasse(a: Quantite, b: Quantite, volumeLHa: number | null = null): boolean | null {
  let x: DoseLue | null = lireDose(a);
  let y: DoseLue | null = lireDose(b);
  if (x === null || x.grandeur !== y?.grandeur) return null;
  if (x.par !== y.par) {
    const volume = fraction(volumeLHa);
    if (volume === null) return null;
    const v = parCm2(volume);
    const auSol = (d: DoseLue): DoseLue => (d.par === 'surface' ? d : { ...d, par: 'surface', num: d.num * v.num, den: d.den * v.den });
    x = auSol(x);
    y = auSol(y);
  }
  return x.num * y.den > y.num * x.den;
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
      /** Chaque cuve pleine prendrait moins de 0,1 mL (ou g) : pas de répartition, cela ne se mesure pas. */
      readonly tropPeuParCuve: boolean;
    };

/**
 * Arrondi vers le bas au pas affiché : 0,001 sous 1 mL (ou g), 0,01 sous 10, 0,1 sous 1 000, 1 au-delà,
 * soit moins de 1 % d'écart dès 0,1. Sous 0,01 : 0, « trop peu pour être mesuré ».
 */
function auPas(micro: bigint, grandeur: Grandeur): bigint {
  const unite = grandeur === 'volume' ? 1_000n : 1_000_000n;
  if (micro < unite / 100n) return 0n;
  const pas = micro < unite ? unite / 1_000n : micro < 10n * unite ? unite / 100n : micro < 1_000n * unite ? unite / 10n : unite;
  return (micro / pas) * pas;
}

export function calculerAVerser({ dose, surfacesM2, volumeLHa, cuveL }: DemandeAVerser): AVerser {
  const lue = lireDose(dose);
  if (lue === null) return { sorte: lireDose({ valeur: 1, unite: dose.unite }) === null ? 'unite' : 'dose' };
  // Surface totale en cm².
  let surface: Fraction = { num: 0n, den: 1n };
  for (const s of surfacesM2) {
    const m2 = fraction(s);
    if (m2 === null) return { sorte: 'surface' };
    surface = { num: surface.num * m2.den + m2.num * 10_000n * surface.den, den: surface.den * m2.den };
  }
  if (surface.num === 0n) return { sorte: 'surface' };
  // Bouillie exacte, en µL.
  const volume = fraction(volumeLHa);
  const eau: Fraction | null = volume === null ? null : { num: parCm2(volume).num * surface.num, den: parCm2(volume).den * surface.den };
  const assiette = lue.par === 'surface' ? surface : eau;
  if (assiette === null) return { sorte: 'volume' };
  // Produit exact, en µ.
  const total: Fraction = { num: lue.num * assiette.num, den: lue.den * assiette.den };

  const bouillie = eau === null ? null : auPas(eau.num / eau.den, 'volume');
  const contenance = fraction(cuveL);
  const cuve = contenance === null ? 0n : (contenance.num * 1_000_000n) / contenance.den;
  let cuves: Cuves | null = null;
  let tropPeuParCuve = false;
  let produit = auPas(total.num / total.den, lue.grandeur);
  if (eau !== null && bouillie !== null && bouillie > 0n && cuve > 0n) {
    const pleines = bouillie / cuve;
    const reste = bouillie - pleines * cuve;
    // Le produit d'une cuve, au prorata exact de sa bouillie.
    const pour = (v: bigint): bigint => (total.num * v * eau.den) / (total.den * eau.num);
    const unite = lue.grandeur === 'volume' ? 1_000n : 1_000_000n;
    tropPeuParCuve = pleines > 0n && pour(cuve) < unite / 10n;
    if (!tropPeuParCuve) {
      const parPleine = pleines > 0n ? auPas(pour(cuve), lue.grandeur) : 0n;
      const parDerniere = reste > 0n ? auPas(pour(reste), lue.grandeur) : 0n;
      cuves = {
        pleines: Number(pleines),
        pleine: pleines > 0n ? { bouillie: Number(cuve), produit: Number(parPleine) } : null,
        derniere: reste > 0n ? { bouillie: Number(reste), produit: Number(parDerniere) } : null,
      };
      // Le total affiché est la somme des cuves : aucune n'est au-dessus de la dose.
      produit = pleines * parPleine + parDerniere;
    }
  }
  return { sorte: 'calcul', grandeur: lue.grandeur, produit: Number(produit), bouillie: bouillie === null ? null : Number(bouillie), cuves, tropPeuParCuve };
}

const decimal = (micro: number, unite: number): string => String(micro / unite).replace('.', ',');

/** « 480 mL », « 1,25 L », « 35 g », « 2,4 kg ». N'arrondit pas : `calculerAVerser` l'a fait. */
export function formaterQuantite(micro: number, grandeur: Grandeur): string {
  const [petite, grande] = grandeur === 'volume' ? (['mL', 'L'] as const) : (['g', 'kg'] as const);
  const unite = grandeur === 'volume' ? 1_000 : 1_000_000;
  if (micro <= 0) return `moins de 0,01 ${petite}`;
  return micro >= unite * 1_000 ? `${decimal(micro, unite * 1_000)} ${grande}` : `${decimal(micro, unite)} ${petite}`;
}
