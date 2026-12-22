/**
 * T122b (règle 4) — les matières de la vue 3D : le sol (herbe, sable, terre) et les bâches des serres, en quelques lignes ajoutées aux
 * matériaux de three. Aucun appel de dessin ni triangle de plus.
 *   - le sol garde ses couleurs par sommet (T101) ; une petite texture de grain (./texture-sol.ts), lue à quatre tailles, y met des touffes,
 *     des mottes et de grandes taches. Les niveaux de la texture (mipmaps) l'effacent de loin : ni moiré ni scintillement ;
 *   - la bâche laisse voir les cultures de face et prend le reflet du ciel en vue rasante, avec un éclat au soleil : on lit un film
 *     tendu, pas un fil de fer.
 */
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, type WebGLProgramParametersWithUniforms } from 'three';
import { COTE_GRAIN, grainDuSol } from './texture-sol.ts';

/** Une seule texture pour toute la page : elle se renvoie d'elle-même à la carte graphique d'une nouvelle toile. */
let grain: DataTexture | null = null;
function textureGrain(): DataTexture {
  if (grain === null) {
    grain = new DataTexture(grainDuSol(), COTE_GRAIN, COTE_GRAIN);
    grain.wrapS = grain.wrapT = RepeatWrapping;
    grain.magFilter = LinearFilter;
    grain.minFilter = LinearMipmapLinearFilter;
    grain.generateMipmaps = true;
    grain.anisotropy = 4;
    grain.needsUpdate = true;
  }
  return grain;
}

const POSITION_MONDE = `
#include <begin_vertex>
vec4 solPos = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
solPos = instanceMatrix * solPos;
#endif
vSol = ( modelMatrix * solPos ).xz;`;

/** L'herbe se reconnaît à son vert dominant ; le reste (sable, terre, gravier) prend le grain de la terre. */
const GRAIN = `
#include <color_fragment>
{
  vec3 gFin = texture2D( uGrain, mat2( 0.8, 0.6, -0.6, 0.8 ) * vSol / 5.5 ).rgb;
  float brins = texture2D( uGrain, mat2( 0.9, -0.436, 0.436, 0.9 ) * vSol / 1.9 ).r - 0.5;
  vec3 gMoyen = texture2D( uGrain, vSol.yx / 23.0 + 0.37 ).rgb;
  float tache = texture2D( uGrain, vSol / 97.0 ).b - 0.5;
  float vert = smoothstep( 0.02, 0.16, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) );
  float herbe = ( gFin.r - 0.5 ) * 0.5 + brins * 0.45 + ( gMoyen.r - 0.5 ) * 0.42 + tache * 0.35;
  float terre = ( gFin.g - 0.5 ) * 0.3 + ( gMoyen.g - 0.5 ) * 0.2;
  diffuseColor.rgb *= 1.0 + mix( terre, herbe, vert );
  diffuseColor.rgb += vert * herbe * vec3( 0.075, 0.03, -0.02 );
}`;

/** Le sol : à poser sur un matériau à couleurs par sommet (`onBeforeCompile`). */
export function matiereSol(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uGrain = { value: textureGrain() };
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSol;').replace('#include <begin_vertex>', POSITION_MONDE);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSol;\nuniform sampler2D uGrain;').replace('#include <color_fragment>', GRAIN);
}
export const cleMatiereSol = (): string => 'sol-t122b';

/** La couleur du ciel que la bâche renvoie : partagée, mise à jour avec la lumière. */
const CIEL_REFLETE = { value: new Color(1, 1, 1) };
export function fixerCielReflete(couleur: Color, force: number): void {
  CIEL_REFLETE.value.copy(couleur).multiplyScalar(force);
}

const REFLET = `
{
  float face = abs( dot( normalize( vViewPosition ), normal ) );
  float rasant = pow( 1.0 - face, 2.2 );
  outgoingLight = mix( outgoingLight, uCiel, 0.25 + 0.6 * rasant );
  diffuseColor.a = min( 0.92, diffuseColor.a * ( 0.55 + 2.1 * rasant ) + dot( totalSpecular, vec3( 0.3 ) ) );
}
#include <opaque_fragment>`;

export function matiereBache(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uCiel = CIEL_REFLETE;
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uCiel;').replace('#include <opaque_fragment>', REFLET);
}
export const cleMatiereBache = (): string => 'bache-t122b';
