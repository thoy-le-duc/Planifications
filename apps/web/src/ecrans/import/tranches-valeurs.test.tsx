// @vitest-environment happy-dom
/**
 * T159 (relecture) — étape « Valeurs » dessinée par tranches, sans mesure de durée : les minuteries
 * sont simulées et avancées une à une, chacune dessinant au plus une tranche.
 *   - « Continuer » reste bloqué tant que la liste n'est pas complète ;
 *   - « Retour » pendant le dessin l'arrête ; un nouveau passage repart de la première tranche.
 */
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { associer, bouton, choisirType, continuer, decisions, deposerEtLire, desactive, ecran, etape, harnais, toucher, utf8 } from './test/harnais.ts';

const h = harnais();

/** Assez de valeurs pour trois tranches ; chacune a une proposition, donc un choix déjà fait. */
const VALEURS = 25;
const CSV = utf8(`Planche;Culture;Longueur;Semaine de plantation\n${Array.from({ length: VALEURS }, (_, i) => `P${String(i)};Tomate ${String.fromCharCode(65 + i)};10;S14`).join('\n')}\n`);

const continuerBloque = (): boolean => desactive(bouton('Continuer', ecran()));

/** Déclenche la prochaine minuterie et laisse React redessiner. */
async function minuterieSuivante(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersToNextTimerAsync();
  });
}

/** Jusqu'à l'étape Colonnes, puis minuteries simulées et « Continuer » : la première tranche est à l'écran. */
async function jusquaLaPremiereTranche(): Promise<void> {
  await h.ouvrir();
  await deposerEtLire('valeurs.csv', CSV);
  await choisirType('series');
  await continuer();
  await associer('Semaine de plantation', 'date_plantation');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await premiereTranche();
}

async function premiereTranche(): Promise<void> {
  await toucher(bouton('Continuer', ecran()));
  // La préparation passe par une minuterie, puis la première tranche se dessine. Boucle à la main
  // (vi.waitFor avancerait de lui-même les minuteries simulées, donc les tranches).
  for (let tour = 0; tour < 50 && decisions().length === 0; tour++) await minuterieSuivante();
  expect(etape()).toBe('valeurs');
}

/** Dessine le reste, et rend le nombre de lignes après chaque tranche (la première comprise). */
async function finirLeDessin(): Promise<number[]> {
  const paliers = [decisions().length];
  while (vi.getTimerCount() > 0) {
    await minuterieSuivante();
    paliers.push(decisions().length);
  }
  return paliers;
}

describe('T159 : étape Valeurs dessinée par tranches', () => {
  it('« Continuer » reste bloqué tant que la liste n’est pas complète, même si chaque valeur montrée a son choix', { timeout: 60_000 }, async () => {
    await jusquaLaPremiereTranche();
    while (decisions().length < VALEURS) {
      expect(continuerBloque(), `« Continuer » bloqué à ${String(decisions().length)} lignes sur ${String(VALEURS)}`).toBe(true);
      await minuterieSuivante();
    }
    expect(decisions().map((d) => d.querySelector('select')?.value)).not.toContain('');
    expect(continuerBloque(), 'liste complète : « Continuer » actif').toBe(false);
  });

  it('« Retour » pendant le dessin l’arrête ; un nouveau passage repart de la première tranche', { timeout: 60_000 }, async () => {
    await jusquaLaPremiereTranche();
    const premiere = decisions().length;
    // Une tranche de plus avant de reculer : un nouveau passage ne doit pas reprendre à ce point.
    await minuterieSuivante();
    expect(decisions().length).toBeGreaterThan(premiere);
    expect(decisions().length).toBeLessThan(VALEURS);
    expect(vi.getTimerCount(), 'une tranche attend').toBe(1);

    await toucher(bouton('Retour', ecran()));
    expect(etape()).toBe('colonnes');
    expect(vi.getTimerCount(), 'plus rien à dessiner').toBe(0);
    expect(decisions()).toHaveLength(0);

    await premiereTranche();
    expect(decisions()).toHaveLength(premiere);
    const paliers = await finirLeDessin();
    expect(paliers).toEqual([10, 20, VALEURS]);
    expect(new Set(decisions().map((d) => d.dataset.valeur)).size, 'chaque valeur une fois').toBe(VALEURS);
  });
});
