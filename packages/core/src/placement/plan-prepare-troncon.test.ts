/**
 * T112 relecture : à côté de `chapelles`, une sous-zone d'une serre à grille peut dire son tronçon (`troncon`, entier de 1 au nombre de
 * tronçons de la grille ; absent du plan lu quand le fichier ne le donne pas), pour que la serre à légumes (3 tronçons) se réimporte en module. Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { lirePlanPrepare, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

function exemple(): Objet {
  return {
    format: 'planifications/plan',
    version: 1,
    nom: 'Serre à légumes fictive',
    batiments: [
      { ref: 'b1', nom: 'Serre', type: 'serre_chapelle', x: 66.95, y: 28.8, longueurM: 133.9, largeurM: 57.6, hauteurM: 6, orientationDeg: 90, zone: 'z1',
        grille: { nb_chapelles: 6, nb_troncons: 3, largeur_allee_m: 4.7 } },
    ],
    zones: [
      { ref: 'z1', nom: 'Serre', typeAbri: 'serre', contour: [[0, 0], [133.9, 0], [133.9, 57.6], [0, 57.6]] },
      { ref: 'z2', nom: 'F1', parent: 'z1', chapelles: '1', troncon: 1, contour: [[0, 0], [41.5, 0], [41.5, 9.6], [0, 9.6]] },
      { ref: 'z3', nom: 'E6', parent: 'z1', chapelles: '6', troncon: 3, contour: [[92.4, 48], [133.9, 48], [133.9, 57.6], [92.4, 57.6]] },
      { ref: 'z4', nom: 'Sans tronçon', parent: 'z1', chapelles: '2', contour: [[0, 9.6], [41.5, 9.6], [41.5, 19.2], [0, 19.2]] },
    ],
    planches: [],
  };
}

const lire = (o: Objet): ReturnType<typeof lirePlanPrepare> => lirePlanPrepare(JSON.stringify(o));
function plan(o: Objet): PlanPrepare {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}
const erreurs = (o: Objet): readonly string[] => {
  const r = lire(o);
  return r.ok ? [] : r.erreurs;
};
function avecTroncon(valeur: unknown): Objet {
  const o = exemple();
  (o.zones as Objet[])[2] = { ...(o.zones as Objet[])[2], troncon: valeur };
  return o;
}
const tronconDe = (p: PlanPrepare, i: number): unknown => (p.zones[i] as unknown as { troncon?: unknown }).troncon;

describe('T112 relecture : `troncon` dans le fichier de plan', () => {
  // Absent du fichier : absent du plan lu (pas null), pour que la lecture exacte de l'exemple de T95 reste vraie.
  it('lu quand il est donné ; absent sinon', () => {
    const p = plan(exemple());
    expect(tronconDe(p, 0)).toBeUndefined();
    expect(tronconDe(p, 1)).toBe(1);
    expect(tronconDe(p, 2)).toBe(3);
    expect(tronconDe(p, 3)).toBeUndefined();
  });

  it.each([0, -1, 1.5, '2', true])('%s est refusé, avec le chemin zones[2].troncon', (v) => {
    expect(erreurs(avecTroncon(v)).some((l) => l.startsWith('zones[2].troncon'))).toBe(true);
  });

  it('au-delà des 3 tronçons de la grille : refusé, le message donne 3', () => {
    const e = erreurs(avecTroncon(4)).filter((l) => l.startsWith('zones[2].troncon'));
    expect(e).toHaveLength(1);
    expect(e[0]).toContain('3');
  });

  it('sur une zone qui n’est pas sous une serre à grille : refusé', () => {
    const o = exemple();
    (o.zones as Objet[]).push({ ref: 'z9', nom: 'Parcelle', troncon: 1, contour: [[200, 0], [220, 0], [220, 20], [200, 20]] });
    expect(erreurs(o).some((l) => l.startsWith('zones[4].troncon'))).toBe(true);
  });
});
