/**
 * T124, relecture (bloquant) — vraie API et vrai PowerSync : session révoquée, saisie hors ligne,
 * puis nouvelle session du même compte dans la même page, par un lien de remise à zéro ou par
 * « Se reconnecter » (ses sessions ont été fermées ailleurs). La synchro repart sans déconnexion, et
 * la saisie en attente arrive au serveur (vue par le gérant sur un autre téléphone).
 */
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CLE_SESSION, type SessionConnexion } from '../src/connexion/session.ts';

const DELAI_SYNCHRO_MS = 20_000;
const API_URL = (process.env.API_URL ?? '').replace(/\/+$/, '');
const SERVICES = API_URL !== '' && (process.env.POWERSYNC_URL ?? '') !== '';
const EN_CI = Boolean(process.env.CI);
const MDP = 'bottes-vertes-2027';
/** Périmé pour le téléphone : force un renouvellement, refusé puisque la session est révoquée. */
const JETON_PERIME = `e30.${Buffer.from(JSON.stringify({ sub: 'x', iat: 1, exp: 2 })).toString('base64url')}.x`;

async function api<T>(methode: string, chemin: string, corps?: unknown, jeton?: string): Promise<T> {
  const res = await fetch(`${API_URL}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(jeton === undefined ? {} : { authorization: `Bearer ${jeton}` }) },
    ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
  });
  expect(res.ok, `${methode} ${chemin} : ${String(res.status)}`).toBe(true);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

async function connecter(email: string): Promise<SessionConnexion> {
  return { ...(await api<SessionConnexion>('POST', '/auth/mot-de-passe', { email, motDePasse: MDP })), email };
}

async function telephone(browser: Browser, contextes: BrowserContext[], session: SessionConnexion): Promise<Page> {
  const contexte = await browser.newContext();
  contextes.push(contexte);
  await contexte.addInitScript(
    ([cle, valeur]) => {
      if (localStorage.getItem(cle) === null) localStorage.setItem(cle, valeur);
    },
    [CLE_SESSION, JSON.stringify(session)] as const,
  );
  const page = await contexte.newPage();
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_SYNCHRO_MS });
  await expect(page.getByTestId('etat-synchro')).toHaveText('À jour', { timeout: DELAI_SYNCHRO_MS });
  return page;
}

async function ouvrirMaFerme(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Ferme' }).click();
  await page.getByRole('button', { name: 'Saisons, zones et planches' }).click();
}

test.describe('T124 : la synchro repart, saisies gardées', () => {
  test.skip(!SERVICES && !EN_CI, 'API_URL et POWERSYNC_URL requises (pnpm e2e:synchro)');

  for (const voie of ['lien de remise à zéro', 'reconnexion par mot de passe'] as const) {
    test(`session révoquée, saisie hors ligne, ${voie}, saisie arrivée au serveur`, async ({ browser }) => {
      const contextes: BrowserContext[] = [];
      const email = `t124-s-${randomUUID()}@ferme.fr`;
      const gerant = await connecter(`t124-g-${randomUUID()}@ferme.fr`);
      const { id: fermeId } = await api<{ id: string }>('POST', '/fermes', { nom: 'Ferme reprise' }, gerant.jetonAcces);
      const invitation = await api<{ jeton: string }>('POST', `/fermes/${fermeId}/liens`, { email, role: 'equipier' }, gerant.jetonAcces);
      const salarie = { ...(await api<SessionConnexion>('POST', '/liens/accepter', { jeton: invitation.jeton, motDePasse: MDP })), email };
      try {
        const page = await telephone(browser, contextes, salarie);
        const etat = page.getByTestId('etat-synchro');

        await test.step('session révoquée : « Session expirée »', async () => {
          const rangee = JSON.parse((await page.evaluate((c) => localStorage.getItem(c), CLE_SESSION)) ?? '{}') as SessionConnexion;
          await api('POST', '/auth/deconnexion', { jetonRenouvellement: rangee.jetonRenouvellement });
          await page.evaluate(
            ([c, v]) => {
              localStorage.setItem(c, v);
            },
            [CLE_SESSION, JSON.stringify({ ...rangee, jetonAcces: JETON_PERIME })] as const,
          );
          await page.reload();
          await expect(etat).toHaveText('Session expirée', { timeout: DELAI_SYNCHRO_MS });
        });

        await test.step('saisie hors ligne', async () => {
          await ouvrirMaFerme(page);
          const creer = page.getByRole('button', { name: /^Créer la saison/ });
          await expect(creer).toBeVisible();
          await contextes[0]?.setOffline(true);
          await creer.click();
          await expect(creer).toHaveCount(0);
          await contextes[0]?.setOffline(false);
          await expect(etat).toHaveText('Session expirée');
        });

        await test.step(`${voie} : la synchro repart`, async () => {
          if (voie === 'lien de remise à zéro') {
            const { membres } = await api<{ membres: { membreId: string; email: string }[] }>('GET', `/fermes/${fermeId}/membres`, undefined, gerant.jetonAcces);
            const membreId = membres.find((m) => m.email === email)?.membreId ?? '';
            const lien = await api<{ jeton: string }>('POST', `/fermes/${fermeId}/membres/${membreId}/lien`, {}, gerant.jetonAcces);
            await page.goto(`/#lien=${lien.jeton}`);
            await page.getByLabel('Nouveau mot de passe').fill('nouveau-mot-de-passe');
            await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
          } else {
            await page.getByRole('button', { name: 'Fermer', exact: true }).click();
            const carte = page.getByTestId('reconnexion');
            await carte.getByLabel('Mot de passe').fill(MDP);
            await carte.getByRole('button', { name: 'Se reconnecter' }).click();
          }
          await expect(etat).toHaveText('À jour', { timeout: DELAI_SYNCHRO_MS });
        });

        await test.step('la saisie est arrivée : le gérant la voit sur son téléphone', async () => {
          const autre = await telephone(browser, contextes, gerant);
          await ouvrirMaFerme(autre);
          await expect(autre.getByRole('button', { name: 'Nouvelle saison' })).toBeVisible();
          await expect(autre.getByRole('button', { name: /^Créer la saison/ })).toHaveCount(0);
        });
      } finally {
        for (const c of contextes) await c.close();
      }
    });
  }
});
