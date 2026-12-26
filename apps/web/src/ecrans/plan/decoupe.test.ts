/**
 * T157, puis T164 (principe 5, « rien ne se cache ») — deux cultures en même temps sur une planche : chaque barre se
 * touche. Avant T164 elles se dessinaient l'une sur l'autre et une fenêtre découpée dans celle du dessus laissait toucher
 * celle du dessous ; depuis, elles se partagent la hauteur de la ligne : aucune n'en recouvre une autre.
 */
import { describe, expect, it } from 'vitest';
import { voies } from './dessin.ts';

const barre = (debutJour: number, finJour: number) => ({ debutJour, finJour });

/** Deux barres qui se croisent dans le temps n'ont jamais la même bande de hauteur. */
function aucunRecouvrement(l: readonly { debutJour: number; finJour: number }[]): void {
  const v = voies(l);
  l.forEach((a, i) => {
    l.forEach((b, j) => {
      if (i >= j || a.finJour <= b.debutJour || b.finJour <= a.debutJour) return;
      const [x, y] = [v[i], v[j]];
      if (x === undefined || y === undefined) throw new Error('voie manquante');
      expect(x.sur, `barres ${String(i)} et ${String(j)} : même découpage`).toBe(y.sur);
      expect(x.voie, `barres ${String(i)} et ${String(j)} : bandes distinctes`).not.toBe(y.voie);
    });
  });
}

describe('T164 : les cultures en même temps se partagent la hauteur de la ligne', () => {
  it('deux cultures qui se croisent : deux bandes', () => {
    expect(voies([barre(10, 60), barre(40, 90)])).toEqual([{ voie: 0, sur: 2 }, { voie: 1, sur: 2 }]);
  });
  it('trois cultures en même temps (Z13-P01 du jeu T07) : trois bandes', () => {
    const l = [barre(224, 307), barre(249, 367), barre(250, 306)];
    expect(voies(l).map((v) => v.sur)).toEqual([3, 3, 3]);
    aucunRecouvrement(l);
  });
  it('à la suite, ou seules : toute la hauteur ; la fin de l’une le jour du début de l’autre ne les croise pas', () => {
    expect(voies([barre(10, 40), barre(40, 70), barre(80, 90)])).toEqual([{ voie: 0, sur: 1 }, { voie: 0, sur: 1 }, { voie: 0, sur: 1 }]);
  });
  it('une bande libérée est reprise, et seul le groupe qui se croise est découpé', () => {
    const l = [barre(0, 30), barre(10, 90), barre(40, 60), barre(200, 260)];
    expect(voies(l)).toEqual([{ voie: 0, sur: 2 }, { voie: 1, sur: 2 }, { voie: 0, sur: 2 }, { voie: 0, sur: 1 }]);
    aucunRecouvrement(l);
  });
});
