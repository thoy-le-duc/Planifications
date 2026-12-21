import { expect, type Page } from '@playwright/test';

/**
 * T117 — la 3D s'ouvre épurée : aucun nom, aucune pastille, aucun repère, et les commandes repliées en une ligne.
 * Ces outils servent aux e2e qui ont besoin d'un calque (liste « Afficher ») ou de la barre dépliée.
 */
export type NomCalque = 'Noms' | 'Travaux' | 'Vannes' | 'Arrosage et chauffage';

/** Ouvre la liste « Afficher » si elle est fermée. */
export async function ouvrirAfficher(page: Page): Promise<void> {
  const bouton = page.getByTestId('afficher-3d');
  if ((await bouton.getAttribute('aria-expanded')) !== 'true') await bouton.click();
  await expect(page.getByTestId('calques-3d')).toBeVisible();
}

/** Coche les calques demandés (la liste se referme ensuite). */
export async function cocherCalques(page: Page, ...noms: readonly NomCalque[]): Promise<void> {
  await ouvrirAfficher(page);
  for (const nom of noms) await page.getByTestId('calques-3d').getByRole('checkbox', { name: nom, exact: true }).check();
  await fermerAfficher(page);
}

/** Referme la liste « Afficher » (second appui sur le bouton). */
export async function fermerAfficher(page: Page): Promise<void> {
  const bouton = page.getByTestId('afficher-3d');
  if ((await bouton.getAttribute('aria-expanded')) === 'true') await bouton.click();
  await expect(page.getByTestId('calques-3d')).toHaveCount(0);
}

/** Déplie la barre des commandes (au téléphone : la ligne repliée devient la barre ; sur ordinateur, rien à faire). */
export async function deplierBarre(page: Page): Promise<void> {
  const ligne = page.getByTestId('deplier-3d');
  if (await ligne.isVisible()) await ligne.click();
  await expect(page.getByTestId('barre-3d')).toBeVisible();
}

/** La caméra écrite sur la toile : position, cible, distance et plongée (degrés au-dessus de l'horizon). */
export async function lireCamera(page: Page): Promise<{ readonly distance: number; readonly plongee: number; readonly azimut: number }> {
  const brut = (await page.getByTestId('toile-3d').getAttribute('data-camera')) ?? '';
  const c = JSON.parse(brut) as { position: { x: number; y: number; z: number }; cible: { x: number; y: number; z: number } };
  const dx = c.position.x - c.cible.x;
  const dy = c.position.y - c.cible.y;
  const dz = c.position.z - c.cible.z;
  return { distance: Math.hypot(dx, dy, dz), plongee: (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI, azimut: Math.atan2(dx, dz) };
}
