import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { fermeDuJour, SERIE } from '../src/ecrans/aujourdhui/test/ferme-du-jour.ts';
import { UTILISATEUR_GRANDE } from '../src/ecrans/aujourdhui/test/grande-ferme.ts';
import { CACHE_CATALOGUE_EPHY, URL_CATALOGUE_EPHY } from '../src/ecrans/ferme/phyto/catalogue.ts';
import { PRODUITS_DU_JEU, produitDuJeu } from '../src/ecrans/ferme/phyto/test/jeu-stock.ts';
import { decrireSerie, jugerSerie, ralentirCpu, REPETITIONS_MESURE, repeterMesure } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : ce fichier juge une durée.
suivreTemoin();

/**
 * T195 — le stock de produits au téléphone, hors ligne, sur le build de production : suivre, acheter, traiter, compter,
 * annuler. Puis la liste des produits de la grande ferme, qui s'ouvre aussi vite avec un stock et des années de
 * traitements que sans. Produits et ferme fictifs.
 */
test.use({ actionTimeout: 15_000 });

const deux = (n: number): string => String(n).padStart(2, '0');
const jourLocal = (d: Date): string => `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
const onglet = (page: Page, l: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: l });

async function preparer(page: Page, context: BrowserContext, jeu: string, utilisateurId: string): Promise<void> {
  await page.goto(`/diagnostic/amorcer.html?${jeu}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 240_000 });
  expect(await page.evaluate(() => (window as unknown as { __amorcage?: { erreur?: string } }).__amorcage?.erreur)).toBeUndefined();
  const session = { utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await page.evaluate(async ([cache, url]) => {
    await (await caches.open(cache ?? '')).add(url ?? '');
  }, [CACHE_CATALOGUE_EPHY, URL_CATALOGUE_EPHY]);
  await context.setOffline(true);
}

/** Dans le dialogue du dessus : rien ne déborde, champs de 16 px, touches de 44 px. */
async function jugerEcran(page: Page): Promise<void> {
  const dialogue = page.getByRole('dialog').last();
  expect(await dialogue.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  const defauts = await dialogue.evaluate((d) => {
    const visibles = [...d.querySelectorAll<HTMLElement>('button, select, summary, input:not([type="checkbox"]):not([type="radio"])')].filter((e) => e.getBoundingClientRect().height > 0);
    return visibles
      .filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44 || (/^(INPUT|SELECT)$/.test(e.tagName) && Number.parseFloat(getComputedStyle(e).fontSize) < 16))
      .map((e) => `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent}`);
  });
  expect(defauts).toEqual([]);
}

test('hors ligne, à 360 px, en sombre : suivre, acheter, traiter, compter, annuler', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const date = jourLocal(new Date());
  await preparer(page, context, `jeu=aujourdhui&date=${date}&phyto=1`, fermeDuJour(date).utilisateurId);
  const nom = 'Bouillie d’essai';
  const reste = page.locator(`[data-testid="stock-produit"][data-produit="${produitDuJeu(0)}"]`);
  const ouvrirProduits = async () => {
    await onglet(page, 'Ferme').click();
    await page.getByRole('button', { name: /Produits phyto/ }).click();
  };

  await ouvrirProduits();
  await expect(page.getByRole('button', { name: `Acheter ${nom}` })).toHaveCount(0);
  await page.getByRole('button', { name: 'Suivre mon stock' }).tap();
  await page.getByRole('button', { name: `Acheter ${nom}` }).tap();
  const achat = page.getByRole('dialog', { name: `Acheter ${nom}` });
  await jugerEcran(page);
  await achat.getByLabel('Quantité').fill('5');
  await achat.getByLabel('Unité').selectOption('L');
  await expect(achat.getByTestId('quantite-lue')).toHaveText('À enregistrer : 5 L');
  await jugerEcran(page);
  await achat.getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(reste).toHaveText(/Reste 5 L/);
  await jugerEcran(page);
  await page.getByRole('dialog', { name: 'Produits phyto' }).getByRole('button', { name: 'Fermer' }).tap();

  await onglet(page, 'Aujourd').click();
  await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
  const traitement = page.getByRole('dialog', { name: 'Traitement' });
  await traitement.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`).tap();
  await expect(traitement.getByLabel('Produit').locator('optgroup').first()).toHaveAttribute('label', 'En stock');
  await traitement.getByLabel('Produit').selectOption(produitDuJeu(0));
  await traitement.getByLabel('Dose', { exact: true }).fill('16');
  await traitement.getByLabel('Surface traitée (m²)').fill('300');
  await expect(traitement.getByTestId('stock-apres')).toHaveText('Reste après traitement : 4,52 L');
  await jugerEcran(page);
  await traitement.getByLabel('Cible').fill('mildiou');
  await traitement.getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(traitement).toContainText('Récolte autorisée le');
  await traitement.getByRole('button', { name: 'Fermer' }).first().tap();

  await ouvrirProduits();
  await expect(reste).toHaveText(/Reste 4,52 L/);
  await page.getByRole('button', { name: `Compter ${nom}` }).tap();
  await jugerEcran(page);
  await page.getByRole('dialog', { name: `Compter ${nom}` }).getByLabel('Quantité comptée').fill('4');
  await page.getByRole('dialog', { name: `Compter ${nom}` }).getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(reste).toHaveText(/Reste 4 L compté le \d\d\/\d\d$/);
  await page.getByRole('button', { name: `Historique ${nom}` }).tap();
  const historique = page.getByRole('dialog', { name: `Historique ${nom}` });
  await jugerEcran(page);
  await historique.getByRole('button', { name: /^Annuler compté/ }).tap();
  await expect(historique.getByTestId('mouvement-produit')).toHaveCount(3);
  await expect(historique.getByTestId('annonce-annulation')).toContainText('Reste 4,52 L');
  await expect(historique.locator('[data-mouvement]:focus')).toContainText('annulé');
  await expect(reste).toHaveText(/Reste 4,52 L/);
});

/** Deux appuis du doigt, le second un peu à côté (gants), `ecart` ms après. */
async function doubleAppui(page: Page, cible: Locator, ecart: number): Promise<void> {
  await cible.scrollIntoViewIfNeeded();
  const b = await cible.boundingBox();
  if (b === null) throw new Error('bouton invisible');
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  const debut = Date.now();
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(Math.max(0, ecart - (Date.now() - debut)));
  await page.touchscreen.tap(x + 6, y + 10);
}

test('double appui, à 130 et 250 ms : un seul achat annulé, rien d’ouvert, rien d’archivé', async ({ page, context }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 740 });
  const date = jourLocal(new Date());
  await preparer(page, context, `jeu=aujourdhui&date=${date}&phyto=1`, fermeDuJour(date).utilisateurId);
  await onglet(page, 'Ferme').click();
  await page.getByRole('button', { name: /Produits phyto/ }).click();
  await page.getByRole('button', { name: 'Suivre mon stock' }).tap();
  for (const [k, ecart] of [130, 250].entries()) {
    const produit = page.locator(`[data-testid="produit-phyto"][data-produit="${produitDuJeu(k)}"]`);
    const dialogues = page.getByRole('dialog');
    for (const litres of ['1', '3', '2', '5']) {
      await page.waitForTimeout(800);
      await produit.getByRole('button', { name: /^Acheter/ }).tap();
      const achat = page.getByRole('dialog', { name: /^Acheter/ });
      await achat.getByLabel('Quantité').fill(litres);
      await achat.getByLabel('Unité').selectOption('L');
      await doubleAppui(page, achat.getByRole('button', { name: 'Enregistrer' }), ecart);
      await page.waitForTimeout(500);
      await expect(dialogues, `après « Enregistrer », ${String(ecart)} ms`).toHaveCount(1);
    }
    await expect(produit.getByTestId('stock-produit')).toHaveText(/Reste 11 L/);

    await page.waitForTimeout(800);
    await doubleAppui(page, produit.getByRole('button', { name: /^Historique/ }), ecart);
    const historique = page.getByRole('dialog', { name: /^Historique/ });
    const lignes = historique.locator('li[data-testid="mouvement-produit"]');
    await page.waitForTimeout(800);
    const places = () => lignes.evaluateAll((l) => l.map((e) => [e.querySelector('strong')?.textContent, Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().height)]));
    await lignes.nth(1).scrollIntoViewIfNeeded();
    const avant = await places();
    expect(avant.map(([t]) => t)).toEqual(['Achat 5 L', 'Achat 2 L', 'Achat 3 L', 'Achat 1 L']);
    const annulees = historique.locator('li[data-annule="oui"] strong');
    const annuler = (litres: string) => historique.getByRole('button', { name: new RegExp(`^Annuler achat .* ${litres} L$`) });
    await doubleAppui(page, annuler('5'), ecart);
    await doubleAppui(page, annuler('2'), ecart);
    await page.waitForTimeout(800);
    await expect(annulees).toHaveText(['Achat 5 L', 'Achat 2 L']);
    await expect(produit.getByTestId('stock-produit')).toHaveText(/Reste 4 L/);
    await expect(historique.getByTestId('annonce-annulation')).toContainText('Reste 4 L');
    expect(await places()).toEqual(avant);
    await jugerEcran(page);

    // Voulus : deux mouvements différents, aussi vite que le doigt va.
    await annuler('3').tap();
    await annuler('1').tap();
    await expect(annulees).toHaveCount(4);
    expect(await places()).toEqual(avant);
    await page.waitForTimeout(800);
    await historique.getByRole('button', { name: 'Fermer' }).tap();

    // « Archiver » : le second appui ne confirme pas.
    await page.waitForTimeout(800);
    await produit.getByRole('button', { name: /^Acheter/ }).tap();
    await page.getByRole('dialog', { name: /^Acheter/ }).getByLabel('Quantité').fill('5');
    await page.getByRole('dialog', { name: /^Acheter/ }).getByLabel('Unité').selectOption('L');
    await page.getByRole('dialog', { name: /^Acheter/ }).getByRole('button', { name: 'Enregistrer' }).tap();
    await expect(produit.getByTestId('stock-produit')).toHaveText(/Reste 5 L/);
    await page.waitForTimeout(800);
    await produit.getByRole('button', { name: /^Modifier/ }).tap();
    const fiche = page.getByRole('dialog', { name: 'Modifier le produit' });
    await page.waitForTimeout(800);
    await doubleAppui(page, fiche.getByRole('button', { name: 'Archiver le produit' }), ecart);
    await page.waitForTimeout(800);
    await expect(fiche.getByRole('button', { name: 'Archiver quand même' })).toBeVisible();
    await fiche.getByRole('button', { name: 'Fermer' }).tap();
    await expect(dialogues).toHaveCount(1);
    await expect(produit).toBeVisible();
  }
});

/** Du tap sur « Produits phyto » à la liste entière, puis au reste de chaque produit suivi, CPU ×4. */
const BUDGET_LISTE_MS = 300;
const TRAITEMENTS = 5_000;

for (const stock of [0, 1])
  test(`grande ferme, ${String(TRAITEMENTS)} traitements, ${stock === 1 ? 'stock suivi' : 'sans stock'} : ouvrir la liste des produits`, async ({ page, context }) => {
    test.setTimeout(600_000);
    await preparer(page, context, `jeu=aujourdhui-grande-ferme&date=${jourLocal(new Date())}&phyto=1&traitements=${String(TRAITEMENTS)}&stock=${String(stock)}`, UTILISATEUR_GRANDE);
    await ralentirCpu(page);
    await onglet(page, 'Ferme').click();
    const ligne = page.getByRole('button', { name: /Produits phyto/ });
    const restes: number[] = [];
    const serie = await repeterMesure(REPETITIONS_MESURE, async () => {
      await page.waitForTimeout(2_000);
      await page.evaluate((attendus) => {
        const f = window as unknown as { __tap?: number; __liste?: number | undefined; __reste?: number | undefined };
        f.__liste = undefined;
        f.__reste = undefined;
        document.addEventListener('pointerdown', () => { f.__tap = performance.now(); }, { capture: true, once: true });
        new MutationObserver((_, o) => {
          const la = (s: string) => document.querySelectorAll(s).length;
          if (f.__liste === undefined && la('[data-testid="produit-phyto"]') === attendus) requestAnimationFrame(() => setTimeout(() => { f.__liste = performance.now(); }, 0));
          if (la('[data-testid="stock-produit"]') === 0) return;
          o.disconnect();
          requestAnimationFrame(() => setTimeout(() => { f.__reste = performance.now(); }, 0));
        }).observe(document.body, { subtree: true, childList: true });
      }, PRODUITS_DU_JEU);
      await ligne.tap();
      await page.waitForFunction((avecStock) => {
        const f = window as unknown as { __liste?: number; __reste?: number };
        return f.__liste !== undefined && (!avecStock || f.__reste !== undefined);
      }, stock === 1, { timeout: 60_000 });
      const t = await page.evaluate(() => {
        const f = window as unknown as { __tap: number; __liste: number; __reste?: number };
        return { liste: f.__liste - f.__tap, reste: (f.__reste ?? Number.NaN) - f.__tap };
      });
      restes.push(Math.round(t.reste));
      await page.getByRole('dialog', { name: 'Produits phyto' }).getByRole('button', { name: 'Fermer' }).click();
      return t.liste;
    });
    console.log(decrireSerie(`grande ferme, liste des produits${stock === 1 ? ' avec stock' : ''}`, serie, BUDGET_LISTE_MS), stock === 1 ? `restes affichés : ${restes.join(', ')} ms` : '');
    expect(jugerSerie(serie, BUDGET_LISTE_MS).raisons).toEqual([]);
  });

/** Du tap sur la culture à la liste « Produit » rangée par stock et par usage e-phy ; puis une lettre tapée, redessinée. */
const BUDGET_FRAPPE_MS = 100;
const CULTURES_COCHEES = 30;

test(`grande ferme, ${String(PRODUITS_DU_JEU)} produits aux vrais N° AMM : liste « Produit » rangée, puis frappe avec ${String(CULTURES_COCHEES)} cultures cochées`, async ({ page, context }) => {
  test.setTimeout(600_000);
  await preparer(page, context, `jeu=aujourdhui-grande-ferme&date=${jourLocal(new Date())}&phyto=1&traitements=${String(TRAITEMENTS)}&stock=1&amm=1`, UTILISATEUR_GRANDE);
  await ralentirCpu(page);
  const traitement = page.getByRole('dialog', { name: 'Traitement' });
  const groupes = traitement.getByLabel('Produit').locator('optgroup');
  const ouvrirFormulaire = async () => {
    await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
    const carte = traitement.getByTestId('choix-traitement').first();
    await expect(carte).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(3_000);
    await page.evaluate(() => {
      const f = window as unknown as { __tap?: number; __range?: number | undefined };
      f.__range = undefined;
      document.addEventListener('pointerdown', () => { f.__tap = performance.now(); }, { capture: true, once: true });
      new MutationObserver((_, o) => {
        if (document.querySelector('optgroup') === null) return;
        o.disconnect();
        requestAnimationFrame(() => setTimeout(() => { f.__range = performance.now(); }, 0));
      }).observe(document.body, { subtree: true, childList: true });
    });
    await carte.tap();
    await page.waitForFunction(() => (window as unknown as { __range?: number }).__range !== undefined, undefined, { timeout: 60_000 });
    return page.evaluate(() => {
      const f = window as unknown as { __tap: number; __range: number };
      return f.__range - f.__tap;
    });
  };
  const ouvertures = await repeterMesure(REPETITIONS_MESURE, async () => {
    const t = await ouvrirFormulaire();
    await traitement.getByRole('button', { name: 'Fermer' }).first().tap();
    return t;
  });
  await ouvrirFormulaire();
  await expect(groupes.filter({ hasText: 'sans usage' })).not.toHaveCount(0);
  const cases = traitement.getByRole('group', { name: 'Cultures traitées' }).locator('input[type="checkbox"]');
  for (let k = 0, cochees = 1; cochees < CULTURES_COCHEES; k++) {
    if (await cases.nth(k).isChecked()) continue;
    await cases.nth(k).check();
    cochees++;
  }
  await traitement.getByLabel('Produit').selectOption(produitDuJeu(1));
  await traitement.getByLabel('Dose', { exact: true }).fill('1');
  const cible = traitement.getByLabel('Cible');
  await cible.focus();
  const frappes = await repeterMesure(REPETITIONS_MESURE, async () => {
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const f = window as unknown as { __frappe?: number | undefined };
      f.__frappe = undefined;
      document.addEventListener('beforeinput', () => {
        const debut = performance.now();
        requestAnimationFrame(() => setTimeout(() => { f.__frappe = performance.now() - debut; }, 0));
      }, { capture: true, once: true });
    });
    await page.keyboard.type('a');
    await page.waitForFunction(() => (window as unknown as { __frappe?: number }).__frappe !== undefined);
    return page.evaluate(() => (window as unknown as { __frappe: number }).__frappe);
  });
  console.log(decrireSerie('grande ferme, liste « Produit » rangée', ouvertures, BUDGET_LISTE_MS));
  console.log(decrireSerie(`une lettre, ${String(CULTURES_COCHEES)} cultures cochées`, frappes, BUDGET_FRAPPE_MS));
  expect(jugerSerie(ouvertures, BUDGET_LISTE_MS).raisons).toEqual([]);
  expect(jugerSerie(frappes, BUDGET_FRAPPE_MS).raisons).toEqual([]);
});
