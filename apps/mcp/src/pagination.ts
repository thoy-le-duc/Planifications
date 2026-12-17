/**
 * Pagination des réponses de l'agent (T104, règle 4) : 200 lignes au plus par réponse, et un
 * jeton `suite` opaque pour la page suivante.
 *
 * Le jeton porte le décalage et une empreinte de (ferme, outil, arguments) : présenté par une
 * autre ferme, à un autre outil ou avec d'autres arguments, il est invalide (refus sans ligne).
 * Il ne contient ni l'identifiant de la ferme ni aucune donnée lisible. L'ordre de chaque
 * lecture est total (clé unique en dernier), donc ni doublon ni trou d'une page à l'autre tant
 * que la ferme ne change pas entre deux appels.
 */
import { createHash } from 'node:crypto';

export const TAILLE_PAGE = 200;

/** Décalage au-delà duquel un jeton est forcément forgé (aucune lecture n'a autant de lignes). */
const DECALAGE_MAX = 10_000_000;

/** Arguments ramenés à un texte stable : clés triées, `suite` et valeurs absentes écartées. */
function argumentsStables(args: Readonly<Record<string, unknown>>): string {
  const cles = Object.keys(args)
    .filter((c) => c !== 'suite' && args[c] !== undefined)
    .sort();
  return JSON.stringify(cles.map((c) => [c, args[c]]));
}

function empreinte(fermeId: string, outil: string, args: Readonly<Record<string, unknown>>): string {
  return createHash('sha256').update(`${fermeId}\n${outil}\n${argumentsStables(args)}`).digest('base64url').slice(0, 22);
}

export function encoderSuite(fermeId: string, outil: string, args: Readonly<Record<string, unknown>>, decalage: number): string {
  return Buffer.from(JSON.stringify({ e: empreinte(fermeId, outil, args), d: decalage })).toString('base64url');
}

/** Décalage d'un jeton `suite` valide pour cette ferme, cet outil et ces arguments ; null sinon. */
export function decoderSuite(suite: string, fermeId: string, outil: string, args: Readonly<Record<string, unknown>>): number | null {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(suite)) return null;
  let brut: unknown;
  try {
    brut = JSON.parse(Buffer.from(suite, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof brut !== 'object' || brut === null || Array.isArray(brut)) return null;
  const { e, d } = brut as { e?: unknown; d?: unknown };
  if (e !== empreinte(fermeId, outil, args)) return null;
  if (typeof d !== 'number' || !Number.isSafeInteger(d) || d < 1 || d > DECALAGE_MAX) return null;
  return d;
}

export interface Page<T> {
  readonly lignes: readonly T[];
  /** Décalage de la page suivante, ou null à la dernière page. */
  readonly prochain: number | null;
}

/**
 * Page tirée de `lues`, lues à partir de `decalage` avec une ligne de plus que la page (LIMIT
 * TAILLE_PAGE + 1) : la ligne de trop dit qu'il y a une suite.
 */
export function pageDe<T>(lues: readonly T[], decalage: number): Page<T> {
  if (lues.length > TAILLE_PAGE) return { lignes: lues.slice(0, TAILLE_PAGE), prochain: decalage + TAILLE_PAGE };
  return { lignes: lues, prochain: null };
}
