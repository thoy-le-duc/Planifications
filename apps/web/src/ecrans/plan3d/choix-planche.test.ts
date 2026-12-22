/**
 * Tests d'acceptation T119 (règle 1) — quelle planche est sous le doigt. Contrat :
 * ./test/contrat-planche.ts. Projections simples : vue de dessus (1 m = k px) ou vue oblique.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModuleChoixPlanche, VolumeTouchable } from './test/contrat-planche.ts';

const CHEMIN = './choix-planche.ts';
let m: ModuleChoixPlanche;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleChoixPlanche;
});

/** Vue de dessus : x → droite, z → bas. */
const dessus = (k: number) => (x: number, _y: number, z: number) => ({ x: 200 + x * k, y: 400 + z * k });

const planche = (id: string, x: number, z: number, angle = 0): VolumeTouchable => ({ id, x, z, longueur: 10, largeur: 0.8, angle, hauteur: 0 });

describe('T119 : pointage d’une planche', () => {
  it('sur la planche : elle est choisie ; une planche tournée se touche là où elle est', () => {
    const p = dessus(20);
    expect(m.plancheAuDoigt({ x: 200, y: 400 }, [planche('a', 0, 0)], p)).toBe('a');
    // Tournée d'un quart de tour (convention de three) : la longueur court le long de z.
    const tournee = [planche('a', 0, 0, Math.PI / 2)];
    expect(m.plancheAuDoigt({ x: 200, y: 400 + 4 * 20 }, tournee, p)).toBe('a');
    expect(m.plancheAuDoigt({ x: 200 + 4 * 20, y: 400 }, tournee, p)).toBeNull();
  });

  it('planche fine (8 px) : touchable sans viser, jusqu’à la moitié d’une cible de 44 px', () => {
    expect(m.RAYON_DOIGT_PX).toBeGreaterThanOrEqual(22);
    const p = dessus(10);
    const bord = 400 + 4;
    expect(m.plancheAuDoigt({ x: 200, y: bord + m.RAYON_DOIGT_PX - 1 }, [planche('a', 0, 0)], p)).toBe('a');
    expect(m.plancheAuDoigt({ x: 200, y: bord + m.RAYON_DOIGT_PX + 1 }, [planche('a', 0, 0)], p)).toBeNull();
  });

  it('entre deux planches : la plus proche du doigt gagne, quel que soit leur ordre', () => {
    const p = dessus(10);
    const [a, b] = [planche('a', 0, 0), planche('b', 0, 2)];
    for (const volumes of [[a, b], [b, a]]) {
      expect(m.plancheAuDoigt({ x: 200, y: 408 }, volumes, p)).toBe('a');
      expect(m.plancheAuDoigt({ x: 200, y: 412 }, volumes, p)).toBe('b');
    }
  });

  it('de loin (planche plus étroite que le seuil) : rien n’est choisi', () => {
    const k = (m.LARGEUR_CHOISISSABLE_PX - 1) / 0.8;
    expect(m.plancheAuDoigt({ x: 200, y: 400 }, [planche('a', 0, 0)], dessus(k))).toBeNull();
    expect(m.plancheAuDoigt({ x: 200, y: 400 }, [planche('a', 0, 0)], dessus(k * 1.5))).toBe('a');
  });

  it('sous serre : seules les planches comptent, leur hauteur suit la vue oblique', () => {
    // Vue oblique : la hauteur remonte à l'écran. Aucune bâche, aucun arbre n'est passé à la fonction.
    const oblique = (x: number, y: number, z: number) => ({ x: 200 + x * 20, y: 400 + z * 12 - y * 15 });
    const haute = { ...planche('g', 0, 0), hauteur: 1 };
    expect(m.plancheAuDoigt({ x: 200, y: 385 }, [haute], oblique)).toBe('g');
  });

  it('derrière la caméra : ignorée ; aucune planche : rien', () => {
    expect(m.plancheAuDoigt({ x: 200, y: 400 }, [planche('a', 0, 0)], () => null)).toBeNull();
    expect(m.plancheAuDoigt({ x: 200, y: 400 }, [], dessus(20))).toBeNull();
  });

  it('une longue planche dont un coin passe derrière la caméra reste touchable (de près, dans l’allée)', () => {
    // Caméra à 1 m de haut, à l'origine, qui regarde vers les x positifs : ce qui est à x ≤ 0,5 n'est pas devant elle.
    const allee = (x: number, y: number, z: number) => (x <= 0.5 ? null : { x: 200 + (z / x) * 400, y: 400 + ((1 - y) / x) * 400 });
    const longue = { ...planche('a', 0, 0), longueur: 20 };
    expect(m.plancheAuDoigt({ x: 200, y: 480 }, [longue], allee)).toBe('a');
    // Tout entière derrière : toujours rien.
    expect(m.plancheAuDoigt({ x: 200, y: 480 }, [{ ...longue, x: -30 }], allee)).toBeNull();
  });
});
