/**
 * T95, compléments du développeur (décisions du chef sur les réserves du testeur) : ce que le fichier permet mais que l'appli
 * refuserait à l'enregistrement est dit dès l'aperçu (`refusDeLAppli`), avec le nom de l'élément et la limite ; liens que la base
 * refuserait (deux bâtiments sur une zone, deux codes égaux dans une zone) refusés à la lecture. Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { PLAFONDS_BATIMENT, elementsTropLoin, lirePlanPrepare, poserPlan, refusDeLAppli, reperesDesZones, zonesSansContour, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

function exemple(): Objet {
  return {
    format: 'planifications/plan',
    version: 1,
    nom: 'Plan fictif',
    batiments: [
      {
        ref: 'b1',
        nom: 'Serre fictive',
        type: 'serre_chapelle',
        x: 60,
        y: 30,
        longueurM: 120,
        largeurM: 57.6,
        hauteurM: 6,
        orientationDeg: 90,
        zone: 'z1',
        grille: { nb_chapelles: 6, nb_troncons: 3, largeur_allee_m: 4.7 },
      },
    ],
    zones: [
      { ref: 'z1', nom: 'Serre fictive', typeAbri: 'serre', contour: [[0, 0], [120, 0], [120, 57.6], [0, 57.6]] },
      { ref: 'z2', nom: 'F1', parent: 'z1', contour: [[0, 0], [38, 0], [38, 9.6], [0, 9.6]] },
      { ref: 'z3', nom: 'Parcelle fictive', typeAbri: 'plein_champ', contour: [[200, 0], [240, 0], [240, 20], [200, 20]] },
    ],
    planches: [{ zone: 'z2', code: 'F1-1', x: 19, y: 1.8, longueurM: 37, largeurM: 1.2, orientationDeg: 90 }],
  };
}

function el(o: Objet, cle: 'batiments' | 'zones' | 'planches', i: number): Objet {
  const l = o[cle];
  const e = Array.isArray(l) ? (l as Objet[])[i] : undefined;
  if (e === undefined) throw new Error(`${cle}[${String(i)}] absent`);
  return e;
}

function plan(o: Objet): PlanPrepare {
  const r = lirePlanPrepare(JSON.stringify(o));
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}

function erreurs(o: Objet): readonly string[] {
  const r = lirePlanPrepare(JSON.stringify(o));
  return r.ok ? [] : r.erreurs;
}

describe('T95 réserve 2 : un bâtiment hors des plafonds de l’appli est refusé dès l’aperçu, avec son nom et la limite', () => {
  it('le plan d’exemple passe', () => {
    expect(refusDeLAppli(plan(exemple()))).toEqual([]);
  });

  it('une longueur de 2 000 m (permise par le fichier) : refusée, « Serre fictive » et 500 m', () => {
    const o = exemple();
    Object.assign(el(o, 'batiments', 0), { longueurM: 2000, grille: null });
    const dit = refusDeLAppli(plan(o));
    expect(dit).toHaveLength(1);
    expect(dit[0]).toMatch(/^batiments\[0\]/);
    expect(dit[0]).toContain('Serre fictive');
    expect(dit[0]).toContain(`${String(PLAFONDS_BATIMENT.longueurM)} m`);
  });

  it('une largeur au-delà de 200 m, une hauteur nulle : refusées, chacune avec le nom et sa limite', () => {
    const o = exemple();
    Object.assign(el(o, 'batiments', 0), { largeurM: 250 });
    lignes(o, 'batiments').push({ ref: 'h', nom: 'Hangar fictif', type: 'hangar', x: 0, y: 100, longueurM: 10, largeurM: 5, hauteurM: 0, orientationDeg: 0 });
    const dit = refusDeLAppli(plan(o));
    expect(dit.some((e) => e.includes('Serre fictive') && e.includes(`${String(PLAFONDS_BATIMENT.largeurM)} m`))).toBe(true);
    expect(dit.some((e) => e.startsWith("batiments[1]") && e.includes('Hangar fictif'))).toBe(true);
  });

  it('une grille impossible (allées plus longues que la serre) : refusée avec le nom', () => {
    const o = exemple();
    Object.assign(el(o, 'batiments', 0), { grille: { nb_chapelles: 6, nb_troncons: 3, largeur_allee_m: 80 } });
    const dit = refusDeLAppli(plan(o));
    expect(dit).toHaveLength(1);
    expect(dit[0]).toContain('Serre fictive');
  });

  it('une planche plus large que 1 000 m : refusée avec son code', () => {
    const o = exemple();
    Object.assign(el(o, 'planches', 0), { largeurM: 1500 });
    const dit = refusDeLAppli(plan(o));
    expect(dit).toHaveLength(1);
    expect(dit[0]).toMatch(/^planches\[0\]\.largeurM : « F1-1 »/);
  });

  it('un contour qui se recoupe : refusé avec le nom de la zone ; le même contour sur une zone abritée est ignoré', () => {
    const noeud = [[200, 0], [240, 20], [240, 0], [200, 20]];
    const o = exemple();
    Object.assign(el(o, 'zones', 2), { contour: noeud });
    const dit = refusDeLAppli(plan(o));
    expect(dit).toHaveLength(1);
    expect(dit[0]).toMatch(/^zones\[2\]\.contour : « Parcelle fictive »/);
    const abritee = exemple();
    Object.assign(el(abritee, 'zones', 0), { contour: noeud });
    Object.assign(el(abritee, 'zones', 1), { contour: noeud });
    expect(refusDeLAppli(plan(abritee))).toEqual([]);
  });
});

describe('T95 : zones sans contour dans l’appli', () => {
  it('la zone abritée et ses sous-zones (cases de la serre) n’ont pas de contour à elles ; la parcelle garde le sien', () => {
    expect([...zonesSansContour(plan(exemple()))].sort()).toEqual(['z1', 'z2']);
  });

  it('les sous-zones d’une zone abritée par un hangar gardent leur contour', () => {
    const o = exemple();
    Object.assign(el(o, 'batiments', 0), { type: 'hangar', grille: null });
    expect([...zonesSansContour(plan(o))]).toEqual(['z1']);
  });
});

describe('T95 : liens que la base refuserait, refusés à la lecture', () => {
  it('deux bâtiments qui abritent la même zone', () => {
    const o = exemple();
    lignes(o, 'batiments').push({ ...el(o, 'batiments', 0), ref: 'b2', nom: 'Autre serre' });
    expect(erreurs(o).some((e) => e.startsWith("batiments[1].zone : "))).toBe(true);
  });

  it('deux planches de même code dans une zone (casse et espaces ignorés) ; le même code dans une autre zone est permis', () => {
    const o = exemple();
    lignes(o, 'planches').push({ ...el(o, 'planches', 0), code: ' f1-1 ' });
    expect(erreurs(o).some((e) => e.startsWith("planches[1].code : "))).toBe(true);
    const autre = exemple();
    lignes(autre, 'planches').push({ ...el(autre, 'planches', 0), zone: 'z3', x: 220, y: 10 });
    expect(lirePlanPrepare(JSON.stringify(autre)).ok).toBe(true);
  });
});

describe('T95 relecture : éléments à plus de 5 000 m de l’origine une fois posés', () => {
  it('posé près de l’origine : aucun ; plus à l’est, la parcelle d’abord, puis la serre, sa zone et sa case', () => {
    const p = plan(exemple());
    expect(elementsTropLoin(poserPlan(p, { centre: { x: 0, y: 0 }, orientationDeg: 0 }))).toBe(0);
    // Plan de 240 m d'est en ouest, centré en x = 120. Posé en 4 990 : la parcelle (x 200…240) va de 5 070 à 5 110 m, la serre est
    // centrée en 4 930 m, sa zone et sa case vont jusqu'à 4 990 m.
    expect(elementsTropLoin(poserPlan(p, { centre: { x: 4990, y: 0 }, orientationDeg: 0 }))).toBe(1);
    // Posé en 5 100 : la serre (centre en 5 040), sa zone, sa case et la parcelle dépassent ; la planche (centre en 4 999) non.
    expect(elementsTropLoin(poserPlan(p, { centre: { x: 5100, y: 0 }, orientationDeg: 0 }))).toBe(4);
  });
});

describe('T95 contre-relecture : une planche à plus de 5 000 m du centre de sa zone', () => {
  /** Une parcelle de 20 × 10 m centrée en (xZone ; 0) et sa planche centrée en (xPlanche ; 0). */
  const etire = (xZone: number, xPlanche: number): PlanPrepare =>
    plan({
      format: 'planifications/plan',
      version: 1,
      nom: 'Plan étiré fictif',
      batiments: [],
      zones: [{ ref: 'z', nom: 'Parcelle étirée', typeAbri: 'plein_champ', contour: [[xZone - 10, -5], [xZone + 10, -5], [xZone + 10, 5], [xZone - 10, 5]] }],
      planches: [{ zone: 'z', code: 'P1', x: xPlanche, y: 0, longueurM: 9, largeurM: 1.2, orientationDeg: 0 }],
    });

  it('sans le plan, seule l’origine compte ; avec le plan, la planche à 6 000 m de sa zone compte, pas celle à 4 000 m', () => {
    const loin = etire(-3000, 3000);
    const pose = poserPlan(loin, { centre: { x: 0, y: 0 }, orientationDeg: 0 });
    expect(elementsTropLoin(pose)).toBe(0);
    expect(elementsTropLoin(pose, loin)).toBe(1);
    const pres = etire(-2000, 2000);
    expect(elementsTropLoin(poserPlan(pres, { centre: { x: 0, y: 0 }, orientationDeg: 0 }), pres)).toBe(0);
  });

  it('le repère d’une case de serre est le bâtiment posé, celui d’une parcelle le centre de son contour', () => {
    const p = plan(exemple());
    const pose = poserPlan(p, { centre: { x: 0, y: 0 }, orientationDeg: 0 });
    const reperes = reperesDesZones(p, pose);
    expect(reperes.get('z1')).toEqual(reperes.get('z2'));
    // Au millimètre, comme il sera écrit.
    expect(reperes.get('z1')?.centre.x).toBeCloseTo(pose.batiments[0]?.centre.x ?? Number.NaN, 3);
    expect(reperes.get('z1')?.centre.y).toBeCloseTo(pose.batiments[0]?.centre.y ?? Number.NaN, 3);
    const z3 = reperes.get('z3');
    expect(z3?.centre.x).toBeCloseTo(100, 3);
    expect(z3?.centre.y).toBeCloseTo(19.4, 3);
  });
});

function lignes(o: Objet, cle: 'batiments' | 'zones' | 'planches'): Objet[] {
  const l = o[cle];
  if (!Array.isArray(l)) throw new Error(`${cle} absent`);
  return l as Objet[];
}
