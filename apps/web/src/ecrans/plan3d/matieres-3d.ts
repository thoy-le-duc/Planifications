/**
 * T122b (règle 4) — les matières de la vue 3D : le sol (herbe, sable, terre) et les bâches des serres, en quelques lignes ajoutées aux
 * matériaux de three. Aucun appel de dessin ni triangle de plus.
 *   - le sol garde ses couleurs par sommet (T101) ; une petite texture de grain (./texture-sol.ts), lue à quatre tailles en « Belle » et une en « Champ », y met des touffes,
 *     des mottes et de grandes taches. Les niveaux de la texture (mipmaps) l'effacent de loin : ni moiré ni scintillement ;
 *   - la bâche laisse voir les cultures de face et prend le reflet du ciel en vue rasante, avec un éclat au soleil : on lit un film
 *     tendu, pas un fil de fer.
 */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, RepeatWrapping, type WebGLProgramParametersWithUniforms } from 'three';
import { COTE_GRAIN, grainDuSol } from './texture-sol.ts';

/** Une texture par qualité pour toute la page : elle se renvoie d'elle-même à la carte graphique d'une nouvelle toile. */
const grains = new Map<boolean, DataTexture>();
function textureGrain(fine: boolean): DataTexture {
  let t = grains.get(fine);
  if (t === undefined) {
    t = new DataTexture(grainDuSol(), COTE_GRAIN, COTE_GRAIN);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = fine ? LinearMipmapLinearFilter : LinearMipmapNearestFilter;
    t.generateMipmaps = true;
    t.anisotropy = fine ? 4 : 1;
    t.needsUpdate = true;
    grains.set(fine, t);
  }
  return t;
}

const POSITION_MONDE = `
#include <begin_vertex>
vec4 solPos = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
solPos = instanceMatrix * solPos;
#endif
vSol.xy = ( modelMatrix * solPos ).xz;`;

/**
 * L'herbe se reconnaît à son vert dominant ; le reste (sable, terre, gravier) prend le grain de la terre. « Champ » ne lit la texture
 * qu'une fois : le sol couvre l'écran, chaque lecture s'y paie (rendu logiciel, processeur par image : 23 ms sans grain, 63 avec quatre).
 */
const FINE = `
  vec2 p = mat2( 0.8, 0.6, -0.6, 0.8 ) * vSol.xy;
  vec3 gFin = texture2D( uGrain, p / 5.5 ).rgb - 0.5;
  float brins = texture2D( uGrain, p.yx / 1.9 ).r - 0.5;
  float herbe = gFin.r * 0.5 + brins * 0.45 + ( texture2D( uGrain, vSol.yx / 23.0 ).r - 0.5 ) * 0.42 + ( texture2D( uGrain, vSol.xy / 97.0 ).b - 0.5 ) * 0.35;
  float terre = gFin.g * 0.36;
  float sec = smoothstep( 0.06, 0.26, texture2D( uGrain, p / 31.0 ).b - 0.5 );`;
/** T130 : l'herbe se reconnaît à un vert au moins égal au rouge et au-dessus du bleu (le sable et le gravier tirent vers le rouge). */
const estHerbe = (c: string): string => `smoothstep( 0.93, 1.0, ${c}.g / max( ${c}.r, 0.001 ) ) * smoothstep( 0.02, 0.1, ${c}.g - ${c}.b )`;
/** T130 : des places d'herbe sèche, plus jaunes. */
const SECHE = 'vec3( 1.11, 1.02, 0.88 )';
/** Jamais de couleur négative : la conversion vers l'écran est une puissance. */
const GRAIN_FIN = `
#include <color_fragment>
{${FINE}
  float vert = ${estHerbe('diffuseColor')};
  diffuseColor.rgb *= 1.0 + mix( terre, herbe, vert );
  diffuseColor.rgb *= mix( vec3( 1.0 ), ${SECHE}, vert * sec );
  diffuseColor.rgb = max( vec3( 0.0 ), diffuseColor.rgb + vert * herbe * vec3( 0.075, 0.03, -0.02 ) );
}`;
/** « Champ » : la place dans la texture et la force du grain se calculent par sommet ; il reste une lecture par pixel. */
const GRAIN_SIMPLE = `#include <color_fragment>
{
  vec3 g = texture2D( uGrain, vSol.xy ).rgb - 0.5;
  diffuseColor.rgb *= 1.0 + g.r * vSol.z;
  diffuseColor.rgb *= mix( vec3( 1.0 ), ${SECHE}, clamp( ( vSol.z - 0.3 ) / 0.45, 0.0, 1.0 ) * smoothstep( 0.08, 0.3, g.b ) );
}`;
const POSITION_SIMPLE = `${POSITION_MONDE}
vSol.xy = mat2( 0.073, 0.054, -0.054, 0.073 ) * vSol.xy;
vSol.z = 0.3;
#ifdef USE_COLOR
vSol.z += 0.45 * ${estHerbe('vColor')};
#endif`;

/** Le sol : à poser sur un matériau à couleurs (`onBeforeCompile`) ; `fine` : la version de « Belle ». */
export function matiereSol(fine: boolean): { readonly onBeforeCompile: (s: WebGLProgramParametersWithUniforms) => void; readonly customProgramCacheKey: () => string } {
  return fine ? SOL_FIN : SOL_SIMPLE;
}
const sol = (fine: boolean): ReturnType<typeof matiereSol> => ({
  onBeforeCompile: (shader) => {
    shader.uniforms.uGrain = { value: textureGrain(fine) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSol;').replace('#include <begin_vertex>', fine ? POSITION_MONDE : POSITION_SIMPLE);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSol;\nuniform sampler2D uGrain;').replace('#include <color_fragment>', fine ? GRAIN_FIN : GRAIN_SIMPLE);
  },
  customProgramCacheKey: () => fine ? 'sol-fin' : 'sol',
});
const SOL_FIN = sol(true);
const SOL_SIMPLE = sol(false);

/** La couleur du ciel que la bâche renvoie : partagée, mise à jour avec la lumière. */
export const CIEL_REFLETE = { value: new Color(1, 1, 1) };
export function fixerCielReflete(couleur: Color, force: number): void {
  CIEL_REFLETE.value.copy(couleur).multiplyScalar(force);
}

/** `face` peut dépasser 1 d'un cheveu : la puissance d'un négatif n'est pas définie (points noirs ou blancs sur les puces d'Apple). */
const REFLET = `
{
  float face = abs( dot( normalize( vViewPosition ), normal ) );
  float rasant = pow( max( 0.0, 1.0 - face ), 2.2 );
  outgoingLight = mix( outgoingLight, uCiel, 0.25 + 0.6 * rasant );
  diffuseColor.a = min( 0.92, diffuseColor.a * ( 0.55 + 2.1 * rasant ) );
#ifdef STANDARD
  diffuseColor.a = min( 0.92, diffuseColor.a + dot( totalSpecular, vec3( 0.3 ) ) );
#endif
}
#include <opaque_fragment>`;

export function matiereBache(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uCiel = CIEL_REFLETE;
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uCiel;').replace('#include <opaque_fragment>', REFLET);
}
export const cleMatiereBache = (): string => 'bache';
