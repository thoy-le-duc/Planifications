import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { fermeDuJour, SERIE } from '../src/ecrans/aujourdhui/test/ferme-du-jour.ts';
import { UTILISATEUR_GRANDE } from '../src/ecrans/aujourdhui/test/grande-ferme.ts';
import { decrireSerie, jugerSerie, ralentirCpu, REPETITIONS_MESURE, repeterMesure } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : ce fichier juge une durée.
suivreTemoin();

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

/** Amorce le jeu, saisit un produit à la main, puis coupe le réseau une fois le service worker en place. */
async function preparerHorsLigne(page: Page, context: BrowserContext, jeu: string, date: string, utilisateurId: string): Promise<void> {
  await page.goto(`/diagnostic/amorcer.html?jeu=${jeu}&date=${date}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 240_000 });
  const session = { utilisateurId, email: 'e2e@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) };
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
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  await context.setOffline(true);
}

/**
 * T185 — hors ligne, au téléphone : « Hier » en haut de la liste, la culture cherchée par sa planche, le traitement
 * daté d'hier avec son délai compté d'hier.
 */
test('traiter à la date d’hier, hors ligne : « Hier », chercher la planche, enregistrer', async ({ page, context }) => {
  test.setTimeout(150_000);
  const date = jourLocal(new Date(Date.now() - 75 * 86_400_000));
  const hier = jourLocal(new Date(Date.now() - 86_400_000));
  const autorisee = jourLocal(new Date(Date.now() + 4 * 86_400_000));
  await preparerHorsLigne(page, context, 'aujourdhui', date, fermeDuJour(date).utilisateurId);

  await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
  const dialogue = page.getByRole('dialog', { name: 'Traitement' });
  const jour = dialogue.getByTestId('jour-traitement');
  await expect(jour.getByRole('button', { name: 'Aujourd’hui' })).toHaveAttribute('aria-pressed', 'true');
  await jour.getByRole('button', { name: 'Hier' }).tap();
  await expect(jour.getByRole('button', { name: 'Hier' })).toHaveAttribute('aria-pressed', 'true');
  // Au doigt, parfois avec des gants : des cibles d'au moins 56 px.
  for (const nom of ['Aujourd’hui', 'Hier']) expect((await jour.getByRole('button', { name: nom }).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
  const recherche = dialogue.getByRole('searchbox', { name: 'Chercher une culture ou une planche' });
  expect((await recherche.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
  await recherche.fill('t2p07');
  const carte = dialogue.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await expect(carte).toContainText('T2-P07');
  await carte.tap();
  await expect(dialogue.getByLabel('Date', { exact: true })).toHaveValue(hier);
  await dialogue.getByLabel('Produit').selectOption({ label: 'Soufre test' });
  await dialogue.getByLabel('Dose', { exact: true }).fill('2');
  await dialogue.getByLabel('Cible').fill('mildiou');
  await dialogue.getByRole('button', { name: 'Enregistrer' }).tap();
  await expect(dialogue).toContainText(`Récolte autorisée le ${autorisee.slice(8)}/${autorisee.slice(5, 7)}`);
});

/**
 * T185 — la planche à la fin passée se lit après les premières cartes : elle s'ajoute dans la carte déjà là, sans
 * changer sa hauteur ni déplacer une carte sous le doigt. Mesuré à chaque changement de la page (téléphone étroit compris).
 */
for (const largeur of [412, 320])
  test(`planche lue après coup, à ${String(largeur)} px : les cartes gardent leur hauteur et leur place`, async ({ page, context }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: largeur, height: 800 });
    const date = jourLocal(new Date());
    await preparerHorsLigne(page, context, 'aujourdhui&tardive=1', date, fermeDuJour(date).utilisateurId);
    await page.evaluate((tomate) => {
      const releves: { readonly texte: string; readonly cartes: Record<string, readonly [number, number]> }[] = [];
      (window as unknown as { __releves: typeof releves }).__releves = releves;
      new MutationObserver(() => {
        const cartes = [...document.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]')];
        if (cartes.length === 0) return;
        const texte = cartes.find((c) => c.dataset.cible === tomate)?.textContent ?? '';
        releves.push({ texte, cartes: Object.fromEntries(cartes.map((c) => [c.dataset.cible ?? '', [c.getBoundingClientRect().top, c.getBoundingClientRect().height] as const])) });
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    }, SERIE.tomate);
    await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
    const carte = page.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
    await expect(carte).toContainText('T2-P05 · T2-P07');
    const releves = await page.evaluate(() => (window as unknown as { __releves: { texte: string; cartes: Record<string, [number, number]> }[] }).__releves);
    const [premier] = releves;
    if (premier === undefined) throw new Error('aucun relevé');
    // La première image de la liste n'avait pas encore la planche : c'est bien le passage de l'une à l'autre qu'on mesure.
    expect(premier.texte).toContain('T2-P07');
    expect(premier.texte).not.toContain('T2-P05');
    expect(Object.keys(premier.cartes).length).toBeGreaterThan(2);
    for (const r of releves) for (const [cible, place] of Object.entries(premier.cartes)) expect(r.cartes[cible]).toEqual(place);
  });

/**
 * T185 — « l'ouverture de la saisie sur la grande ferme ne ralentit pas » : du tap sur « Traitement » à la première
 * carte, CPU ×4, hors ligne, base rouverte à chaque fois, médiane de 5. Mesurée avant T185 à 658 ms (603 à 817) sur la
 * machine du testeur ; borne à 1 s, plus haute valeur sous 1,5 fois.
 */
const BUDGET_OUVERTURE_MS = 1_000;

test('grande ferme : du tap sur « Traitement » à la première carte', async ({ page, context }) => {
  test.setTimeout(600_000);
  await preparerHorsLigne(page, context, 'aujourdhui-grande-ferme', jourLocal(new Date()), UTILISATEUR_GRANDE);
  await ralentirCpu(page);
  const serie = await repeterMesure(REPETITIONS_MESURE, async () => {
    await page.reload();
    await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
    const bouton = page.getByRole('button', { name: 'Traitement', exact: true });
    await expect(bouton).toBeEnabled({ timeout: 60_000 });
    // La journée relue est arrivée et l'écran est au repos.
    await page.waitForTimeout(8_000);
    await page.evaluate(() => {
      const f = window as unknown as { __tap?: number; __carte?: number };
      document.addEventListener('pointerdown', () => { f.__tap = performance.now(); }, { capture: true, once: true });
      new MutationObserver((_, o) => {
        if (document.querySelector('[data-testid="choix-traitement"]') === null) return;
        o.disconnect();
        requestAnimationFrame(() => setTimeout(() => { f.__carte = performance.now(); }, 0));
      }).observe(document.body, { subtree: true, childList: true });
    });
    await bouton.tap();
    await page.waitForFunction(() => (window as unknown as { __carte?: number }).__carte !== undefined, undefined, { timeout: 60_000 });
    return page.evaluate(() => {
      const f = window as unknown as { __tap?: number; __carte?: number };
      return (f.__carte ?? Number.NaN) - (f.__tap ?? Number.NaN);
    });
  });
  console.log(decrireSerie('grande ferme, ouverture de la saisie d’un traitement', serie, BUDGET_OUVERTURE_MS));
  expect(jugerSerie(serie, BUDGET_OUVERTURE_MS).raisons).toEqual([]);
});

/**
 * T188 — sous 16 px, un iPhone zoome à l'ouverture d'un champ : jugé sur la taille calculée par le navigateur, à chaque
 * étape de la saisie (le jour et la recherche, puis le formulaire). Rien ne déborde, et le jour garde 44 px au moins.
 */
for (const largeur of [412, 320])
  test(`saisie d’un traitement à ${String(largeur)} px : aucun champ écrit sous 16 px`, async ({ page, context }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: largeur, height: 800 });
    const date = jourLocal(new Date(Date.now() - 75 * 86_400_000));
    await preparerHorsLigne(page, context, 'aujourdhui', date, fermeDuJour(date).utilisateurId);
    await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
    const dialogue = page.getByRole('dialog', { name: 'Traitement' });
    const champsTropPetits = () =>
      dialogue.evaluate((d) =>
        [...d.querySelectorAll<HTMLElement>('input:not([type="checkbox"]):not([type="radio"]), select, textarea')]
          .map((c) => ({ champ: c.getAttribute('aria-label') ?? c.id, taille: Number.parseFloat(getComputedStyle(c).fontSize) }))
          .filter((c) => !(c.taille >= 16)),
      );
    const carte = dialogue.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
    await expect(carte).toBeVisible();
    const autreJour = dialogue.getByLabel('Autre jour');
    expect((await autreJour.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await champsTropPetits()).toEqual([]);
    await carte.tap();
    await expect(dialogue.getByLabel('Produit')).toBeVisible();
    expect(await champsTropPetits()).toEqual([]);
    expect(await dialogue.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  });

/** T196 — « À verser » au téléphone étroit, hors ligne : lisible, champs de 16 px, rien ne déborde. */
test('à verser, à 360 px, hors ligne : quantité, cuves, champs d’au moins 16 px et 44 px', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 360, height: 740 });
  const date = jourLocal(new Date(Date.now() - 75 * 86_400_000));
  await preparerHorsLigne(page, context, 'aujourdhui', date, fermeDuJour(date).utilisateurId);
  await page.getByRole('button', { name: 'Traitement', exact: true }).tap();
  const dialogue = page.getByRole('dialog', { name: 'Traitement' });
  await dialogue.locator(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`).tap();
  await dialogue.getByLabel('Produit').selectOption({ label: 'Soufre test' });
  await dialogue.getByLabel('Dose', { exact: true }).fill('16');
  await dialogue.getByLabel('Surface traitée (m²)').fill('300');
  const encart = dialogue.getByRole('region', { name: 'À verser' });
  await expect(encart).toContainText('480 mL');
  await encart.getByLabel('Volume de bouillie (L/ha)').fill('500');
  await encart.getByLabel('Cuve (L)').fill('10');
  await expect(encart).toContainText('320 mL pour 10 L');
  await expect(encart).toContainText('160 mL pour 5 L');
  for (const nom of ['Volume de bouillie (L/ha)', 'Cuve (L)']) {
    const champ = encart.getByLabel(nom);
    expect((await champ.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await champ.evaluate((c) => Number.parseFloat(getComputedStyle(c).fontSize))).toBeGreaterThanOrEqual(16);
  }
  expect(await dialogue.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
});
