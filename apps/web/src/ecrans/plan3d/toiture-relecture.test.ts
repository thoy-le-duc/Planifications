/** T128, relecture — l'ombre et le fondu suivent chaque bâtiment, l'aspect d'attente est celui d'avant, les faîtières s'effacent avec le toit (serres fictives). */
import { ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Couverture } from '@planif/core/placement';
import type { BatimentPlan, Plan } from '../plan/calculs.ts';
import { detailAbri } from './detail-abris.ts';
import * as scenes from './scene.ts';
import { maillagesToiture } from './toiture.ts';

interface Matiere { readonly onBeforeCompile: (s: WebGLProgramParametersWithUniforms) => void }
const CHEMIN = './toiture-matieres.ts';
let m: { readonly MATIERE_OPAQUE?: Matiere; readonly MATIERE_OMBRE?: Matiere; readonly MATIERE_VERRE?: Matiere } = {};
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN).catch(() => ({}))) as typeof m;
});
const attente = scenes as unknown as { readonly sousBache?: (b: scenes.BatimentScene) => scenes.BatimentScene };

function bati(type: BatimentPlan['type'], couverture?: Couverture): scenes.BatimentScene {
  const b: BatimentPlan = { id: 'b', nom: 'B', type, longueurM: 40, largeurM: 28.8, hauteurM: 6, centre: { x: 5, y: 3 }, orientationDeg: 30, zoneId: null, ...(type === 'serre_chapelle' ? { nbChapelles: 3 } : {}), ...(couverture && { couverture }) };
  const [s] = scenes.versScene({ semaines: [{ libelle: 'S1' }], lignes: [], batiments: [b] } as unknown as Plan, 0).batiments;
  if (s === undefined) throw new Error('bâtiment absent de la scène');
  return s;
}
function programme(matiere: Matiere | undefined, base: 'depth' | 'lambert'): { readonly sommet: string; readonly pixel: string } {
  expect(matiere, './toiture-matieres.ts').toBeDefined();
  const s = { uniforms: {}, vertexShader: ShaderLib[base].vertexShader, fragmentShader: ShaderLib[base].fragmentShader };
  matiere?.onBeforeCompile(s as unknown as WebGLProgramParametersWithUniforms);
  return { sommet: s.vertexShader, pixel: s.fragmentShader };
}

describe('T128 relecture', () => {
  it('l’ombre lit l’opacité de chaque sommet : un toit effacé n’en porte pas, celui d’à côté garde la sienne', () => {
    const { sommet, pixel } = programme(m.MATIERE_OMBRE, 'depth');
    expect(sommet).toMatch(/attribute vec4 color;/);
    expect(sommet).toMatch(/vOmbre = color\.a;/);
    expect(pixel).toMatch(/if \( vOmbre < 0\.5 \) discard;/);
  });
  it('les panneaux s’effacent par trame : chaque pixel est plein (il écrit la profondeur) ou absent, jamais à demi', () => {
    expect(programme(m.MATIERE_OPAQUE, 'lambert').pixel).toMatch(/if \( vColor\.a <= .+ \) discard;/);
    expect(programme(m.MATIERE_VERRE, 'lambert').pixel).not.toMatch(/vColor\.a <=/);
  });
  it('en attendant le morceau de la toiture : exactement la serre sous bâche d’avant', () => {
    for (const type of ['serre_chapelle', 'serre_tunnel'] as const) {
      for (const c of ['verre', 'verre_solaire'] as const) expect(attente.sousBache?.(bati(type, c)), `${type} ${c}`).toEqual(bati(type));
    }
    const [bache, hangar] = [bati('serre_tunnel', 'bache'), bati('hangar', 'solaire')];
    expect(attente.sousBache?.(bache)).toBe(bache);
    expect(attente.sousBache?.(hangar)).toBe(hangar);
  });
  it('les faîtières d’une serre en verre sont dans la partie qui s’efface, plus dans la structure fixe', () => {
    const b = bati('serre_chapelle', 'verre');
    expect(detailAbri(b).pieces.filter((p) => p.sorte === 'faitiere')).toEqual([]);
    const { opaque } = maillagesToiture([b]);
    const [p] = opaque.plages;
    const hauteurs = Array.from({ length: opaque.positions.length / 3 }, (_, i) => opaque.positions[3 * i + 1] ?? NaN);
    const auFaitage = hauteurs.flatMap((y, i) => (y >= 5.95 ? [i] : []));
    expect(auFaitage).toHaveLength(3 * 6);
    expect(Math.min(...auFaitage)).toBeGreaterThanOrEqual(p?.toit ?? Infinity);
  });
});
