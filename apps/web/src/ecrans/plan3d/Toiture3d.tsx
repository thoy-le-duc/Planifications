/**
 * T128 — les serres en verre et les panneaux solaires dans la scène fiber (./toiture.ts) : un maillage opaque (panneaux, soubassements)
 * et un maillage de verre, pour toute la ferme. Chargé avec la ferme animée (./ferme-animee.ts), après la première image.
 *
 * L'effacement de la toiture passe par la transparence de chaque sommet : chaque serre s'efface selon sa propre distance, sans maillage ni
 * programme de plus : par trame pour l'opaque, par transparence pour le verre, dessiné en une passe (`forceSinglePass`) sans écrire la profondeur. Les joints
 * entre panneaux et entre vitres sont calculés à la largeur du pixel (`fwidth`) et se fondent en une teinte moyenne quand ils
 * deviennent plus fins que lui : ni moiré ni scintillement de loin.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, type Mesh, MeshDepthMaterial } from 'three';
import { serreAutour } from './detail-abris.ts';
import type { BatimentScene } from './scene.ts';
import { distanceAuToit, maillagesToiture, OPACITE_VERRE, opaciteToiture, opaciteVerreDuToit, TEINTE_PANNEAU, TEINTE_SOUBASSEMENT, TEINTE_VERRE, type Maillage, type Plage } from './toiture.ts';
import { MATIERE_OMBRE, MATIERE_OPAQUE, MATIERE_VERRE } from './toiture-matieres.ts';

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
  /** Les toits qui portent ombre (./toiture-matieres.ts), et combien de fois la liste a changé. */
  const ombres = useRef({ toits: '', version: 1 });
  const ombre = useMemo(() => Object.assign(new MeshDepthMaterial(), MATIERE_OMBRE), []);
  useEffect(() => () => {
    ombre.dispose();
  }, [ombre]);

  useFrame(({ camera }) => {
    const dessous = serreAutour(vitrees, camera.position, 0);
    /** La part du toit qui se voit ; le pan de panneaux d'un hangar, qui ne cache aucune planche, reste. */
    const part = ({ batiment: b }: Plage): number => (b.forme === 'volume' ? 1 : opaciteToiture({ distanceM: distanceAuToit(b, camera.position), dedans: dessous === b.id, plancheChoisie }));
    const teinteDe = (b: BatimentScene): Rvb | null => {
      const c = couleurs?.get(b.id);
      return c === undefined ? null : composantes(c);
    };
    let toits = '';
    for (const p of plages.opaque) {
      const o = part(p);
      toits += o < 0.5 ? '0' : '1';
      peindre(formes.opaque, p.debut, p.toit, SOUBASSEMENT, 1);
      peindre(formes.opaque, p.toit, p.cheneaux, (p.batiment.forme === 'volume' ? null : teinteDe(p.batiment)) ?? PANNEAU, o);
      peindre(formes.opaque, p.cheneaux, p.fin, SOUBASSEMENT, o);
    }
    // Lu par ./toile-3d.ts : les ombres ne se refont que si un toit s'efface ou revient (1 : la pose de la pièce).
    if (ombres.current.toits !== toits && mOpaque.current !== null) {
      ombres.current = { toits, version: ombres.current.version + 1 };
      mOpaque.current.userData.versionOmbre = ombres.current.version;
    }
    for (const p of plages.verre) {
      const teinte = teinteDe(p.batiment);
      const dedans = dessous === p.batiment.id;
      // Filtre « Serres » : une teinte lisible, comme les bâches.
      peindre(formes.verre, p.debut, p.toit, teinte ?? VERRE, teinte === null ? (dedans ? opaciteVerreDuToit(1, true) : OPACITE_VERRE) : 0.55);
      peindre(formes.verre, p.toit, p.fin, teinte ?? VERRE, teinte === null ? opaciteVerreDuToit(part(p), dedans) : 0.55 * part(p));
    }
  });

  return (
    <>
      {plages.opaque.length > 0 && (
        <mesh ref={mOpaque} geometry={formes.opaque} frustumCulled={false} castShadow={belle} customDepthMaterial={ombre}>
          <meshLambertMaterial vertexColors side={DoubleSide} {...MATIERE_OPAQUE} />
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
