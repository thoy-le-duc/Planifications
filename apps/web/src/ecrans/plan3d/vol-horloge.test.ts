import { beforeAll, describe, expect, it } from 'vitest';
import type { ModuleCadrage, Pose } from './test/contrat-camera.ts';

/**
 * T134 — le vol se règle sur l'horloge. Le temps déjà pris entre le geste et le départ (calcul de la vue d'arrivée) compte dans la
 * durée, et la dernière image est celle après laquelle il serait trop tard, pas la première qui dépasse.
 */
interface ModuleHorloge {
  /** Temps (ms) déjà compté au départ, d'après le délai écoulé depuis le dernier geste. */
  avanceAuDepart(depuisGesteMs: number): number;
  /** L'image en cours (la `images`-ième du vol) doit-elle montrer l'arrivée ? */
  volArrive(dureeMs: number, ecouleMs: number, images: number): boolean;
}

const CHEMIN = './cadrage.ts';
let m: ModuleCadrage & ModuleHorloge;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleCadrage & ModuleHorloge;
});

const DUREE = 600;
const depart: Pose = { position: { x: 0, y: 200, z: 200 }, cible: { x: 0, y: 0, z: 0 } };
const arrivee: Pose = { position: { x: 200, y: 20, z: 20 }, cible: { x: 200, y: 0, z: 0 } };

/** Joue un vol dont les images tombent à `instants` (ms depuis le geste) : l'heure d'arrivée et la part de course faite à chaque image. */
function jouer(instants: Iterable<number>, retard: number): { readonly fin: number; readonly pas: readonly number[] } {
  const vol = m.demarrerVol(depart, arrivee, false);
  expect(vol.dureeMs).toBe(DUREE);
  const avance = m.avanceAuDepart(retard);
  const pas: number[] = [];
  let x = 0;
  let images = 0;
  for (const t of instants) {
    images += 1;
    const ecoule = t - retard + avance;
    const fini = m.volArrive(vol.dureeMs, ecoule, images);
    const suivant = (fini ? vol.arrivee : m.poseAu(vol, ecoule)).position.x / arrivee.position.x;
    pas.push(suivant - x);
    x = suivant;
    if (fini) return { fin: t, pas };
  }
  throw new Error('le vol ne finit pas');
}

function* reguliers(premiere: number, intervalle: number): Generator<number> {
  for (let t = premiere; t < 10_000; t += intervalle) yield t;
}

describe('T134 : le vol finit à l’heure', () => {
  it('compte le délai entre le geste et le départ, 100 ms au plus', () => {
    expect(m.avanceAuDepart(0)).toBe(0);
    expect(m.avanceAuDepart(35)).toBe(35);
    expect(m.avanceAuDepart(88)).toBe(88);
    expect(m.avanceAuDepart(180)).toBe(100);
  });

  it('ignore un vieux geste (vol demandé sans toucher) et une horloge incohérente', () => {
    for (const t of [250, 5000, Infinity, -1, -1e12, Number.NaN]) expect(m.avanceAuDepart(t)).toBe(0);
  });

  it.each([8, 16.7, 33, 50, 75, 100])('images toutes les %d ms : fini dans les 600 ms après le geste, sans raccourcir de plus d’une image et demie', (d) => {
    for (const retard of [0, 20, 60, 90]) {
      for (const phase of [0.1, 0.5, 1]) {
        const { fin } = jouer(reguliers(retard + phase * d, d), retard);
        expect(fin).toBeLessThanOrEqual(DUREE);
        expect(fin).toBeGreaterThanOrEqual(DUREE - 1.5 * d - 15);
      }
    }
  });

  it.each([8, 16.7, 33, 50, 75, 100])('images toutes les %d ms : ni saut au départ, ni saut à l’arrivée', (d) => {
    for (const retard of [0, 20, 60, 90]) {
      const { pas } = jouer(reguliers(retard + d / 2, d), retard);
      const milieu = Math.max(...pas.slice(1, -1));
      expect(pas.at(-1) ?? 1).toBeLessThanOrEqual(milieu);
      expect(pas[0] ?? 1).toBeLessThan(0.14);
    }
  });

  it('une image lente au milieu ne rallonge pas le vol', () => {
    const instants = [...reguliers(16, 16)].filter((t) => t < 200 || t > 350);
    expect(jouer(instants, 0).fin).toBeLessThanOrEqual(DUREE);
  });

  it('une première image très lente ne fait pas sauter à l’arrivée', () => {
    expect(m.volArrive(DUREE, 300, 1)).toBe(false);
    expect(m.volArrive(DUREE, 320, 2)).toBe(false);
  });

  it('durée atteinte, ou nulle (mouvement réduit) : arrivé dès cette image', () => {
    expect(m.volArrive(DUREE, 600, 1)).toBe(true);
    expect(m.volArrive(DUREE, 900, 2)).toBe(true);
    expect(m.volArrive(0, 0, 1)).toBe(true);
    expect(m.volArrive(DUREE, 0, 1)).toBe(false);
  });
});
