/** T172 — le dessin d'une culture, à côté de son nom : muet pour le lecteur d'écran, place réservée. */
import { dessinDeCulture } from './cultures.ts';

export function DessinCulture({ espece, famille = null, taille = 40 }: { readonly espece: string; readonly famille?: string | null; readonly taille?: number }) {
  return <img src={`/cultures/${dessinDeCulture(espece, famille)}.svg`} alt="" aria-hidden="true" width={taille} height={taille} decoding="async" style={{ flex: 'none' }} />;
}
