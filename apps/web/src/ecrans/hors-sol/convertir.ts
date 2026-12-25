/**
 * T152 (point 1) — écrire, et si une culture revient sur un emplacement qui a changé d'unité depuis
 * (arrachage annulé, série rouverte, suppression défaite sur une gouttière déclarée entre-temps), la
 * convertir dans la même transaction, et le dire. Gérant seulement : pour un équipier, l'erreur de la
 * porte (`UniteImpossible`) passe telle quelle, elle nomme la planche et envoie vers le gérant.
 */
import type { OrdreEcriture, PorteDonnees, UniteImpossible, VerificationEcriture } from '@planif/sync';

/** Rien n'est écrit ; la phrase se montre telle quelle. */
export class ConversionRefusee extends Error {}

/** Défait, mais pas tout à fait comme avant : ce qui a été converti, à dire. */
export interface Converti {
  readonly converti: string;
}
export const dire = (converti: string | null): Converti | null => (converti === null ? null : { converti });

const estUnite = (e: unknown): e is UniteImpossible => e instanceof Error && e.name === 'UniteImpossible';

/** Ce qu'un écran montre d'un échec : la phrase de l'unité ou de la conversion ; null pour toute autre erreur. */
export const phraseDUnite = (erreur: unknown): string | null => (estUnite(erreur) || erreur instanceof ConversionRefusee ? erreur.message : null);

/** Écrit `ordres` ; rend ce qui a dû être converti (« F-P1 : 30 pains »), null si rien. */
export async function ecrireOuConvertir(porte: PorteDonnees, ordres: readonly OrdreEcriture[], verifier?: VerificationEcriture): Promise<string | null> {
  try {
    await porte.ecrireEnsemble(ordres, verifier);
    return null;
  } catch (erreur) {
    if (!estUnite(erreur) || !erreur.gerant) throw erreur;
    const { convertirCultures } = await import('./conversion.ts');
    const { ordres: suite, texte } = await convertirCultures(porte, erreur);
    await porte.ecrireEnsemble([...ordres, ...suite], verifier);
    return texte;
  }
}
