/**
 * T154 — un arrachage partiel noté par l'équipier SANS RÉSEAU arrive chez le gérant au retour du réseau :
 * deux plantations, une arrachée, sans refus ; puis l'annulation. Page : src/diagnostic/plantation.ts, à
 * compléter des boutons « Arracher une planche » (la première, ce jour) et « Annuler l’arrachage », et de
 * l'attribut data-arrachage (date ou vide) sur chaque `plantation-locale`. Lancement : `pnpm e2e:synchro`.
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

test.describe('T154 : un arrachage, d’un téléphone à l’autre', () => {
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

  test('arraché hors ligne, reçu au retour du réseau, puis annulé chez les deux', async ({ browser }) => {
    const gerant = await ouvrir(browser, amorcage.sessions[0]);
    const equipier = await ouvrir(browser, amorcage.sessions[1]);
    try {
      const recues = gerant.page.getByTestId('plantation-locale');
      await equipier.page.getByRole('button', { name: 'Planter les asperges' }).click();
      await expect(recues).toHaveAttribute('data-planches', '2', { timeout: DELAI_SYNCHRO_MS });

      await equipier.contexte.setOffline(true);
      await equipier.page.getByRole('button', { name: 'Arracher une planche' }).click();
      await expect(equipier.page.getByTestId('plantation-locale')).toHaveCount(2);
      await expect(recues).toHaveCount(1);
      await equipier.contexte.setOffline(false);

      await expect(recues).toHaveCount(2, { timeout: DELAI_SYNCHRO_MS });
      await expect(gerant.page.locator('[data-testid="plantation-locale"][data-arrachage=""]')).toHaveCount(1);
      await expect(equipier.page.getByTestId('refus'), 'aucun refus du serveur').toHaveCount(0);

      await equipier.page.getByRole('button', { name: 'Annuler l’arrachage' }).click();
      await expect(recues).toHaveCount(1, { timeout: DELAI_SYNCHRO_MS });
      await expect(recues).toHaveAttribute('data-arrachage', '');
      await expect(recues).toHaveAttribute('data-planches', '2', { timeout: DELAI_SYNCHRO_MS });
      await expect(equipier.page.getByTestId('refus')).toHaveCount(0);
    } finally {
      await gerant.contexte.close();
      await equipier.contexte.close();
    }
  });
});
