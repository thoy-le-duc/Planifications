/**
 * T124 — de bout en bout, vraie API et vrai PowerSync (`pnpm e2e:synchro`) : le gérant crée un
 * lien dans « Ferme », un second navigateur l'ouvre, choisit son mot de passe et voit la ferme.
 * Contrat : apps/api/src/auth/test/contrat-lien.ts.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { CLE_SESSION, type SessionConnexion } from '../src/connexion/session.ts';
import { cleChoix } from '../src/donnees/ferme-memorisee.ts';

const DELAI_SYNCHRO_MS = 20_000;
const API_URL = (process.env.API_URL ?? '').replace(/\/+$/, '');
const SERVICES = API_URL !== '' && (process.env.POWERSYNC_URL ?? '') !== '';
const EN_CI = Boolean(process.env.CI);
const SCRIPT_AMORCAGE = fileURLToPath(new URL('../../api/src/sync/test/amorcer-e2e.ts', import.meta.url));

test.describe('T124 : un salarié rejoint la ferme par un lien', () => {
  test.skip(!SERVICES && !EN_CI, 'API_URL et POWERSYNC_URL requises (pnpm e2e:synchro)');

  let gerant: SessionConnexion;
  let fermeId = '';

  test.beforeAll(async () => {
    if (!SERVICES) throw new Error('API_URL et POWERSYNC_URL sont obligatoires en CI : lancer les e2e par pnpm e2e:synchro.');
    const sortie = execFileSync(process.execPath, [SCRIPT_AMORCAGE, '--compte-neuf'], { encoding: 'utf8', env: process.env });
    gerant = (JSON.parse(sortie) as { compteNeuf: SessionConnexion }).compteNeuf;
    const res = await fetch(`${API_URL}/fermes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${gerant.jetonAcces}` },
      body: JSON.stringify({ nom: 'Ferme e2e T124' }),
    });
    expect(res.status).toBe(201);
    fermeId = ((await res.json()) as { id: string }).id;
  });

  test('inviter, accepter dans un second navigateur, voir la ferme', async ({ browser }) => {
    const chez = await browser.newContext();
    const salarie = await browser.newContext();
    try {
      await chez.addInitScript(
        ([cle, valeur]) => {
          if (localStorage.getItem(cle) === null) localStorage.setItem(cle, valeur);
        },
        [CLE_SESSION, JSON.stringify(gerant)] as const,
      );
      const page = await chez.newPage();
      await page.goto('/');
      await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_SYNCHRO_MS });
      await page.getByRole('navigation').getByRole('button', { name: 'Ferme' }).click();
      await page.getByRole('button', { name: 'Accès à la ferme' }).click();
      const email = `t124-e2e-${randomUUID()}@ferme.fr`;
      await page.getByLabel('Adresse e-mail').fill(email);
      await page.getByRole('button', { name: 'Créer le lien' }).click();
      const lien = await page.getByTestId('lien-a-partager').inputValue();
      expect(new URL(lien).hash).toMatch(/^#lien=[A-Za-z0-9_-]{43,}$/);

      const autre = await salarie.newPage();
      const adresses: string[] = [];
      autre.on('request', (r) => adresses.push(r.url()));
      await autre.goto(lien);
      const ecran = autre.getByTestId('ecran-lien');
      await expect(ecran).toContainText('Ferme e2e T124');
      await expect(ecran).toContainText(email);
      await autre.getByLabel('Choisissez un mot de passe').fill('bottes-vertes-2027');
      await autre.getByRole('button', { name: 'Rejoindre la ferme' }).click();
      await expect(autre.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_SYNCHRO_MS });
      const rangee = JSON.parse((await autre.evaluate((c) => localStorage.getItem(c), CLE_SESSION)) ?? '{}') as SessionConnexion;
      expect(rangee.email).toBe(email);
      expect(await autre.evaluate((c) => localStorage.getItem(c), cleChoix(rangee.utilisateurId))).toBe(fermeId);

      // Le jeton n'est parti dans aucune adresse et n'est plus dans la barre d'adresse.
      const jeton = new URL(lien).hash.slice('#lien='.length);
      expect(autre.url()).not.toContain(jeton);
      for (const a of adresses) expect(a.split('#')[0]).not.toContain(jeton);
    } finally {
      await chez.close();
      await salarie.close();
    }
  });
});
