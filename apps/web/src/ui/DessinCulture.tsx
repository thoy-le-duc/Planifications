/** T172 — le dessin d'une culture, à côté de son nom : muet pour le lecteur d'écran, place réservée. */
import { imageDeCulture } from './cultures.ts';

export function DessinCulture({ espece, famille = null, taille = 40 }: { readonly espece: string; readonly famille?: string | null; readonly taille?: number }) {
  return <img {...imageDeCulture(espece, famille, taille)} />;
}
