/**
 * T135 (CI) — rien ne s'ajoute à la scène pendant un geste. Contrat (calme.ts) :
 *   `auCalme(lire, auRepos)` rend un `AuRepos` : le travail attend que la vue soit tranquille depuis CALME_MS (ni doigt, ni vol, ni caméra
 *   qui bouge), PLAFOND_MS au plus, puis un temps libre ; si la vue s'agite avant ce temps libre, il attend de nouveau.
 *   `lire()` : `{ agitee, derniere }` : la vue est occupée en ce moment, et l'heure (performance.now) du dernier mouvement.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { auCalme, CALME_MS, PLAFOND_MS } from './calme.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const libre = (t: () => void): (() => void) => {
  const id = setTimeout(t, 0);
  return () => {
    clearTimeout(id);
  };
};
const etat = { agitee: false, derniere: -Infinity };
beforeEach(() => {
  etat.agitee = false;
  etat.derniere = -Infinity;
});
const demander = (): { travail: ReturnType<typeof vi.fn>; renoncer: () => void } => {
  const travail = vi.fn();
  return { travail, renoncer: auCalme(() => etat, libre)(travail) };
};

it('les durées : 150 ms de calme, 3 s au plus', () => {
  expect([CALME_MS, PLAFOND_MS]).toEqual([150, 3000]);
});

it('vue tranquille : au premier temps libre', () => {
  const { travail } = demander();
  expect(travail).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(travail).toHaveBeenCalledTimes(1);
});

it('un doigt posé une seconde : rien, puis 150 ms après le dernier mouvement', () => {
  etat.agitee = true;
  const { travail } = demander();
  vi.advanceTimersByTime(1000);
  expect(travail).not.toHaveBeenCalled();
  etat.agitee = false;
  etat.derniere = performance.now();
  vi.advanceTimersByTime(CALME_MS - 10);
  expect(travail).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60);
  expect(travail).toHaveBeenCalledTimes(1);
});

it('la caméra bouge sans arrêt : jamais avant 3 s, et quand même après', () => {
  const { travail } = demander();
  etat.derniere = performance.now();
  for (let t = 0; t < PLAFOND_MS - 20; t += 20) {
    vi.advanceTimersByTime(20);
    etat.derniere = performance.now();
  }
  expect(travail).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(travail).toHaveBeenCalledTimes(1);
});

it('un doigt se pose juste avant le temps libre : il attend de nouveau ; renoncer arrête tout', () => {
  const { travail, renoncer } = demander();
  etat.agitee = true;
  vi.advanceTimersByTime(500);
  expect(travail).not.toHaveBeenCalled();
  renoncer();
  etat.agitee = false;
  vi.advanceTimersByTime(PLAFOND_MS * 2);
  expect(travail).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
