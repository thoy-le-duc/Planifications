/**
 * T125 — de bout en bout, vraie API et vrai PowerSync (`pnpm e2e:synchro`) : le gérant change le
 * rôle d'un salarié (son écran suit), puis le retire (il perd la ferme). Le salarié change aussi
 * son mot de passe. Contrat : apps/api/src/auth/test/contrat-membres.ts.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { CLE_SESSION, type SessionConnexion } from '../src/connexion/session.ts';

const DELAI = 20_000;
const API_URL = (process.env.API_URL ?? '').replace(/\/+$/, '');
const SERVICES = API_URL !== '' && (process.env.POWERSYNC_URL ?? '') !== '';
const SCRIPT_AMORCAGE = fileURLToPath(new URL('../../api/src/sync/test/amorcer-e2e.ts', import.meta.url));

test.describe('T125 : changer le rôle puis retirer un salarié', () => {
  test.skip(!SERVICES && !process.env.CI, 'API_URL et POWERSYNC_URL requises (pnpm e2e:synchro)');

  test('le rôle suit sur son écran, puis la ferme disparaît', async ({ browser }) => {
    const sortie = execFileSync(process.execPath, [SCRIPT_AMORCAGE, '--compte-neuf'], { encoding: 'utf8', env: process.env });
    const gerant = (JSON.parse(sortie) as { compteNeuf: SessionConnexion }).compteNeuf;
    const api = async (chemin: string, corps: unknown, jeton?: string): Promise<Response> =>
      fetch(`${API_URL}${chemin}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jeton === undefined ? {} : { authorization: `Bearer ${jeton}` }) },
        body: JSON.stringify(corps),
      });
    const creee = await api('/fermes', { nom: 'Ferme e2e T125' }, gerant.jetonAcces);
    const fermeId = ((await creee.json()) as { id: string }).id;
    const email = `t125-e2e-${randomUUID()}@ferme.fr`;
    const lien = (await (await api(`/fermes/${fermeId}/liens`, { email, role: 'equipier' }, gerant.jetonAcces)).json()) as { jeton: string };

    const chez = await browser.newContext();
    const salarie = await browser.newContext();
    try {
      await chez.addInitScript(
        ([cle, valeur]) => {
          if (localStorage.getItem(cle) === null) localStorage.setItem(cle, valeur);
        },
        [CLE_SESSION, JSON.stringify(gerant)] as const,
      );
      const lui = await salarie.newPage();
      await lui.goto(`/#lien=${lien.jeton}`);
      await lui.getByLabel('Choisissez un mot de passe').fill('bottes-vertes-2027');
      await lui.getByRole('button', { name: 'Rejoindre la ferme' }).click();
      await expect(lui.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI });
      await lui.getByRole('navigation').getByRole('button', { name: 'Ferme' }).click();
      await expect(lui.getByRole('button', { name: 'Accès à la ferme' })).toHaveCount(0);

      const page = await chez.newPage();
      await page.goto('/');
      await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI });
      await page.getByRole('navigation').getByRole('button', { name: 'Ferme' }).click();
      await page.getByRole('button', { name: 'Accès à la ferme' }).click();
      const confirmer = (nom: string | RegExp) => page.getByTestId('confirmation-acces').getByRole('button', { name: nom }).click();

      await page.getByRole('button', { name: `Passer ${email} gérant` }).click();
      await confirmer('Passer gérant');
      await expect(lui.getByRole('button', { name: 'Accès à la ferme' })).toBeVisible({ timeout: DELAI });
      await page.getByRole('button', { name: `Passer ${email} équipier` }).click();
      await confirmer('Passer équipier');
      await expect(lui.getByRole('button', { name: 'Accès à la ferme' })).toHaveCount(0, { timeout: DELAI });

      await lui.getByRole('button', { name: 'Changer mon mot de passe' }).click();
      await lui.getByLabel('Mot de passe actuel').fill('bottes-vertes-2027');
      await lui.getByLabel('Nouveau mot de passe').fill('tracteur-rouge-1957');
      await lui.getByRole('button', { name: 'Changer mon mot de passe' }).last().click();
      await expect(lui.getByText('Mot de passe changé')).toBeVisible({ timeout: DELAI });
      // La session neuve est rangée : après rechargement, toujours connecté et synchronisé.
      await lui.reload();
      await expect(lui.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI });

      await page.getByRole('button', { name: `Retirer ${email}` }).click();
      await confirmer(/^Retirer /);
      await expect(lui.getByText(/Vous n[’']avez plus accès à cette ferme/)).toBeVisible({ timeout: DELAI });
      await lui.reload();
      await expect(lui.getByText(/Vous n[’']avez plus accès à cette ferme/)).toBeVisible({ timeout: DELAI });
      await expect(lui.getByText('Ferme e2e T125')).toHaveCount(0);
      // Rien de la ferme ne reste non plus à côté de la base (instantanés, imports, phrases dictées).
      await expect
        .poll(() => lui.evaluate((f) => Object.keys(localStorage).filter((c) => /^planif(\.aujourdhui\.|\.plan\.|\.demarrer\.|\.dictee\.attente|:import:)/.test(c) && `${c}${localStorage.getItem(c) ?? ''}`.includes(f)), fermeId), { timeout: DELAI })
        .toEqual([]);
    } finally {
      await chez.close();
      await salarie.close();
    }
  });
});
