/**
 * T143d — au téléphone : une irrigation, un apport, un état de serre, une observation et un travail dans une seule
 * phrase ; ce qui manque est demandé, tout s'écrit hors ligne en une fois, l'état des serres le montre, « Annuler »
 * défait tout. La route /api est simulée. `CAPTURES=1` écrit les images de docs/suivi/.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { CLE_SESSION } from '../src/connexion/session.ts';
import { grandeFerme } from '../src/ecrans/aujourdhui/test/grande-ferme.ts';
import { EMPLACEMENT, ESPECE, fermeSerie, ZONE } from '../src/ecrans/serie/test/ferme-serie.ts';
import { ralentirCpu } from './outils.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

test.use({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, actionTimeout: 15_000 });
const JETON = ['{"alg":"RS256"}', '{"exp":4102444800}', 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const JOUR = '2027-04-05';
const PHRASE = 'Arrosé la 2, 20 minutes, mis 3 kilos de corne broyée tunnel 2 planche 3, fermé les portes du tunnel 2 à moitié et vu beaucoup de pucerons sur les fraises du tunnel 2';

async function capturer(page: Page, nom: string): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${nom} : pas de défilement horizontal`).toBeLessThanOrEqual(393);
  if (process.env.CAPTURES !== '1') return;
  const dossier = new URL('../../../docs/suivi/', import.meta.url).pathname;
  mkdirSync(dossier, { recursive: true });
  await page.screenshot({ path: `${dossier}${nom}.png` });
}

test('dicter le terrain : quatre saisies en une phrase, hors ligne, puis annuler', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.clock.setFixedTime(new Date(`${JOUR}T08:00:00Z`));
  const action = (type: string, mots: object, o: object = {}) => ({ type, dit: { espece: null, variete: null, zone: 'Tunnel 2' }, especeId: null, varieteId: null, emplacementIds: [], date: JOUR, quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [], mots: { produit: null, dose: null, doseUnite: null, surface: null, cible: null, operateur: null, ...mots }, ...o });
  const actions = [
    action('irriguer', { vanne: '2', duree: 20 }, { dit: { espece: null, variete: null, zone: null } }),
    action('fertiliser', { produit: 'corne broyée', dose: 3, doseUnite: 'kg' }, { emplacementIds: [EMPLACEMENT.t2p03], planchesNommees: true }),
    // Le modèle n'a pas compris l'état : il est lu dans la phrase.
    action('abri', { equipement: 'portes', actif: null }),
    action('observer', { nature: 'ravageur', gravite: 'forte' }, { dit: { espece: 'fraises', variete: null, zone: 'Tunnel 2' }, especeId: ESPECE.fraise, emplacementIds: [EMPLACEMENT.t2p01, EMPLACEMENT.t2p03] }),
  ];
  let envoye: { gestes?: readonly string[] } = {};
  await page.route('**/api/fermes/*/dictee', (route) => {
    envoye = route.request().postDataJSON() as typeof envoye;
    return route.fulfill({ json: { actions: envoye.gestes?.includes('terrain') === true ? actions : [] } });
  });
  await page.goto('/diagnostic/amorcer.html?jeu=serie');
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 60_000 });
  const session = { utilisateurId: fermeSerie().utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 60_000 });
  const onglet = (l: string) => page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: l });

  // Trois vannes et la liste de départ des engrais, par leurs écrans.
  await onglet('Ferme').click();
  await page.getByRole('button', { name: /Saisons, zones et planches/ }).click();
  await page.getByRole('button', { name: /^Vannes/ }).click();
  await page.getByLabel('Nombre de vannes').fill('3');
  await page.getByRole('button', { name: 'Ajouter les vannes' }).click();
  await expect(page.getByRole('button', { name: 'Modifier V3' })).toBeVisible();
  while ((await page.getByRole('dialog').count()) > 0) await page.getByRole('dialog').last().getByRole('button', { name: 'Fermer' }).first().click();
  await page.getByRole('button', { name: /Produits fertilisants/ }).click();
  await page.getByRole('button', { name: 'Ajouter la liste de départ' }).click();
  await expect(page.getByText('Corne broyée').first()).toBeVisible();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Fermer' }).first().click();

  await onglet('Dicter').click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill(PHRASE);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const lignes = page.getByTestId('ligne-dictee');
  await expect(lignes).toHaveCount(4);
  for (const [i, titre] of ['V2, 20 min', 'Corne broyée : 3 kg', 'Portes fermées, à moitié', 'Ravageur : Fraise'].entries()) {
    await expect(lignes.nth(i)).toHaveAttribute('data-problemes', '');
    await expect(lignes.nth(i)).toContainText(titre);
  }
  await capturer(page, 'T143d-quatre-saisies');

  // Hors ligne : tout se valide sur le téléphone.
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Valider' }).click();
  const bandeau = page.getByTestId('bandeau-dictee');
  await expect(bandeau).toContainText('V2, 20 min');
  await capturer(page, 'T143d-note');
  await bandeau.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByTestId('message-dictee')).toContainText('Annulé');
  await context.setOffline(false);

  // Une phrase incomplète : la durée et l'équipement se demandent, rien n'est deviné.
  actions.splice(0, 4, action('irriguer', { vanne: '3', duree: 30 }, { dit: { espece: null, variete: null, zone: null } }), action('abri', { equipement: null, actif: true }, { dit: { espece: null, variete: null, zone: 'Serre' } }));
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('Arrosé la 3 et ouvert les ouvrants de la serre');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(lignes.first()).toHaveAttribute('data-problemes', 'duree_manquante');
  await expect(lignes.nth(1)).toHaveAttribute('data-problemes', 'equipement_manquant');
  await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
  await capturer(page, 'T143d-a-completer');
  await lignes.first().getByLabel('Durée (min)').fill('15');
  await lignes.nth(1).getByLabel('Équipement').selectOption('ouvrants_lateraux');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(bandeau).toContainText('Ouvrants latéraux ouverts');

  // Le même état se lit dans « Serres », à Aujourd'hui.
  await onglet('Aujourd’hui').click();
  await page.getByRole('button', { name: 'Serres', exact: true }).click();
  await expect(page.locator(`[data-testid="equipement-abri"][data-zone="${ZONE.serre}"][data-equipement="ouvrants_lateraux"]`)).toHaveAttribute('data-etat', 'actif');
  // Annulé plus haut : les portes du tunnel n'ont pas d'état.
  await expect(page.locator(`[data-testid="equipement-abri"][data-zone="${ZONE.tunnel2}"][data-equipement="portes"]`)).toHaveAttribute('data-etat', 'inconnu');

  // « …, vu du botrytis » : la culture vient d'être dite, elle se propose d'un bouton, et rien ne se valide sans lui.
  const fraises = { dit: { espece: 'fraises', variete: null, zone: 'Tunnel 2' }, especeId: ESPECE.fraise, emplacementIds: [EMPLACEMENT.t2p01, EMPLACEMENT.t2p03] };
  actions.splice(0, 2, action('fait', {}, { ...fraises, tache: 'désherbage', mots: undefined }), action('observer', { nature: 'maladie' }, fraises));
  while ((await page.getByRole('dialog').count()) > 0) await page.getByRole('dialog').last().getByRole('button', { name: 'Fermer' }).first().click();
  await onglet('Dicter').click();
  await page.getByRole('textbox', { name: 'Votre phrase' }).fill('Désherbé les fraises du tunnel 2, vu du botrytis');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const oui = page.getByRole('button', { name: 'Fraise en Tunnel 2 ? Oui' });
  await expect(page.getByRole('button', { name: 'Valider' })).toBeDisabled();
  expect((await oui.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await oui.scrollIntoViewIfNeeded();
  await capturer(page, 'T143d-propose');
  await oui.click();
  await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();
});

/**
 * Du retour de l'assistant aux lignes affichées, lecture de la ferme comprise. Environ 1 s aujourd'hui, 5 s pour la première :
 * dit dans le journal. La borne est un garde-fou : un traitement ou un travail en prenait 15 avant T143d (séries du jour).
 */
const GARDE_FOU_PROPOSITION_MS = 4_000;
test(`grande ferme, CPU ×4 : la proposition ne prend plus 15 s`, async ({ page }) => {
  test.setTimeout(300_000);
  const jour = '2026-06-10';
  await page.clock.setFixedTime(new Date(`${jour}T08:00:00Z`));
  const nu = (type: string, mots: object, o: object = {}) => ({ type, dit: { espece: null, variete: null, zone: null }, especeId: null, varieteId: null, emplacementIds: [], date: jour, quantite: null, unite: null, tache: null, temps: 'passe', semis: null, problemes: [], mots: { produit: null, dose: null, doseUnite: null, surface: null, cible: null, operateur: null, ...mots }, ...o });
  const phrases: readonly (readonly [string, readonly object[]])[] = [
    ['récolté 3 kilos', [nu('recolter', {}, { mots: undefined, quantite: 3, unite: 'kg', problemes: ['culture_manquante', 'emplacement_manquant'] })]],
    ['désherbé la zone 1, traité au savon noir, arrosé la 12 20 minutes et fermé les portes', [nu('fait', {}, { tache: 'désherbage', dit: { espece: null, variete: null, zone: 'Zone 1' } }), nu('traiter', { produit: 'savon noir' }), nu('irriguer', { vanne: '12', duree: 20 }), nu('abri', { equipement: 'portes', actif: false })]],
  ];
  let actions: readonly object[] = [];
  await page.addInitScript(() => {
    const demander = window.fetch.bind(window);
    window.fetch = async (...a: Parameters<typeof fetch>) => {
      const r = await demander(...a);
      const cible = a[0];
      if ((typeof cible === 'string' ? cible : cible instanceof URL ? cible.href : cible.url).includes('/dictee')) {
        const debut = performance.now();
        const fin = new MutationObserver(() => {
          if (document.querySelector('[data-testid="ligne-dictee"]') !== null) {
            (window as unknown as { __propositionMs?: number }).__propositionMs = performance.now() - debut;
            fin.disconnect();
          }
        });
        fin.observe(document.body, { childList: true, subtree: true });
      }
      return r;
    };
  });
  await page.route('**/api/fermes/*/dictee', (route) => route.fulfill({ json: { actions } }));
  await page.goto(`/diagnostic/amorcer.html?jeu=aujourdhui-grande-ferme&date=${jour}`);
  await page.waitForFunction(() => (window as unknown as { __amorcage?: unknown }).__amorcage !== undefined, undefined, { timeout: 120_000 });
  const session = { utilisateurId: grandeFerme(jour).utilisateurId, email: 'e2e@ferme.fr', jetonAcces: JETON, jetonRenouvellement: 'r'.repeat(43) };
  await page.evaluate(([cle, v]) => {
    localStorage.setItem(cle ?? '', v ?? '');
  }, [CLE_SESSION, JSON.stringify(session)]);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: 90_000 });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Dicter' }).click();
  await page.getByRole('button', { name: 'J’accepte' }).click();
  await ralentirCpu(page);
  const temps: number[] = [];
  for (let k = 0; k < 6; k++) {
    const [phrase, siennes] = phrases[k % 2] ?? ['', []];
    actions = siennes;
    await page.evaluate(() => {
      delete (window as unknown as { __propositionMs?: number }).__propositionMs;
    });
    await page.getByRole('textbox', { name: 'Votre phrase' }).fill(phrase + ' '.repeat(k));
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByTestId('ligne-dictee')).toHaveCount(siennes.length, { timeout: 60_000 });
    temps.push(await page.evaluate(() => (window as unknown as { __propositionMs?: number }).__propositionMs ?? Number.NaN));
    await page.getByRole('button', { name: 'Abandonner' }).click();
    await expect(page.getByTestId('ligne-dictee')).toHaveCount(0);
  }
  // Récolte seule, puis quatre gestes, trois fois ; la première, dès l'ouverture, est dite, sans borne.
  console.log(`T143d, propositions sur la grande ferme (ms ; récolte seule, puis quatre gestes) : ${temps.map((t) => t.toFixed(0)).join(', ')}`);
  expect([...temps].sort((a, b) => a - b)[3]).toBeLessThan(GARDE_FOU_PROPOSITION_MS);
});
