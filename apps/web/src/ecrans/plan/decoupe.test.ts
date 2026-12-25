/** T157 — deux cultures en même temps sur une planche : chaque barre se touche en son milieu. */
import { describe, expect, it } from 'vitest';
import { decoupe } from './EcranPlan.tsx';

const barre = (debutJour: number, finJour: number) => ({ debutJour, finJour });
const PX = 36 / 7;
/** Les fenêtres, en px depuis le début de la saison. */
function fenetres(b: { debutJour: number }, clip: string | null): [number, number][] {
  if (clip === null) return [];
  const x = [...clip.matchAll(/([\d.]+)px -2px/g)].map((m) => Number(m[1]) + b.debutJour * PX);
  return x.flatMap((de, i): [number, number][] => (i % 2 === 0 ? [[de, x[i + 1] ?? de]] : []));
}

describe('T157 : fenêtre dans la barre du dessus', () => {
  it('trois cultures (Z13-P01 du jeu T07) : le milieu de chacune est à elle', () => {
    const l = [barre(224, 307), barre(249, 367), barre(250, 306)];
    l.forEach((b, i) => {
      const milieu = ((b.debutJour + b.finJour) / 2) * PX;
      for (const dessus of l.slice(i + 1)) {
        if (milieu <= dessus.debutJour * PX || milieu >= dessus.finJour * PX) continue;
        expect(fenetres(dessus, decoupe(dessus, l.slice(0, l.indexOf(dessus)))).some(([de, a]) => de < milieu && milieu < a), `barre ${String(i)}`).toBe(true);
      }
      expect(fenetres(b, decoupe(b, l.slice(0, i))).some(([de, a]) => de < milieu && milieu < a), 'jamais son propre milieu').toBe(false);
    });
  });
  it('rien dessous, à côté, ou milieux confondus : pas de découpe', () => {
    expect(decoupe(barre(10, 40), [])).toBeNull();
    expect(decoupe(barre(10, 40), [barre(0, 12)])).toBeNull();
    expect(decoupe(barre(10, 40), [barre(9, 41)])).toBeNull();
  });
});
