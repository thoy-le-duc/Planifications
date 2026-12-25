/**
 * T157 — les dates réelles d'un téléphone à l'autre : A, hors ligne, crée une série de batavias sur deux planches et en
 * arrache une ; son téléphone range `reel_du` / `reel_au` tout de suite ; au retour du réseau, B reçoit les mêmes,
 * sans aucun refus ; l'annulation les vide chez les deux. Lancement : `pnpm e2e:synchro`.
 * Page : src/diagnostic/plan-serie.ts (section « Série de batavias » de T10e), attributs data-reel-du / data-reel-au.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLE_SESSION, type SessionConnexion } from '../src/connexion/session.ts';

const DELAI_SYNCHRO_MS = 20_000;
const DELAI_LOCAL_MS = 3_000;
const SERVICES = (process.env.API_URL ?? '') !== '' && (process.env.POWERSYNC_URL ?? '') !== '';
const EN_CI = Boolean(process.env.CI);
const SCRIPT_AMORCAGE = fileURLToPath(new URL('../../api/src/sync/test/amorcer-e2e.ts', import.meta.url));

interface Amorcage {
  readonly fermeId: string;
  readonly sessions: readonly [SessionConnexion, SessionConnexion];
  readonly planSerie: { readonly saisonId: string; readonly itineraireId: string; readonly planches: readonly [string, string] };
}

test.describe('T157 : les dates réelles, d’un téléphone à l’autre', () => {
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
    const { itineraireId, saisonId, planches } = amorcage.planSerie;
    const parametres = new URLSearchParams({ ferme: amorcage.fermeId, plan: itineraireId, saison: saisonId, planches: planches.join(',') });
    await page.goto(`/diagnostic/synchro.html?${parametres.toString()}`);
    await expect(page.getByTestId('etat-synchro')).toHaveAttribute('data-etat', 'synchronise', { timeout: DELAI_SYNCHRO_MS });
    return { contexte, page };
  }

  test('arraché hors ligne : mêmes dates sur les deux téléphones ; annulé : vides chez les deux', async ({ browser }) => {
    const a = await ouvrir(browser, amorcage.sessions[0]);
    const b = await ouvrir(browser, amorcage.sessions[1]);
    try {
      const [p1, p2] = amorcage.planSerie.planches;
      const sur = (page: Page, planche: string) => page.locator(`[data-testid="occupation"][data-emplacement="${planche}"]`);
      const dates = async (page: Page, au: string, delai: number) => {
        await expect(sur(page, p1)).toHaveAttribute('data-reel-au', au, { timeout: delai });
        await expect(sur(page, p1)).toHaveAttribute('data-reel-du', au === '' ? '' : '2027-04-12');
        await expect(sur(page, p2)).toHaveAttribute('data-reel-au', '');
        await expect(sur(page, p2)).toHaveAttribute('data-reel-du', '');
      };

      await a.contexte.setOffline(true);
      await a.page.getByLabel('Début de récolte de la série').fill('2027-05-31');
      await a.page.getByRole('button', { name: 'Créer la série' }).click();
      await expect(a.page.getByTestId('occupation')).toHaveCount(2, { timeout: DELAI_LOCAL_MS });
      await a.page.getByRole('button', { name: 'Arracher la première planche le 18/05' }).click();
      await dates(a.page, '2027-05-18', DELAI_LOCAL_MS);

      await a.contexte.setOffline(false);
      await expect(b.page.getByTestId('occupation')).toHaveCount(2, { timeout: DELAI_SYNCHRO_MS });
      await dates(b.page, '2027-05-18', DELAI_SYNCHRO_MS);
      await expect(a.page.getByTestId('en-attente')).toHaveAttribute('data-nombre', '0', { timeout: DELAI_SYNCHRO_MS });
      await expect(a.page.getByTestId('refus'), 'aucun refus du serveur').toHaveCount(0);
      await dates(a.page, '2027-05-18', DELAI_LOCAL_MS);

      await a.page.getByRole('button', { name: 'Annuler cet arrachage' }).click();
      await dates(a.page, '', DELAI_LOCAL_MS);
      await dates(b.page, '', DELAI_SYNCHRO_MS);
      await expect(a.page.getByTestId('refus')).toHaveCount(0);
    } finally {
      await a.contexte.close();
      await b.contexte.close();
    }
  });
});
