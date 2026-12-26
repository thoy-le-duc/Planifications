/**
 * T162 — récolte : une question quand la quantité étonne. UNE règle, pour le pavé et la dictée.
 * Jamais un refus : on demande « c'est bien ça ? ». Calcul en entiers (centièmes), rien d'inventé :
 * sans rendement utilisable ni récolte déjà notée, aucune question.
 */
import type { RendementAttendu, UniteRecolte } from '../domaine/index.ts';

/** Valeurs de départ, à ajuster avec Théophane après usage : trop de questions, plus personne ne les lit. */
export const SEUILS_QUANTITE = {
  /** Question quand la saisie fait passer le total au-delà de tant de fois l'attendu. */
  foisAttendu: 3,
  /** Sans rendement, ou total déjà au-delà : question au-delà de tant de fois la plus grosse récolte notée. */
  foisPlusGrosse: 10,
} as const;

export interface QuantiteNotee {
  readonly quantite: number;
  readonly unite: UniteRecolte;
}

/** Une récolte en vigueur de la culture (même série, ou même plantation pérenne). */
export interface RecolteConnue extends QuantiteNotee {
  /** Compte dans le total comparé à l'attendu : la série, la campagne ou l'année civile. */
  readonly dansLeTotal: boolean;
}

export interface ReferenceQuantite {
  readonly rendement: RendementAttendu | null;
  /** Mètres occupés par la culture, ou null. */
  readonly metres: number | null;
  readonly plants: number | null;
  readonly recoltes: readonly RecolteConnue[];
}

export type Etonnement =
  | { readonly sorte: 'attendu'; readonly total: number; readonly attendu: number }
  | { readonly sorte: 'record'; readonly plusGrosse: number };

const centiemes = (n: number): number => Math.round(n * 100);
/** Un rendement peut avoir plus de deux décimales (0,125 kg par plant). */
const FIN = 10_000;

/** `enPlus` : quantités pas encore écrites qui comptent dans le total (autres lignes d'une même dictée). */
export function quantiteEtonnante(saisie: QuantiteNotee, ref: ReferenceQuantite, enPlus: readonly QuantiteNotee[] = []): Etonnement | null {
  const memes = ref.recoltes.filter((r) => r.unite === saisie.unite);
  const { rendement } = ref;
  const taille = rendement?.unite !== saisie.unite ? null : rendement.par === 'metre' ? ref.metres : ref.plants;
  const attendu = rendement === null || taille === null ? 0 : Math.round(rendement.quantite * FIN) * centiemes(taille);
  if (attendu > 0) {
    const avant = [...memes.filter((r) => r.dansLeTotal), ...enPlus.filter((r) => r.unite === saisie.unite)].reduce((s, r) => s + centiemes(r.quantite), 0);
    const total = avant + centiemes(saisie.quantite);
    const depasse = (n: number) => n * FIN > SEUILS_QUANTITE.foisAttendu * attendu;
    // Total déjà au-delà (et donc déjà confirmé) : redemander à chaque cueillette lasserait ; règle 3.
    if (!depasse(avant)) return depasse(total) ? { sorte: 'attendu', total: total / 100, attendu: attendu / (FIN * 100) } : null;
  }
  const plusGrosse = memes.reduce((m, r) => Math.max(m, centiemes(r.quantite)), 0);
  return plusGrosse > 0 && centiemes(saisie.quantite) > SEUILS_QUANTITE.foisPlusGrosse * plusGrosse ? { sorte: 'record', plusGrosse: plusGrosse / 100 } : null;
}

// ── La question ──────────────────────────────────────────────────────────────────────────────

const UNITES: Readonly<Record<UniteRecolte, readonly [string, string]>> = { kg: ['kg', 'kg'], botte: ['botte', 'bottes'], piece: ['pièce', 'pièces'], barquette: ['barquette', 'barquettes'] };
const avecUnite = (n: number, unite: UniteRecolte): string => `${String(Math.round(n * 100) / 100).replace('.', ',')} ${UNITES[unite][n >= 2 ? 1 : 0]}`;

/** Noms qui restent au singulier (« 8 kg de persil »). */
const SANS_PLURIEL = ['persil', 'mâche', 'roquette', 'ciboulette', 'coriandre', 'basilic', 'oseille', 'rhubarbe', 'ail', 'cresson', 'pourpier', 'thym', 'romarin', 'menthe', 'mesclun'];
const plurielDuMot = (m: string): string => (SANS_PLURIEL.includes(m) || /[sxz]$/.test(m) ? m : m === 'chou' || /(au|eu)$/.test(m) ? `${m}x` : `${m}s`);

/** « de carottes », « d’asperges », « de choux pointus », « de pommes de terre ». */
function deLEspece(espece: string): string {
  const mots = espece.trim().toLocaleLowerCase('fr').split(' ');
  const fin = mots.findIndex((m) => m === 'de' || m === 'à' || m.startsWith('d’') || m.startsWith("d'"));
  const nom = mots.map((m, i) => (fin === -1 || i < fin ? plurielDuMot(m) : m)).join(' ');
  return /^[aàâeéèêiîoôuûœ]/.test(nom) ? `d’${nom}` : `de ${nom}`;
}

/** « 800 kg de carottes sur 30 m : c’est bien ça ? », et pourquoi on le demande. */
export function questionQuantite(saisie: QuantiteNotee, espece: string, ref: ReferenceQuantite, e: Etonnement): { readonly question: string; readonly detail: string } {
  const plants = ref.plants === null ? null : `${String(ref.plants)} plants`;
  const metres = ref.metres === null ? null : `${String(Math.round(ref.metres * 100) / 100).replace('.', ',')} m`;
  const sur = ref.rendement?.par === 'plant' ? (plants ?? metres) : (metres ?? plants);
  return {
    question: `${avecUnite(saisie.quantite, saisie.unite)} ${deLEspece(espece)}${sur === null ? '' : ` sur ${sur}`} : c’est bien ça ?`,
    detail:
      e.sorte === 'attendu'
        ? `Avec elle, ${avecUnite(e.total, saisie.unite)} récoltés, pour ${avecUnite(e.attendu, saisie.unite)} attendus.`
        : `La plus grosse récolte notée jusqu’ici : ${avecUnite(e.plusGrosse, saisie.unite)}.`,
  };
}

// ── Pérennes ─────────────────────────────────────────────────────────────────────────────────

export interface ItineraireLu {
  readonly deLaFerme: boolean;
  readonly varieteId: string | null;
  /** `itineraire.parametres`, lu du JSON sans confiance. */
  readonly parametres: unknown;
}

const objet = (v: unknown): Readonly<Record<string, unknown>> => (typeof v === 'object' && v !== null ? (v as Readonly<Record<string, unknown>>) : {});

function rendementLu(parametres: unknown): RendementAttendu | null {
  const { par, quantite, unite } = objet(objet(objet(parametres).perenne).rendementParPlantParAn);
  if (par !== 'plant' || typeof quantite !== 'number' || !(quantite > 0) || typeof unite !== 'string' || !Object.hasOwn(UNITES, unite)) return null;
  return { par, quantite, unite: unite as UniteRecolte };
}

/**
 * Une plantation ne dit pas son itinéraire : le rendement par plant vient de ceux de son espèce, la
 * ferme avant la bibliothèque, sa variété avant l'espèce. Deux qui ne disent pas pareil : aucun.
 */
export function rendementPerenne(itineraires: readonly ItineraireLu[], varieteId: string | null): RendementAttendu | null {
  for (const [deLaFerme, variete] of [[true, varieteId], [true, null], [false, varieteId], [false, null]] as const) {
    const [premier, ...autres] = itineraires.flatMap((i) => (i.deLaFerme === deLaFerme && i.varieteId === variete ? (rendementLu(i.parametres) ?? []) : []));
    if (premier === undefined) continue;
    return autres.every((r) => r.quantite === premier.quantite && r.unite === premier.unite) ? premier : null;
  }
  return null;
}
