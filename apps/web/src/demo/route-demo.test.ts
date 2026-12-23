/**
 * Tests d'acceptation T133 (critère 8) : la démo reçoit une vraie route, et des voitures y passent.
 */
import { describe, expect, it } from 'vitest';
import type { ModuleCalculsPlan } from '../ecrans/plan/test/contrat.ts';
import type { Plan } from '../ecrans/plan/calculs.ts';
import { el, etatDuVehicule, genererCirculation } from '../ecrans/plan3d/circulation.ts';
import { versScene } from '../ecrans/plan3d/scene.ts';
import { lignesDeLaDemo } from './remplir.ts';

const JOUR = '2026-09-30';

describe('T133 : la route de la démo', () => {
  it('un chemin de nature « route » ; les autres sont des chemins ou des passages', () => {
    const chemins = lignesDeLaDemo(JOUR, new Date('2026-09-30T08:00:00.000Z')).get('chemin') ?? [];
    expect(chemins.filter((c) => c.nature === 'route').map((c) => c.nom)).toEqual(['Route']);
    for (const c of chemins) expect([null, undefined, 'route', 'chemin', 'piste']).toContain(c.nature);
  });

  it('des voitures de passage y roulent, et au moins une va au magasin', async () => {
    const calculs = (await import(/* @vite-ignore */ '../ecrans/plan/calculs.ts')) as ModuleCalculsPlan;
    const t = lignesDeLaDemo(JOUR, new Date('2026-09-30T08:00:00.000Z'));
    const g = (k: string) => t.get(k) ?? [];
    const s = g('saison').find((l) => l.nom === '2026');
    const donnees = { zone: g('zone'), emplacement: g('emplacement'), occupation: g('occupation'), serie: g('serie'), plantation: g('plantation'), espece: g('espece'), variete: g('variete'), famille: g('famille'), batiment: g('batiment'), chemin: g('chemin') };
    const plan = calculs.construirePlan(donnees, { saison: { id: String(s?.id), nom: '2026', debut: String(s?.debut), fin: String(s?.fin) }, aujourdhui: JOUR }) as unknown as Plan;
    const scene = versScene(plan, plan.semaineCourante ?? 0);
    const c = genererCirculation(scene, 'demo');
    const route = (scene.chemins ?? []).find((ch) => (ch as { nature?: string }).nature === 'route');
    expect(route, 'la scène a une route').toBeDefined();
    const passage = c.vehicules.filter((v) => v.sorte === 'voiture' && !v.versMagasin);
    expect(passage.length).toBeGreaterThanOrEqual(1);
    expect(c.vehicules.some((v) => v.versMagasin)).toBe(true);
    const g0 = el(route?.segments ?? [], 0);
    const [ux, uz] = [Math.sin(g0.angle), Math.cos(g0.angle)];
    for (const v of passage) {
      for (let i = 0; i <= 200; i += 1) {
        const p = etatDuVehicule(c, v, i);
        expect(Math.abs((p.x - g0.cx) * uz - (p.z - g0.cz) * ux), `${v.id} hors de la route`).toBeLessThanOrEqual((route?.largeur ?? 0) / 2);
      }
    }
  });
});
