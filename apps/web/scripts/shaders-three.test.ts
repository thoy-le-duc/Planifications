/**
 * T180 — three livre ses shaders avec leur indentation et leurs lignes vides : un bon kilo compressé dans le morceau 3D, pour rien.
 * Le build les retire, et rien d'autre.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allegerShaders, estShadersDeThree } from './shaders-three.ts';

const dossierThree = dirname(createRequire(import.meta.url).resolve('three'));
const FICHIERS = ['three.module.js', 'three.core.js'];
/** Le code tel que la carte graphique le lit : toute suite de fins de ligne et de tabulations vaut un seul blanc. */
const mots = (code: string): string => code.replace(/(\\[nt])+/g, ' ');

describe('T180 : les shaders de three sans indentation', () => {
  it('retire l’indentation et les lignes vides, garde une ligne par instruction et les blancs dans la ligne', () => {
    const avant = String.raw`const a = "#ifdef X\n\n\tfloat\tx = 1.0;\n\t\n\t\ty += x;\n#endif";`;
    expect(allegerShaders(avant)).toBe(String.raw`const a = "#ifdef X\nfloat\tx = 1.0;\ny += x;\n#endif";`);
  });

  it('ne touche pas au code lui-même (vraies fins de ligne et tabulations)', () => {
    const code = 'function f() {\n\n\treturn 1;\n}\n';
    expect(allegerShaders(code)).toBe(code);
  });

  for (const nom of FICHIERS) {
    it(`${nom} : seuls des blancs de début de ligne disparaissent`, () => {
      const avant = readFileSync(join(dossierThree, nom), 'utf8');
      const apres = allegerShaders(avant);
      expect(apres).not.toMatch(/\\n\\[nt]/);
      expect(mots(apres) === mots(avant), 'mêmes mots, dans le même ordre').toBe(true);
    });
  }

  it('vise les fichiers de three, et eux seuls', () => {
    for (const nom of FICHIERS) expect(estShadersDeThree(join(dossierThree, nom))).toBe(true);
    expect(estShadersDeThree('/x/node_modules/autre/build/three.module.js')).toBe(false);
    expect(estShadersDeThree('/x/apps/web/src/ecrans/plan3d/matieres-3d.ts')).toBe(false);
  });
});
