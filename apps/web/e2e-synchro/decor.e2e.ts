/**
 * T111 — un arbre et un bassin posés sur le téléphone du gérant arrivent, par le vrai service PowerSync, jusqu'au téléphone de l'équipier,
 * puis en repartent quand le gérant les retire. Prouve que les deux tables descendent par le flux `emplacement` à plusieurs requêtes
 * (`queries`, powersync/sync-config.yaml). Lancement et amorçage : en-tête de synchro.e2e.ts (`pnpm e2e:synchro`).
 *
 * ── Page de diagnostic (`/diagnostic/synchro.html?ferme=<id>&decor=oui`, src/diagnostic/decor-plan.ts) ──
 *   bouton « Poser un arbre et un bassin » : un seul porte.placer (origine du plan, arbre, bassin) ;
 *   bouton « Retirer l’arbre et le bassin » : l'annulation rendue par la porte ;
 *   [data-testid="arbre-local"] (data-sorte, data-rayon, data-hauteur, data-groupe) et [data-testid="surface-locale"] (data-genre,
 *   data-nom, data-contour) : un par ligne non supprimée de la base locale.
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

test.describe('T111 : arbres et surfaces, d’un téléphone à l’autre', () => {
  test.skip(!SERVICES && !EN_CI, 'API_URL et POWERSYNC_URL requises (pnpm e2e:synchro)');

  let amorcage: Amorcage;
  test.beforeAll(() => {
    if (!SERVICES) throw new Error('API_URL et POWERSYNC_URL sont obligatoires en CI : lancer les e2e par pnpm e2e:synchro.');
    amorcage = JSON.parse(execFileSync(process.execPath, [SCRIPT_AMORCAGE], { encoding: 'utf8', env: process.env })) as Amorcage;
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
    await page.goto(`/diagnostic/synchro.html?ferme=${amorcage.fermeId}&decor=oui`);
    await expect(page.getByTestId('etat-synchro')).toHaveAttribute('data-etat', 'synchronise', { timeout: DELAI_SYNCHRO_MS });
    return { contexte, page };
  }

  test('posés par le gérant, reçus par l’équipier, puis retirés chez les deux', async ({ browser }) => {
    const gerant = await ouvrir(browser, amorcage.sessions[0]);
    const equipier = await ouvrir(browser, amorcage.sessions[1]);
    try {
      await expect(equipier.page.getByTestId('arbre-local')).toHaveCount(0);
      await gerant.page.getByRole('button', { name: 'Poser un arbre et un bassin' }).click();

      const arbre = equipier.page.getByTestId('arbre-local');
      await expect(arbre).toHaveCount(1, { timeout: DELAI_SYNCHRO_MS });
      await expect(arbre).toHaveAttribute('data-sorte', 'noyer');
      await expect(arbre).toHaveAttribute('data-rayon', '2.5');
      await expect(arbre).toHaveAttribute('data-hauteur', '7');
      await expect(arbre).toHaveAttribute('data-groupe', 'Rangée d’essai');
      const bassin = equipier.page.getByTestId('surface-locale');
      await expect(bassin).toHaveCount(1, { timeout: DELAI_SYNCHRO_MS });
      await expect(bassin).toHaveAttribute('data-genre', 'bassin');
      await expect(bassin).toHaveAttribute('data-nom', 'Bassin d’essai');
      expect(JSON.parse((await bassin.getAttribute('data-contour')) ?? 'null')).toHaveLength(4);
      await expect(gerant.page.getByTestId('refus'), 'aucun refus du serveur').toHaveCount(0);

      await gerant.page.getByRole('button', { name: 'Retirer l’arbre et le bassin' }).click();
      await expect(arbre).toHaveCount(0, { timeout: DELAI_SYNCHRO_MS });
      await expect(bassin).toHaveCount(0, { timeout: DELAI_SYNCHRO_MS });
      await expect(gerant.page.getByTestId('refus')).toHaveCount(0);
    } finally {
      await gerant.contexte.close();
      await equipier.contexte.close();
    }
  });
});
