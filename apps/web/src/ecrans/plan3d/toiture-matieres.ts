/** T128 — les matières de la toiture (./Toiture3d.tsx) : quelques lignes ajoutées aux matériaux de three, aucun appel de dessin de plus. */
import type { WebGLProgramParametersWithUniforms } from 'three';
import { CIEL_REFLETE } from './matieres-3d.ts';

export interface Matiere {
  readonly onBeforeCompile: (s: WebGLProgramParametersWithUniforms) => void;
  readonly customProgramCacheKey: () => string;
}

const COMMUN_SOMMET = '#include <common>\nattribute vec2 joint;\nvarying vec2 vJoint;';
const COMMUN_PIXEL = `#include <common>
varying vec2 vJoint;
uniform vec3 uCiel;
float joints() {
  vec2 w = max( fwidth( vJoint ), vec2( 1e-4 ) );
  vec2 d = abs( fract( vJoint - 0.5 ) - 0.5 );
  vec2 l = clamp( ( EPAISSEUR + w ) * 0.5 - d, vec2( 0.0 ), min( w, vec2( EPAISSEUR ) ) ) / w;
  l = mix( l, vec2( EPAISSEUR ), smoothstep( 0.4, 1.0, w ) );
  return 1.0 - ( 1.0 - l.x ) * ( 1.0 - l.y );
}`;

/** `apres` : ce que devient la couleur éclairée (joints, reflet du ciel en vue rasante). */
function matiere(cle: string, epaisseur: string, apres: string): Matiere {
  return {
    onBeforeCompile: (s) => {
      s.uniforms.uCiel = CIEL_REFLETE;
      s.vertexShader = s.vertexShader.replace('#include <common>', COMMUN_SOMMET).replace('#include <begin_vertex>', '#include <begin_vertex>\nvJoint = joint;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#define EPAISSEUR ${epaisseur}\n${COMMUN_PIXEL}`)
        .replace('#include <opaque_fragment>', `{\n  float rasant = pow( max( 0.0, 1.0 - abs( dot( normalize( vViewPosition ), normal ) ) ), 2.5 );\n  float joint = joints();\n${apres}\n}\n#include <opaque_fragment>`);
    },
    customProgramCacheKey: () => cle,
  };
}
/**
 * Les panneaux s'effacent par trame : chaque pixel est plein ou absent, selon l'opacité du sommet et un grain fixe à l'écran. La profondeur
 * reste juste pendant le fondu (rien ne disparaît derrière un panneau à demi effacé), sans tri, et chaque bâtiment a son propre fondu.
 */
export const MATIERE_OPAQUE = matiere('toiture', '0.08', `  if ( vColor.a <= fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;\n  outgoingLight = mix( outgoingLight, uCiel * 0.8, clamp( 0.6 * joint + ( gl_FrontFacing ? 0.45 : 0.1 ) * rasant, 0.0, 0.8 ) );`);
/** Le verre prend la couleur du ciel et devient moins transparent en vue rasante et sur ses montants. */
export const MATIERE_VERRE = matiere('verre', '0.05', `  outgoingLight = mix( outgoingLight, uCiel, 0.15 + 0.6 * rasant );\n  diffuseColor.a *= 1.0 + 1.5 * max( rasant, joint );`);

/** L'ombre portée suit l'effacement de chaque bâtiment : un sommet à moitié effacé n'en porte plus. */
export const MATIERE_OMBRE: Matiere = {
  onBeforeCompile: (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;\nvarying float vOmbre;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOmbre = color.a;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOmbre;').replace('#include <clipping_planes_fragment>', 'if ( vOmbre < 0.5 ) discard;\n#include <clipping_planes_fragment>');
  },
  customProgramCacheKey: () => 'ombre-toiture',
};
