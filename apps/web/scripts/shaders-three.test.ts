/**
 * T180 — three livre ses shaders avec leur indentation et leurs lignes vides : un bon kilo compressé dans le morceau 3D, pour rien.
 * Le build les retire, et rien d'autre.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { allegerShaders, estShadersDeThree } from './shaders-three.ts';

const dossierThree = dirname(createRequire(import.meta.url).resolve('three'));
const FICHIERS = ['three.module.js', 'three.core.js'];
/** Le code tel que la carte graphique le lit : les blancs ne comptent que pour séparer deux mots. */
const mots = (code: string): string => code.replace(/(\\[nt]|\s)+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')');

/** Les directives du préprocesseur, dans l'ordre, et pour chacune : est-elle en début de ligne (écrite ou vraie) ? */
function directives(code: string): string[] {
  return [...code.matchAll(/#(?:include|ifdef|ifndef|if|elif|else|endif|define|undef|pragma|extension|version)\b/g)].map((d) => {
    const avant = code.slice(Math.max(0, d.index - 200), d.index).replace(/(?:\\t|\t| )+$/, '');
    return `${d[0]} ${/(?:\\n|\n|["'`])$/.test(avant) ? 'en début de ligne' : 'dans la ligne'}`;
  });
}

/** Gain compressé minimal (Kio) sur les fichiers tels que three les publie : en dessous, la transformation n'agit plus. */
const GAIN_MIN_KIO = 1;

describe('T180 : les shaders de three sans indentation', () => {
  it('retire l’indentation et les lignes vides, garde une ligne par instruction et les blancs dans la ligne', () => {
    const avant = String.raw`const a = "#ifdef X\n\n\tfloat\tx = 1.0;\n\t\n\t\ty += x;\n#endif";`;
    expect(allegerShaders(avant)).toBe(String.raw`const a = "#ifdef X\nfloat\tx = 1.0;\ny += x;\n#endif";`);
  });

  it('dans un shader constant de three, resserre les parenthèses ; ailleurs, non', () => {
    const shader = String.raw`const uv_vertex = "#define f( a ) g( a )\n\tvUv = ( m * vec3( uv, 1 ) ).xy;";`;
    expect(allegerShaders(shader)).toBe(String.raw`const uv_vertex = "#define f(a) g(a)\nvUv = (m * vec3(uv, 1)).xy;";`);
    const message = "console.warn( 'THREE ( x )' );";
    expect(allegerShaders(message)).toBe(message);
  });

  it('retire aussi l’indentation des shaders écrits en gabarit', () => {
    const avant = 'f( /* glsl */`\n\n\t\tvoid main() {\n\n\t\t\tx;\n\t\t}\n\t` );';
    expect(allegerShaders(avant)).toBe('f( /* glsl */`\nvoid main() {\nx;\n}\n` );');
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

  // Une mise à jour de three qui range ses shaders autrement doit faire rougir ici, pas désactiver le gain en silence.
  it('sur les vrais fichiers de three, le gain reste là', () => {
    const gain = FICHIERS.reduce((somme, nom) => {
      const avant = readFileSync(join(dossierThree, nom), 'utf8');
      return somme + (gzipSync(avant).length - gzipSync(allegerShaders(avant)).length) / 1024;
    }, 0);
    expect(gain, `gain compressé : ${gain.toFixed(2)} Kio`).toBeGreaterThanOrEqual(GAIN_MIN_KIO);
  });

  it('mêmes directives, dans le même ordre, et celles en début de ligne le restent', () => {
    let vues = 0;
    for (const nom of FICHIERS) {
      const avant = readFileSync(join(dossierThree, nom), 'utf8');
      const attendues = directives(avant);
      vues += attendues.filter((d) => d.endsWith('en début de ligne')).length;
      expect(directives(allegerShaders(avant)), nom).toEqual(attendues);
    }
    expect(vues, 'des directives sont bien là (sinon l’essai ne prouve rien)').toBeGreaterThan(500);
  });

  it('vise les fichiers de three, et eux seuls', () => {
    for (const nom of FICHIERS) expect(estShadersDeThree(join(dossierThree, nom))).toBe(true);
    expect(estShadersDeThree('/x/node_modules/autre/build/three.module.js')).toBe(false);
    expect(estShadersDeThree('/x/apps/web/src/ecrans/plan3d/matieres-3d.ts')).toBe(false);
  });
});
