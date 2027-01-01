import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeSerie, VARIETE, ZONE } from '../src/ecrans/serie/test/ferme-serie.ts';

/**
 * T105 — l'écran Dicter au format iPhone, clair et sombre, sur la ferme du plan : accord, micro (faux,
 * dans la page), planche à cocher, planche occupée et première semaine libre. La route /api est simulée
 * dans le navigateur. `CAPTURES=1` écrit les images de docs/suivi/.
 */
test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, actionTimeout: 15_000 });

const DOSSIER_CAPTURES = new URL('../../../docs/suivi/', import.meta.url).pathname;
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const JOUR = '2027-04-07';

async function capture(page: Page, nom: string): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nom} : pas de défilement horizontal`).toBeLessThanOrEqual(393);
  if (process.env.CAPTURES !== '1') return;
  mkdirSync(DOSSIER_CAPTURES, { recursive: true });
  await page.screenshot({ path: `${DOSSIER_CAPTURES}T105-${nom}.png` });
}

const commun = { date: JOUR, quantite: null, unite: null, tache: null };
const ACTIONS = [
  { ...commun, type: 'planter', dit: { espece: 'batavia', variete: 'grenobloise', zone: 'Tunnel 2' }, especeId: ESPECE.batavia, varieteId: VARIETE.grenobloise, emplacementIds: [EMPLACEMENT.t2p03], temps: 'passe', problemes: [] },
  { ...commun, type: 'planter', dit: { espece: 'batavia', variete: null, zone: 'C3' }, especeId: ESPECE.batavia, varieteId: null, emplacementIds: [], temps: null, problemes: ['rangs_sans_planche'] },
];

for (const theme of ['clair', 'sombre'] as const) {
  test(`T105 : dicter au téléphone, thème ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
    await page.clock.setFixedTime(new Date(`${JOUR}T08:00:00Z`));
    await page.addInitScript(() => {
      class FauxMicro {
        onresult: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        start(): void {
          setTimeout(() => {
            this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'Planté batavia grenobloise planche 3 du tunnel 2, et planter batavia en C3 rangs 1 et 2' }], { isFinal: true })] });
          }, 50);
        }
        stop(): void {
          this.onend?.();
        }
        abort(): void {
          this.onend = null;
        }
      }
      Object.assign(window, { SpeechRecognition: FauxMicro, webkitSpeechRecognition: FauxMicro });
    });
    await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions: ACTIONS } }));
    await page.goto('/diagnostic/amorcer.html?jeu=serie');
    await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
    const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
    await page.evaluate(([cle, valeur]) => {
      localStorage.setItem(cle ?? '', valeur ?? '');
    }, [CLE_SESSION, JSON.stringify(session)]);
    await page.goto('/');
    await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
    await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
    await expect(page.getByTestId('accord-dictee')).toBeVisible();
    await capture(page, `accord-${theme}`);
    await page.getByRole('button', { name: 'J’accepte' }).click();

    const parler = page.getByRole('button', { name: 'Parler' });
    expect((await parler.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(120);
    await capture(page, `micro-${theme}`);
    await parler.click();
    await expect(page.getByRole('textbox', { name: 'Votre phrase' })).toHaveValue(/tunnel 2/);
    await capture(page, `ecoute-${theme}`);
    await page.getByRole('button', { name: 'Arrêter' }).click();
    await page.getByRole('button', { name: 'Envoyer' }).click();

    const [occupee, aCocher] = [page.getByTestId('ligne-dictee').first(), page.getByTestId('ligne-dictee').last()];
    await expect(occupee).toHaveAttribute('data-alertes', /conflit/);
    await expect(aCocher).toHaveAttribute('data-problemes', 'rangs_sans_planche fait_a_preciser');
    await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
    await capture(page, `corriger-${theme}`);
    await aCocher.scrollIntoViewIfNeeded();
    await expect(aCocher.getByLabel('Zone')).toHaveValue(ZONE.c3);
    await aCocher.getByRole('checkbox', { name: 'C3 C3-P01' }).check();
    await expect(aCocher).toHaveAttribute('data-problemes', 'fait_a_preciser');
    await aCocher.evaluate((e) => {
      e.scrollIntoView({ block: 'start' });
    });
    await capture(page, `coche-${theme}`);
    await aCocher.getByRole('button', { name: 'C’est fait' }).click();
    await expect(aCocher).toHaveAttribute('data-problemes', '');
    await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Valider' })).toHaveText('Valider les 2 lignes');
    // Du haut de la liste, la seconde ligne est cachée : c'est dit à côté de « Valider ».
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect(page.getByTestId('hors-ecran')).toBeVisible();
    await capture(page, `valider-${theme}`);
  });
}
