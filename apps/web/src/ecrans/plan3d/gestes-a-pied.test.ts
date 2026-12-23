/** T122c (règles 2 et 3) — les gestes à hauteur d'homme : un doigt ne tourne jamais la tête en choisissant une planche. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { GesteAPied, ModuleGestesAPied, Mouvement } from './test/contrat-allee.ts';

const CHEMIN = './gestes-a-pied.ts';
let m: ModuleGestesAPied;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleGestesAPied;
});

/** Glisse en `n` pas ; rend la somme des mouvements. */
function glisser(g: GesteAPied, id: number, x0: number, y0: number, dx: number, dy: number, n = 10): Mouvement {
  let s: Mouvement = { avance: 0, tourne: 0, penche: 0 };
  for (let i = 1; i <= n; i += 1) {
    const r = g.bouge(id, x0 + (dx * i) / n, y0 + (dy * i) / n);
    if (r !== null) s = { avance: s.avance + r.avance, tourne: s.tourne + r.tourne, penche: s.penche + r.penche };
  }
  return s;
}

describe('T122c : les gestes à pied', () => {
  it('un doigt qui tremble de moins de 10 px : la tête ne bouge pas, c’est un tap', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 400, 10);
    expect(glisser(g, 1, 200, 400, 6, -6)).toEqual({ avance: 0, tourne: 0, penche: 0 });
    expect(g.leve(1)).toBe(true);
  });

  it('glisser de côté tourne la tête, sans avancer ni choisir', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 400, 10);
    const s = glisser(g, 1, 200, 400, 150, 20);
    expect(Math.abs(s.tourne)).toBeGreaterThan(0.3);
    expect(s.avance).toBe(0);
    expect(g.vitesse).toBe(0);
    expect(g.leve(1)).toBe(false);
  });

  it('la vue ne saute pas quand le seuil est franchi', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 400, 10);
    const premier = g.bouge(1, 211, 400);
    expect(Math.abs(premier?.tourne ?? 0)).toBeLessThan(0.01);
  });

  it('glisser vers le haut avance, vers le bas recule ; doigt tenu : on marche, doigt levé : on s’arrête', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 600, 10);
    const s = glisser(g, 1, 200, 600, 0, -200);
    expect(s.avance).toBeGreaterThan(1);
    expect(s.avance).toBeLessThan(5);
    expect(s.penche).toBe(0);
    expect(g.vitesse).toBeGreaterThan(0.5);
    expect(g.vitesse).toBeLessThan(2.5);
    expect(g.leve(1)).toBe(false);
    expect(g.vitesse).toBe(0);
    g.pose(1, 200, 300, 10);
    expect(glisser(g, 1, 200, 300, 0, 200).avance).toBeLessThan(-1);
  });

  it('deux doigts vers le haut, ou qui s’écartent, avancent ; le doigt qui reste ne fait plus rien', () => {
    for (const [dy1, dy2] of [[-100, -100], [-100, 100]] as const) {
      const g = m.creerGeste();
      g.pose(1, 150, 300, 10);
      g.pose(2, 250, 500, 10);
      const s = glisser(g, 1, 150, 300, 0, dy1).avance + glisser(g, 2, 250, 500, 0, dy2).avance;
      expect(s).toBeGreaterThan(0.5);
      expect(g.leve(2)).toBe(false);
      expect(glisser(g, 1, 150, 300 + dy1, 100, 0)).toEqual({ avance: 0, tourne: 0, penche: 0 });
      expect(g.leve(1)).toBe(false);
    }
  });

  it('geste annulé par le téléphone : ni tap, ni marche', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 400, 10);
    g.annule();
    expect(g.vitesse).toBe(0);
    expect(g.leve(1)).toBe(false);
  });

  it('un coup de doigt n’avance jamais d’un bond : plafonné à chaque image, arrêté doigt levé', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 700, 10);
    g.bouge(1, 200, 680);
    g.bouge(1, 200, 250);
    const une = g.image(1 / 60);
    expect(une).toBeGreaterThan(0.03);
    expect(une).toBeLessThan(0.15);
    // Une image très en retard ne fait pas un bond non plus.
    expect(g.image(2)).toBeLessThan(0.5);
    g.leve(1);
    expect(g.image(1 / 60)).toBe(0);
  });

  it('doigt tenu : on marche à chaque image ; revenu à son départ : on ne marche plus', () => {
    const g = m.creerGeste();
    g.pose(1, 200, 600, 10);
    glisser(g, 1, 200, 600, 0, -200);
    for (let i = 0; i < 60; i += 1) g.image(1 / 60);
    expect(g.image(1 / 60) * 60).toBeCloseTo(g.vitesse, 3);
    glisser(g, 1, 200, 400, 0, 190);
    for (let i = 0; i < 60; i += 1) g.image(1 / 60);
    expect(g.image(1 / 60)).toBe(0);
  });
});
