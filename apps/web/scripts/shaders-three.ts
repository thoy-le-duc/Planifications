/**
 * T180 — three livre ses shaders tels qu'écrits : une tabulation par niveau et des lignes vides, envoyées à chaque maraîcher qui ouvre
 * la 3D. La carte graphique n'en a pas besoin. Au build, on les retire des textes, sans toucher au code ni aux fins de ligne qui
 * séparent les instructions (`#if`, `#include`).
 */
import type { Plugin } from 'vite';

const FICHIERS_THREE = /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.(module|core)\.js$/;

export const estShadersDeThree = (id: string): boolean => FICHIERS_THREE.test(id);

/** Un shader constant : `const nom = "…";`, seul sur sa ligne (la façon dont three range ses morceaux de shaders). */
const SHADER_CONSTANT = /^(?:const|var) [\w$]+ = ".*";$/gm;
/** Un shader écrit en gabarit, annoncé comme tel. */
const SHADER_EN_GABARIT = /\/\* glsl \*\/`[^`]*`/g;

/**
 * Retire ce que la carte graphique ne lit pas : après une fin de ligne écrite dans un texte, tabulations et lignes vides ; dans un
 * shader constant, les blancs collés à une parenthèse ; dans un shader en gabarit, son indentation.
 */
export const allegerShaders = (code: string): string =>
  code
    .replace(/(\\n)(?:\\[nt])+/g, '$1')
    .replace(SHADER_CONSTANT, (ligne) => ligne.replace(/\( /g, '(').replace(/ \)/g, ')'))
    .replace(SHADER_EN_GABARIT, (gabarit) => gabarit.replace(/\n[\t\n]+/g, '\n'));

export function shadersThree(): Plugin {
  return {
    name: 'planif:shaders-three',
    apply: 'build',
    transform(code, id) {
      return estShadersDeThree(id) ? { code: allegerShaders(code), map: null } : null;
    },
  };
}
