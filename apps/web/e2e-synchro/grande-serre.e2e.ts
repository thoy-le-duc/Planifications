/**
 * T127 — trois serres regroupées en une grande serre découpée sur le téléphone du gérant arrivent, par le vrai service PowerSync, jusqu'au
 * téléphone de l'équipier avec leur grille détaillée ; l'annulation y remet les trois serres d'avant. Lancement et amorçage : en-tête de
 * synchro.e2e.ts (`pnpm e2e:synchro`).
 *
 * ── Page de diagnostic (`/diagnostic/synchro.html?ferme=<id>&serre=oui`, src/diagnostic/grande-serre.ts) ──
 *   boutons « Poser trois serres », « Regrouper les trois serres », « Annuler le regroupement » (un porte.placer chacun) ;
 *   [data-testid="planche-locale"] : « code : x ; y » de chaque planche placée (T127 relecture : les places s'écrivent d'un seul coup) ;
 *   [data-testid="batiment-local"] (data-id, data-nom, data-grille : le texte JSON, vide si nul), un par bâtiment non supprimé.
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

test.describe('T127 : une grande serre regroupée, d’un téléphone à l’autre', () => {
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
    await page.goto(`/diagnostic/synchro.html?ferme=${amorcage.fermeId}&serre=oui`);
    await expect(page.getByTestId('etat-synchro')).toHaveAttribute('data-etat', 'synchronise', { timeout: DELAI_SYNCHRO_MS });
    return { contexte, page };
  }

  test('regroupée chez l’équipier avec sa découpe, puis les trois serres d’avant', async ({ browser }) => {
    const gerant = await ouvrir(browser, amorcage.sessions[0]);
    const equipier = await ouvrir(browser, amorcage.sessions[1]);
    try {
      const serres = equipier.page.getByTestId('batiment-local');
      const ids = (): Promise<(string | undefined)[]> => serres.evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id));
      await gerant.page.getByRole('button', { name: 'Poser trois serres' }).click();
      await expect(serres).toHaveCount(3, { timeout: DELAI_SYNCHRO_MS });
      const avant = await ids();
      const planches = equipier.page.getByTestId('planche-locale');
      const dansLeurSerre = ['Nord 1 : -1.5 ; 2', 'Nord 2 : 1.5 ; 2', 'Sud est 1 : -1.5 ; 2', 'Sud est 2 : 1.5 ; 2', 'Sud ouest 1 : -1.5 ; 2', 'Sud ouest 2 : 1.5 ; 2'];
      await expect(planches).toHaveText(dansLeurSerre, { timeout: DELAI_SYNCHRO_MS });

      await gerant.page.getByRole('button', { name: 'Regrouper les trois serres' }).click();
      await expect(serres).toHaveCount(1, { timeout: DELAI_SYNCHRO_MS });
      await expect(serres).toHaveAttribute('data-nom', 'Grande serre');
      expect(JSON.parse((await serres.getAttribute('data-grille')) ?? 'null')).toEqual({
        troncons_m: [40, 50],
        allees_m: [4.8],
        exceptions: [{ troncon: 2, chapelle_debut: 2, chapelle_fin: 2, debut_m: 0, longueur_m: 0 }],
      });
      // Le module est centré en (4,8 ; 27,4) : chaque planche garde sa place sur le terrain.
      await expect(planches).toHaveText(['Nord 1 : -6.3 ; 24.4', 'Nord 2 : -3.3 ; 24.4', 'Sud est 1 : 3.3 ; -25.4', 'Sud est 2 : 6.3 ; -25.4', 'Sud ouest 1 : -6.3 ; -25.4', 'Sud ouest 2 : -3.3 ; -25.4'], { timeout: DELAI_SYNCHRO_MS });
      await expect(gerant.page.getByTestId('refus'), 'aucun refus du serveur').toHaveCount(0);

      await gerant.page.getByRole('button', { name: 'Annuler le regroupement' }).click();
      await expect(serres).toHaveCount(3, { timeout: DELAI_SYNCHRO_MS });
      expect(await ids()).toEqual(avant);
      await expect(planches).toHaveText(dansLeurSerre, { timeout: DELAI_SYNCHRO_MS });
      await expect(gerant.page.getByTestId('refus')).toHaveCount(0);
    } finally {
      await gerant.contexte.close();
      await equipier.contexte.close();
    }
  });
});
