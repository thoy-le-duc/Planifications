/**
 * T116 — les tests e2e « changer de semaine » ne dépendent plus du jour où ils tournent.
 *
 * Contrat (e2e/touches-semaine.ts) :
 *   touchesSemaine(depart, derniere, souhaitees) : ('ArrowRight' | 'ArrowLeft')[]
 *     Pour chaque flèche souhaitée, la même si elle fait bouger le curseur (semaine entre 0 et `derniere`),
 *     sinon la flèche inverse : chaque appui change donc réellement de semaine.
 *     Lève une erreur si le plan n'a qu'une semaine (derniere < 1).
 */
import { beforeAll, describe, expect, it } from 'vitest';

type Touche = 'ArrowRight' | 'ArrowLeft';
interface ModuleTouches {
  touchesSemaine(depart: number, derniere: number, souhaitees: readonly Touche[]): Touche[];
}

const CHEMIN = './touches-semaine.ts';
let m: ModuleTouches;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleTouches;
});

const SOUHAITEES: readonly Touche[] = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowLeft'];

/** Rejoue les touches ; renvoie la position après chaque appui. */
function positions(depart: number, touches: readonly Touche[]): number[] {
  const sortie: number[] = [];
  let p = depart;
  for (const t of touches) {
    p += t === 'ArrowRight' ? 1 : -1;
    sortie.push(p);
  }
  return sortie;
}

describe('T116 : touchesSemaine', () => {
  it('au milieu de la saison : les flèches souhaitées sont gardées', () => {
    expect(m.touchesSemaine(10, 52, SOUHAITEES)).toEqual(SOUHAITEES);
  });

  it('sur la dernière semaine (21 décembre 2026 : indice 51 sur 0 à 51) : la première flèche est inversée', () => {
    const t = m.touchesSemaine(51, 51, SOUHAITEES);
    expect(t[0]).toBe('ArrowLeft');
    const p = positions(51, t);
    for (const x of p) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(51);
    }
    expect(new Set([51, ...p]).size).toBeGreaterThan(1);
  });

  it('sur la première semaine : la première flèche est ArrowRight', () => {
    expect(m.touchesSemaine(0, 51, ['ArrowLeft', 'ArrowRight'])[0]).toBe('ArrowRight');
  });

  it('chaque appui change de semaine et reste dans les bornes, quel que soit le départ', () => {
    for (let depart = 0; depart <= 51; depart += 1) {
      const p = positions(depart, m.touchesSemaine(depart, 51, SOUHAITEES));
      let avant = depart;
      for (const x of p) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(51);
        expect(x).not.toBe(avant);
        avant = x;
      }
    }
  });

  it('un plan d’une seule semaine : erreur claire', () => {
    expect(() => m.touchesSemaine(0, 0, SOUHAITEES)).toThrow();
  });
});
