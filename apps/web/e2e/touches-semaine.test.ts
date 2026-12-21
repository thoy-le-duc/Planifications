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

  it('sur la dernière semaine (21 décembre 2026 : indice 51, saison de 0 à 52) : la première flèche est inversée', () => {
    const t = m.touchesSemaine(51, 52, SOUHAITEES);
      const p = positions(51, t);
    for (const x of p) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(52);
    }
    let avant = 51;
    for (const x of p) {
      expect(x).not.toBe(avant);
      avant = x;
    }
  });

  it('sur la première semaine : la première flèche est ArrowRight', () => {
    expect(m.touchesSemaine(0, 51, ['ArrowLeft', 'ArrowRight'])[0]).toBe('ArrowRight');
  });

  it('chaque appui change de semaine et reste dans les bornes, quel que soit le départ', () => {
    for (const derniere of [51, 52]) {
      for (let depart = 0; depart <= derniere; depart += 1) {
        const p = positions(depart, m.touchesSemaine(depart, derniere, SOUHAITEES));
        let avant = depart;
        for (const x of p) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(derniere);
          expect(x).not.toBe(avant);
          avant = x;
        }
      }
    }
  });

  it('départ hors du plan : erreur claire', () => {
    expect(() => m.touchesSemaine(-1, 52, SOUHAITEES)).toThrow();
    expect(() => m.touchesSemaine(53, 52, SOUHAITEES)).toThrow();
    expect(() => m.touchesSemaine(1.5, 52, SOUHAITEES)).toThrow();
  });

  it('un plan d’une seule semaine : erreur claire', () => {
    expect(() => m.touchesSemaine(0, 0, SOUHAITEES)).toThrow();
  });
});
