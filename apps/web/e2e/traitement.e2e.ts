import { expect, test } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { fermeDuJour, SERIE } from '../src/ecrans/aujourdhui/test/ferme-du-jour.ts';

/**
 * T176 — noter un traitement au doigt, au téléphone, hors ligne, sur le build de production : une culture dont la fin
 * est passée se choisit d'un seul tap. Ferme du jour datée de 75 jours plus tôt (ses tomates ont fini depuis) ; le
 * produit est saisi à la main dans Ferme › Produits phyto avant de couper le réseau.
 */
test.use({ actionTimeout: 15_000 });

const jourLocal = (d: Date): string => `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('traiter une culture à la fin passée, hors ligne : un tap, ses planches cochées, enregistrée', async ({ page, context }) => {
  test.setTimeout(150_000);
  const date = jourLocal(new Date(Date.now() - 75 * 86_400_000));
  await page.goto(`/diagnostic/amorcer.html?jeu=aujourdhui&date=${date}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeDuJour(date).utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  const onglet = (l: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: l });
  await onglet('Ferme').click();
  await page.getByRole('button', { name: /Produits phyto/ }).click();
  await page.getByRole('button', { name: 'Nouveau produit' }).click();
  await page.getByLabel(/Nom commercial/).fill('Soufre test');
  await page.getByLabel(/Délai avant récolte|DAR/).fill('5');
  await page.getByRole('button', { name: /^Enregistrer/ }).click();
  await expect(page.getByRole('dialog', { name: /Nouveau produit/ })).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).first().click();
  await onglet('Aujourd').click();
  // Le service worker tient l'appli avant de couper le réseau.
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);

  await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
  const dialogue = page.getByRole('dialog', { name: 'Traitement' });
  const carte = dialogue.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await expect(carte).toContainText('Fin prévue le');
  await carte.tap();
  await expect(dialogue.getByLabel('T2-P07')).toBeChecked();
  await dialogue.getByLabel('Produit').selectOption({ label: 'Soufre test' });
  await dialogue.getByLabel('Dose', { exact: true }).fill('2');
  await dialogue.getByLabel('Cible').fill('mildiou');
  await dialogue.getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(dialogue).toContainText('Récolte autorisée le');
  await dialogue.getByRole('button', { name: 'Annuler ce traitement' }).tap();
  await expect(dialogue.getByRole('button', { name: 'Annuler ce traitement' })).toHaveCount(0);
});
