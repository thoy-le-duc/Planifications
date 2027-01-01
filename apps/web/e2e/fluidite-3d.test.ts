/**
 * T137 — le détail de l'image la plus chargée s'ajoute au message d'échec sans rien changer à ce que la mesure additionne : les totaux
 * d'une image restent la somme des rappels `requestAnimationFrame` de même horodatage.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decrireChargees, scriptMesure, type ImageDetaillee } from './fluidite-3d.ts';

/** Une page factice : `rAF` mis en file, et un contexte WebGL2 qui ne dessine rien. */
function pageFactice() {
  const file: ((t: number) => void)[] = [];
  class Contexte {
    readonly canvas = { isConnected: true, dataset: { testid: 'toile-3d' } };
    drawArrays(...args: readonly number[]): number {
      return args.length;
    }
  }
  const fenetre: {
    requestAnimationFrame: (r: (t: number) => void) => number;
    WebGL2RenderingContext: typeof Contexte;
    __fluiditeDemarrer?: () => void;
    __fluiditeArreter?: () => (ImageDetaillee & { js: number })[];
  } = { requestAnimationFrame: (r) => file.push(r), WebGL2RenderingContext: Contexte };
  vi.stubGlobal('window', fenetre);
  scriptMesure();
  const gl = new Contexte();
  /** Un rappel qui dessine `fois` fois un triangle, servi à l'horodatage `t`. */
  const rappel = (t: number, fois: number): void => {
    fenetre.requestAnimationFrame(() => {
      for (let i = 0; i < fois; i += 1) gl.drawArrays(4, 0, 3);
    });
    file.shift()?.(t);
  };
  const tachePassee = () => new Promise<void>((fini) => setTimeout(fini, 20));
  return { fenetre, rappel, tachePassee };
}

describe('T137 : détail de l’image la plus chargée', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('les totaux restent la somme des rappels de même horodatage ; les rappels sans dessin ne sont pas détaillés', async () => {
    const { fenetre, rappel, tachePassee } = pageFactice();
    fenetre.__fluiditeDemarrer?.();
    rappel(16, 2);
    rappel(16, 0);
    rappel(16, 3);
    await tachePassee();
    rappel(16, 4);
    rappel(33, 1);
    const images = fenetre.__fluiditeArreter?.() ?? [];
    expect(images.map((i) => [i.appels, i.triangles])).toEqual([[9, 9], [1, 1]]);
    expect(images[0]?.rappels.map((r) => r.appels)).toEqual([2, 3, 4]);
    expect(images[0]?.rappels.map((r) => r.toile)).toEqual(Array(3).fill('toile 1 toile-3d'));
    const [a, b, c] = images[0]?.rappels ?? [];
    expect(a?.tache).toBe(b?.tache);
    expect(c?.tache).toBeGreaterThan(b?.tache ?? Number.NaN);
  });

  it('dit combien de rappels ont dessiné, ce que chacun a dessiné et ce qui les sépare', () => {
    const r = { appels: 19, triangles: 30_000, toile: 'toile 1 toile-3d', toiles: 1 };
    const texte = decrireChargees([
      { appels: 38, triangles: 60_000, rappels: [{ ...r, debut: 10, fin: 11, tache: 4 }, { ...r, debut: 19.5, fin: 20, tache: 5 }] },
      { appels: 19, triangles: 30_000, rappels: [{ ...r, debut: 40, fin: 41, tache: 6 }] },
    ]);
    expect(texte).toContain('38 appels, 60000 triangles, 2 rappel(s) ayant dessiné');
    expect(texte).toContain('2. 19 appels, 30000 triangles, 0.50 ms, toile 1 toile-3d (1 dans la page), 8.50 ms après le précédent, tâche passée entre les deux : oui');
    expect(texte).not.toContain('en triangles');
    expect(decrireChargees([])).toBe('');
  });
});
