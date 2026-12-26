import { expect, test, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { EMPLACEMENT, ESPECE, fermeDuJour, SERIE } from '../src/ecrans/aujourdhui/test/ferme-du-jour.ts';
import { ralentirCpu, surveillerCsp } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

suivreTemoin();

/**
 * T162 — au téléphone, hors ligne, sur le build de production : une quantité étonnante demande
 * confirmation au pavé ; « Corriger » garde le pavé, « Oui, c’est ça » écrit. Cibles d'au moins
 * 56 px et contraste AA ; à 360 px, pas de défilement horizontal. Captures facultatives :
 * T162_CAPTURES=<dossier>.
 */
const CIBLE_MIN_PX = 56;
const DELAI_AMORCAGE_MS = 60_000;
const CAPTURES = process.env.T162_CAPTURES;

test.use({ actionTimeout: 15_000 });

function jourLocal(d: Date): string {
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

const capture = async (page: Page, nom: string) => {
  if (CAPTURES !== undefined) await page.screenshot({ path: `${CAPTURES}/T162-${nom}.png`, scale: 'css' });
};

/**
 * Commandes de saisie visibles (écran, récolte, bandeau, dialogues) : taille de la cible
 * (le <label> d'un radio natif) et contraste de leur texte sur leur fond effectif.
 */
async function verifierCommandes(page: Page, ou: string): Promise<void> {
  const mesures = await page.evaluate(() => {
    const selecteur = ['button', '[role="button"]', '[role="radio"]', 'input'].map((s) => `:is([data-testid="aujourdhui"], [role="dialog"], [data-testid="saisie-annulable"]) ${s}`).join(', ');
    const lin = (c: number) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const lum = (rgb: number[]) => 0.2126 * lin(rgb[0] ?? 0) + 0.7152 * lin(rgb[1] ?? 0) + 0.0722 * lin(rgb[2] ?? 0);
    const lire = (s: string): number[] | null => {
      const m = /rgba?\(([^)]+)\)/.exec(s);
      if (m === null) return null;
      const p = (m[1] ?? '').split(/[ ,/]+/).filter((x) => x !== '').map(Number);
      if (p.length === 4 && p[3] === 0) return null;
      return p.slice(0, 3);
    };
    const fond = (el: Element | null): number[] => {
      for (let e = el; e !== null; e = e.parentElement) {
        const c = lire(getComputedStyle(e).backgroundColor);
        if (c !== null) return c;
      }
      return [255, 255, 255];
    };
    return [...document.querySelectorAll<HTMLElement>(selecteur)]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (r.width > 0 && r.height > 0) || (el instanceof HTMLInputElement && el.closest('label') !== null);
      })
      .map((el) => {
        const cible = el instanceof HTMLInputElement ? (el.closest('label') ?? el) : el;
        const r = cible.getBoundingClientRect();
        const s = getComputedStyle(cible);
        const texte = cible.textContent.trim();
        const couleur = lire(s.color) ?? [0, 0, 0];
        const arriere = fond(cible);
        const [a, b] = [lum(couleur), lum(arriere)];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const taille = parseFloat(s.fontSize);
        const grand = taille >= 24 || (taille >= 18.66 && Number(s.fontWeight) >= 700);
        return {
          nom: el.getAttribute('aria-label') ?? (texte === '' ? el.outerHTML.slice(0, 60) : texte),
          largeur: r.width,
          hauteur: r.height,
          aTexte: texte !== '',
          ratio,
          seuil: grand ? 3 : 4.5,
        };
      });
  });
  expect(mesures.length, `${ou} : des commandes à mesurer`).toBeGreaterThan(0);
  for (const m of mesures) {
    expect(m.largeur, `${ou} : largeur de « ${m.nom} »`).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
    expect(m.hauteur, `${ou} : hauteur de « ${m.nom} »`).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
    if (m.aTexte) expect(m.ratio, `${ou} : contraste de « ${m.nom} »`).toBeGreaterThanOrEqual(m.seuil);
  }
}

test('quantité étonnante hors ligne : question, « Corriger », « Oui, c’est ça »', async ({ page, context }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 120_000);
  const aujourdhui = jourLocal(new Date());
  const ferme = fermeDuJour(aujourdhui);
  await page.goto(`/diagnostic/amorcer.html?jeu=aujourdhui&date=${aujourdhui}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  const violations = await surveillerCsp(page);
  await page.goto('/');
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: ferme.utilisateurId, email: 'essai@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const ecran = page.getByTestId('aujourdhui');
  await expect(ecran).toBeVisible({ timeout: 30_000 });

  await context.setOffline(true);
  await ralentirCpu(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.reload();
  await expect(page.getByTestId('tache').first()).toBeVisible({ timeout: 15_000 });

  await ecran.getByRole('button', { name: /^Noter une récolte/ }).click();
  const d = page.getByRole('dialog', { name: /^Récolte/ });
  // La tomate de la ferme du jour : pas de rendement, 8 kg au plus : question au-delà de 80 kg.
  await d.locator(`[data-testid="choix-recolte"][data-cible="${SERIE.tomate}"]`).click();
  await expect(d).toHaveAttribute('data-quantite', 'lue');
  await d.getByRole('button', { name: '8', exact: true }).click();
  await d.getByRole('button', { name: '1', exact: true }).click();
  await d.getByRole('button', { name: 'Valider 81 kg' }).click();
  const q = d.getByRole('alertdialog', { name: 'Quantité à confirmer' });
  await expect(q.getByTestId('quantite-etonnante')).toContainText('81 kg de tomate sur 30 m : c’est bien ça ?');
  await verifierCommandes(page, 'question sur la quantité');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await capture(page, '1-question');
  await q.getByRole('button', { name: 'Corriger' }).click();
  await expect(q).toHaveCount(0);
  await expect(d.getByTestId('quantite')).toHaveText('81');
  await d.getByRole('button', { name: '2', exact: true }).click();
  await d.getByRole('button', { name: 'Valider 812 kg' }).click();
  await q.getByRole('button', { name: 'Oui, c’est ça' }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId('saisie-annulable')).toContainText('812 kg');
  await expect(page.getByTestId('etat-synchro')).toHaveText('Hors ligne · 1 saisie en attente');

  expect(await violations()).toEqual([]);
});

test('à la voix : « Oui, c’est ça » et « Corriger » d’au moins 56 px', async ({ page }) => {
  test.setTimeout(DELAI_AMORCAGE_MS + 60_000);
  const aujourdhui = jourLocal(new Date());
  const ferme = fermeDuJour(aujourdhui);
  const jeton = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
  const action = { type: 'recolter', dit: { espece: 'tomate', variete: null, zone: null }, especeId: ESPECE.tomate, varieteId: null, emplacementIds: [EMPLACEMENT.t2p07], date: aujourdhui, temps: 'passe', quantite: 81, unite: 'kg', tache: null, problemes: [] };
  await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions: [action] } }));
  await page.goto(`/diagnostic/amorcer.html?jeu=aujourdhui&date=${aujourdhui}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage, undefined, { timeout: DELAI_AMORCAGE_MS });
  await page.evaluate(
    ([cle, valeur]) => {
      localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify({ utilisateurId: ferme.utilisateurId, email: 'essai@ferme.fr', jetonAcces: jeton, jetonRenouvellement: 'r'.repeat(43) })] as const,
  );
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('récolté 81 kilos de tomates en T2-P07');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const ligne = page.getByTestId('ligne-dictee');
  await expect(ligne.getByTestId('quantite-etonnante')).toContainText('81 kg de tomate');
  for (const nom of ['Oui, c’est ça', 'Corriger']) {
    const boite = await ligne.getByRole('button', { name: nom }).boundingBox();
    expect(boite?.height ?? 0, nom).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
    expect(boite?.width ?? 0, nom).toBeGreaterThanOrEqual(CIBLE_MIN_PX);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
