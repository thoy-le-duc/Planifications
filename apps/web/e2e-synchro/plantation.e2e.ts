/**
 * T142 — une plantation d'asperges « en 2019 » notée par l'équipier arrive chez le gérant avec sa précision (une année, jamais un 1er
 * janvier), sur ses deux planches, sans refus du serveur ; puis l'annulation. L'asperge vient de la bibliothèque commune, reçue par la synchro.
 * Page : src/diagnostic/plantation.ts. Lancement et amorçage : en-tête de synchro.e2e.ts (`pnpm e2e:synchro`).
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLE_SESSION, type SessionConnexion } from '../src/connexion/session.ts';

const DELAI_SYNCHRO_MS = 20_000;
const SERVICES = (process.env.API_URL ?? '') !== '' && (process.env.POWERSYNC_URL ?? '') !== '';
const EN_CI = Boolean(process.env.CI);
const SCRIPT_AMORCAGE = fileURLToPath(new URL('../../api/src/sync/test/amorcer-e2e.ts', import.meta.url));

interface Amorcage {
  readonly fermeId: string;
  readonly sessions: readonly [SessionConnexion, SessionConnexion];
}

test.describe('T142 : une plantation pérenne, d’un téléphone à l’autre', () => {
  test.skip(!SERVICES && !EN_CI, 'API_URL et POWERSYNC_URL requises (pnpm e2e:synchro)');

  let amorcage: Amorcage;
  test.beforeAll(() => {
    if (!SERVICES) throw new Error('API_URL et POWERSYNC_URL sont obligatoires en CI : lancer les e2e par pnpm e2e:synchro.');
    amorcage = JSON.parse(execFileSync(process.execPath, [SCRIPT_AMORCAGE, '--plan-serie'], { encoding: 'utf8', env: process.env })) as Amorcage;
  });

  async function ouvrir(browser: Browser, session: SessionConnexion): Promise<{ readonly contexte: BrowserContext; readonly page: Page }> {
    const contexte = await browser.newContext();
    await contexte.addInitScript(
      ([cle, valeur]) => {
        localStorage.setItem(cle, valeur);
      },
      [CLE_SESSION, JSON.stringify(session)] as const,
    );
    const page = await contexte.newPage();
    await page.goto(`/diagnostic/synchro.html?ferme=${amorcage.fermeId}&perenne=oui`);
    await expect(page.getByTestId('etat-synchro')).toHaveAttribute('data-etat', 'synchronise', { timeout: DELAI_SYNCHRO_MS });
    return { contexte, page };
  }

  test('notée par l’équipier, reçue par le gérant comme une année, puis annulée chez les deux', async ({ browser }) => {
    const gerant = await ouvrir(browser, amorcage.sessions[0]);
    const equipier = await ouvrir(browser, amorcage.sessions[1]);
    try {
      const recue = gerant.page.getByTestId('plantation-locale');
      await expect(recue).toHaveCount(0);
      await equipier.page.getByRole('button', { name: 'Planter les asperges' }).click();
      await expect(recue).toHaveCount(1, { timeout: DELAI_SYNCHRO_MS });
      await expect(recue).toHaveText('asperge, plantée en 2019');
      await expect(recue).toHaveAttribute('data-precision', 'annee');
      await expect(recue).toHaveAttribute('data-planches', '2', { timeout: DELAI_SYNCHRO_MS });
      await expect(equipier.page.getByTestId('refus'), 'aucun refus du serveur').toHaveCount(0);

      await equipier.page.getByRole('button', { name: 'Annuler la plantation' }).click();
      await expect(recue).toHaveCount(0, { timeout: DELAI_SYNCHRO_MS });
      await expect(equipier.page.getByTestId('refus')).toHaveCount(0);
      await expect(equipier.page.getByTestId('plantation-locale')).toHaveCount(0);
    } finally {
      await gerant.contexte.close();
      await equipier.contexte.close();
    }
  });
});
