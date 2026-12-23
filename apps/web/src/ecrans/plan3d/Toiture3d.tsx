/**
 * T128 — les serres en verre et les panneaux solaires dans la scène fiber (./toiture.ts) : un maillage opaque (panneaux, soubassements)
 * et un maillage de verre, pour toute la ferme. Chargé avec la ferme animée (./ferme-animee.ts), après la première image.
 *
 * L'effacement de la toiture passe par la transparence de chaque sommet : chaque serre s'efface selon sa propre distance, sans maillage ni
 * programme de plus. Les deux matières se dessinent en une passe (`forceSinglePass`) ; le verre n'écrit pas la profondeur. Les joints
 * entre panneaux et entre vitres sont calculés à la largeur du pixel (`fwidth`) et se fondent en une teinte moyenne quand ils
 * deviennent plus fins que lui : ni moiré ni scintillement de loin.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, type Mesh, type WebGLProgramParametersWithUniforms } from 'three';
import { serreAutour } from './detail-abris.ts';
import { CIEL_REFLETE } from './matieres-3d.ts';
import type { BatimentScene } from './scene.ts';
import { distanceAuToit, maillagesToiture, OPACITE_VERRE, opaciteToiture, opaciteVerreDuToit, TEINTE_PANNEAU, TEINTE_SOUBASSEMENT, TEINTE_VERRE, type Maillage, type Plage } from './toiture.ts';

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
function matiere(cle: string, epaisseur: string, apres: string): { readonly onBeforeCompile: (s: WebGLProgramParametersWithUniforms) => void; readonly customProgramCacheKey: () => string } {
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
const MATIERE_OPAQUE = matiere('toiture', '0.08', `  outgoingLight = mix( outgoingLight, uCiel * 0.8, clamp( 0.6 * joint + ( gl_FrontFacing ? 0.45 : 0.1 ) * rasant, 0.0, 0.8 ) );`);
/** Le verre prend la couleur du ciel et devient moins transparent en vue rasante et sur ses montants. */
const MATIERE_VERRE = matiere('verre', '0.05', `  outgoingLight = mix( outgoingLight, uCiel, 0.15 + 0.6 * rasant );\n  diffuseColor.a *= 1.0 + 1.5 * max( rasant, joint );`);

type Rvb = readonly [number, number, number];
function composantes(teinte: number | string): Rvb {
  const { r, g, b } = new Color(teinte);
  return [r, g, b];
}
const [PANNEAU, SOUBASSEMENT, VERRE] = [composantes(TEINTE_PANNEAU), composantes(TEINTE_SOUBASSEMENT), composantes(TEINTE_VERRE)];

function geometrieDe(m: Maillage): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(m.positions), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(m.normales), 3));
  g.setAttribute('joint', new BufferAttribute(new Float32Array(m.cases), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array((m.positions.length / 3) * 4).fill(1), 4));
  return g;
}

/** Peint les sommets d'une plage : sa teinte et sa transparence. Faux : ils l'avaient déjà. */
function peindre(g: BufferGeometry, debut: number, fin: number, [r, v, b]: Rvb, opacite: number): boolean {
  const couleurs = g.getAttribute('color');
  if (fin <= debut || (couleurs.getW(debut) === Math.fround(opacite) && couleurs.getX(debut) === Math.fround(r) && couleurs.getY(debut) === Math.fround(v))) return false;
  for (let i = debut; i < fin; i += 1) couleurs.setXYZW(i, r, v, b, opacite);
  couleurs.needsUpdate = true;
  return true;
}

export interface ProprietesToiture3d {
  readonly batiments: readonly BatimentScene[];
  /** Filtre « Serres » : la couleur de chaque bâtiment ; nul : filtre éteint. */
  readonly couleurs: ReadonlyMap<string, string> | null;
  /** Une planche est choisie : aucun toit ne doit la cacher. */
  readonly plancheChoisie: boolean;
  /** Qualité « Belle » : les panneaux portent leur ombre. */
  readonly belle: boolean;
}

export function Toiture3d({ batiments, couleurs, plancheChoisie, belle }: ProprietesToiture3d) {
  const invalider = useThree((s) => s.invalidate);
  const { formes, plages, vitrees } = useMemo(() => {
    const { opaque, verre } = maillagesToiture(batiments);
    return { formes: { opaque: geometrieDe(opaque), verre: geometrieDe(verre) }, plages: { opaque: opaque.plages, verre: verre.plages }, vitrees: verre.plages.map((p) => p.batiment) };
  }, [batiments]);
  useEffect(
    () => () => {
      formes.opaque.dispose();
      formes.verre.dispose();
    },
    [formes],
  );
  // Une autre planche, un autre filtre : l'image suivante repeint.
  useLayoutEffect(invalider, [formes, couleurs, plancheChoisie, invalider]);
  const mOpaque = useRef<Mesh>(null);

  useFrame(({ camera }) => {
    const dessous = serreAutour(vitrees, camera.position, 0);
    let ombre = false;
    /** La part du toit qui se voit ; le pan de panneaux d'un hangar, qui ne cache aucune planche, reste. */
    const part = ({ batiment: b }: Plage): number => (b.forme === 'volume' ? 1 : opaciteToiture({ distanceM: distanceAuToit(b, camera.position), dedans: dessous === b.id, plancheChoisie }));
    const teinteDe = (b: BatimentScene): Rvb | null => {
      const c = couleurs?.get(b.id);
      return c === undefined ? null : composantes(c);
    };
    for (const p of plages.opaque) {
      const o = part(p);
      ombre ||= o > 0.5;
      peindre(formes.opaque, p.debut, p.toit, SOUBASSEMENT, 1);
      peindre(formes.opaque, p.toit, p.cheneaux, (p.batiment.forme === 'volume' ? null : teinteDe(p.batiment)) ?? PANNEAU, o);
      peindre(formes.opaque, p.cheneaux, p.fin, SOUBASSEMENT, o);
    }
    for (const p of plages.verre) {
      const teinte = teinteDe(p.batiment);
      const dedans = dessous === p.batiment.id;
      // Filtre « Serres » : une teinte lisible, comme les bâches.
      peindre(formes.verre, p.debut, p.toit, teinte ?? VERRE, teinte === null ? (dedans ? opaciteVerreDuToit(1, true) : OPACITE_VERRE) : 0.55);
      peindre(formes.verre, p.toit, p.fin, teinte ?? VERRE, teinte === null ? opaciteVerreDuToit(part(p), dedans) : 0.55 * part(p));
    }
    if (mOpaque.current !== null) mOpaque.current.castShadow = belle && ombre;
  });

  return (
    <>
      {plages.opaque.length > 0 && (
        <mesh ref={mOpaque} geometry={formes.opaque} frustumCulled={false}>
          <meshLambertMaterial vertexColors transparent alphaTest={0.01} side={DoubleSide} forceSinglePass {...MATIERE_OPAQUE} />
        </mesh>
      )}
      {plages.verre.length > 0 && (
        <mesh geometry={formes.verre} frustumCulled={false} renderOrder={1}>
          <meshLambertMaterial vertexColors transparent alphaTest={0.01} depthWrite={false} side={DoubleSide} forceSinglePass {...MATIERE_VERRE} />
        </mesh>
      )}
    </>
  );
}
