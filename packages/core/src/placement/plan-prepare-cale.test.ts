/**
 * Tests d'acceptation T96 — importer un plan calé sur un bâtiment déjà placé (docs/backlog/T96-caler-import.md, règles 1 à 4). Pur : du texte et
 * des mètres. Exemples fictifs.
 *
 * ── Contrat de la relecture critique (à ajouter, en plus de ce qui suit) ──
 *   Un bâtiment dont la zone abritée est écartée, pour n'importe quelle raison (présente, ou sous-zone d'une zone présente), est lui aussi dans
 *   `exclus.batiments`.
 *   ElementsDejaPresents.calagesAmbigus: { nom, nombre }[] — un nom (comparé par nomDePlan, écrit comme dans le plan) porté par plusieurs bâtiments de la
 *   ferme n'est JAMAIS dans `calages` ; il est présent (exclus, listé) et dit ici avec son nombre.
 *   quartDeTourCalage(batimentDuPlan, batimentDeLaFerme): boolean — vrai quand longueur du plan ≈ largeur de la ferme ET largeur du plan ≈ longueur de la
 *   ferme (10 % près) sans que les tailles non inversées ne conviennent déjà ; CalageDuPlan.quartDeTour?: boolean ajoute 90° à r (r = cap ferme − cap plan
 *   + 90, + 180 si retourne). ecartDeTailleCalage rend null pour des dimensions inversées à 10 % près.
 *
 * ── Contrat (à ajouter à packages/core/src/placement/plan-prepare.ts, exporté par '@planif/core/placement') ──
 *
 *   FermeDeLImport = { batiments: { nom, centre: {x, y}, orientationDeg, longueurM, largeurM }[], zones: { nom }[] }
 *       ce que l'import sait de la ferme (repère de la ferme, y vers le nord) ; tout bâtiment de la ferme est placé.
 *
 *   elementsDejaPresents(plan, ferme): ElementsDejaPresents
 *       { presents: string[]                 les noms (tels qu'écrits dans le plan) des bâtiments puis des zones du plan déjà dans la ferme, dans
 *                                            l'ordre du plan ; même genre (bâtiment/bâtiment, zone/zone), même nom comparé comme zonesEnConflit
 *         exclus: { batiments: number[], zones: number[], planches: number[] }
 *                                            indices (dans le plan) de ce qui ne sera PAS créé : les éléments présents ET tout leur contenu (zone
 *                                            présente : ses sous-zones à tous les niveaux et ses planches ; bâtiment présent : sa zone abritée, les
 *                                            sous-zones de celle-ci et leurs planches) ; indices croissants
 *         calages: { batiment: number, nom: string }[]
 *                                            les bâtiments du plan présents dans la ferme (indice dans plan.batiments), dans l'ordre du plan }
 *
 *   poserPlanCale(plan, calage, retourne): PlanPose        (même PlanPose que poserPlan : tous les éléments du plan, dans l'ordre du plan)
 *       calage = { batiment: number, centre: {x, y}, orientationDeg }   indice du bâtiment du plan, centre et cap de celui de la ferme
 *       r = (cap ferme − cap plan, + 180 si retourne) ; le plan tourne de r autour du centre du bâtiment de calage (sens horaire vu du ciel), qui
 *       va au centre ferme ; mêmes conventions que poserPlan (fichier : y vers le sud ; ferme : y vers le nord) ; caps dans [0, 360[ ; sans mutation.
 *
 *   ecartDeTailleCalage(batimentDuPlan, batimentDeLaFerme): { plan: {longueurM, largeurM}, ferme: {longueurM, largeurM} } | null
 *       null quand longueur ET largeur diffèrent de 10 % ou moins ; sinon les deux tailles.
 */
import { describe, expect, it } from 'vitest';
import { ecartDeTailleCalage, elementsDejaPresents, lirePlanPrepare, poserPlan, poserPlanCale, quartDeTourCalage, type FermeDeLImport, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

function planDe(o: Objet): PlanPrepare {
  const r = lirePlanPrepare(JSON.stringify(o));
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}
const carre = (x: number, y: number): number[][] => [[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]];
const bat = (ref: string, nom: string, x: number, y: number, ecart: Objet = {}): Objet => ({ ref, nom, type: 'hangar', x, y, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 90, ...ecart });
const zone = (ref: string, nom: string, parent: string | null, x: number, y: number): Objet => ({ ref, nom, contour: carre(x, y), ...(parent === null ? {} : { parent }) });
const planche = (z: string, code: string): Objet => ({ zone: z, code, x: 1, y: 1, longueurM: 5, largeurM: 1, orientationDeg: 0 });
const entete = { format: 'planifications/plan', version: 1, nom: 'Plan de calage' };
const nouveauBat = (nom: string, c: { x: number; y: number }, o: number, l = 40, w = 9.6): FermeDeLImport['batiments'][number] => ({ nom, centre: c, orientationDeg: o, longueurM: l, largeurM: w });

describe('T96 règle 1 : éléments déjà présents', () => {
  /** zA (abritée par « Serre A ») avec zA1 ; zP (« Parcelle P ») avec zP1 et zP11 ; zN neuve. Planches : zA1, zP1, zN, zP. */
  const plan = (): PlanPrepare =>
    planDe({
      ...entete,
      batiments: [bat('bA', 'Serre A', 0, 0, { zone: 'zA' }), bat('bH', 'Hangar B', 50, 0), bat('bN', 'Neuf', 100, 0)],
      zones: [zone('zA', 'Zone Serre A', null, 0, 0), zone('zA1', 'Zone Serre A 1', 'zA', 0, 0), zone('zP', 'Parcelle P', null, 20, 20), zone('zP1', 'Parcelle P 1', 'zP', 20, 20), zone('zN', 'Zone neuve', null, 40, 40), zone('zP11', 'Parcelle P 1a', 'zP1', 20, 20)],
      planches: [planche('zA1', 'a'), planche('zP1', 'b'), planche('zN', 'c'), planche('zP', 'd')],
    });

  const ferme = (): FermeDeLImport => ({
    batiments: [nouveauBat(' serre  A ', { x: 10, y: 20 }, 30)],
    zones: [{ nom: 'PARCELLE P' }, { nom: 'Neuf' }, { nom: 'Autre' }],
  });

  it('un bâtiment et une zone de même nom que ceux de la ferme (casse, espaces, insécable) sont présents ; les noms sortent tels qu’écrits dans le plan', () => {
    expect(elementsDejaPresents(plan(), ferme()).presents).toEqual(['Serre A', 'Parcelle P']);
  });

  it('même genre seulement : le bâtiment « Neuf » n’est pas présent parce qu’une ZONE « Neuf » existe', () => {
    const r = elementsDejaPresents(plan(), ferme());
    expect(r.presents).not.toContain('Neuf');
    expect(r.exclus.batiments).toEqual([0]);
  });

  it('exclus : les éléments présents et tout leur contenu (zone abritée, sous-zones à tous les niveaux, planches), pas le reste', () => {
    const r = elementsDejaPresents(plan(), ferme());
    expect(r.exclus.batiments).toEqual([0]);
    expect(r.exclus.zones).toEqual([0, 1, 2, 3, 5]);
    expect(r.exclus.planches).toEqual([0, 1, 3]);
  });

  it('calages : les bâtiments du plan présents dans la ferme, avec leur indice', () => {
    expect(elementsDejaPresents(plan(), ferme()).calages).toEqual([{ batiment: 0, nom: 'Serre A' }]);
  });

  it('ferme vide : rien n’est présent, rien n’est exclu, aucun calage', () => {
    const r = elementsDejaPresents(plan(), { batiments: [], zones: [] });
    expect(r).toEqual({ presents: [], exclus: { batiments: [], zones: [], planches: [] }, calages: [], calagesAmbigus: [] });
  });

  it('un bâtiment présent seul (sans zone abritée) n’exclut rien d’autre ; un bâtiment absent de la ferme n’est pas un calage', () => {
    const r = elementsDejaPresents(plan(), { batiments: [nouveauBat('Hangar B', { x: 0, y: 0 }, 0)], zones: [] });
    expect(r.presents).toEqual(['Hangar B']);
    expect(r.exclus).toEqual({ batiments: [1], zones: [], planches: [] });
    expect(r.calages).toEqual([{ batiment: 1, nom: 'Hangar B' }]);
  });

  it('un bâtiment du plan qui abrite une zone déjà dans la ferme est lui aussi déjà présent (pas de bâtiment en double au-dessus d’une zone existante) : exclu et listé, avec la zone, ses sous-zones et ses planches', () => {
    const r = elementsDejaPresents(plan(), { batiments: [], zones: [{ nom: 'Zone Serre A' }] });
    expect(r.presents).toEqual(['Serre A', 'Zone Serre A']);
    expect(r.exclus.batiments).toEqual([0]);
    expect(r.exclus.zones).toEqual([0, 1]);
    expect(r.exclus.planches).toEqual([0]);
  });

  it('ce bâtiment n’est pas pour autant un calage : il n’est pas dans la ferme', () => {
    expect(elementsDejaPresents(plan(), { batiments: [], zones: [{ nom: 'Zone Serre A' }] }).calages).toEqual([]);
  });

  it('ne modifie pas le plan', () => {
    const p = plan();
    const avant = JSON.stringify(p);
    elementsDejaPresents(p, ferme());
    expect(JSON.stringify(p)).toBe(avant);
  });
});

describe('T96 relecture : un bâtiment écarté avec sa zone', () => {
  /** « Parcelle Nord » (dans la ferme) > sous-zone « Tunnel 3 », abritée par le bâtiment « Tunnel 3 », avec la planche T3-1 ; « Neuf » est à créer. */
  const plan = (): PlanPrepare =>
    planDe({
      ...entete,
      batiments: [bat('bn', 'Neuf', 0, 0), bat('b3', 'Tunnel 3', 50, 0, { zone: 'z3', type: 'serre_tunnel' })],
      zones: [zone('zpn', 'Parcelle Nord', null, 0, 0), zone('z3', 'Tunnel 3', 'zpn', 20, 0)],
      planches: [planche('z3', 'T3-1')],
    });

  it('le bâtiment dont la zone est sous-zone d’une zone présente est écarté : exclus.batiments contient « Tunnel 3 » (indice 1), pas « Neuf »', () => {
    const r = elementsDejaPresents(plan(), { batiments: [], zones: [{ nom: 'Parcelle Nord' }] });
    expect(r.exclus.batiments).toEqual([1]);
    expect(r.exclus.zones).toEqual([0, 1]);
    expect(r.exclus.planches).toEqual([0]);
    expect(r.presents).toContain('Parcelle Nord');
    expect(r.calages).toEqual([]);
  });

  it('une zone abritée écartée parce que le bâtiment présent l’abrite écarte aussi les autres bâtiments qui l’abriteraient (plan à deux niveaux)', () => {
    const p = planDe({
      ...entete,
      batiments: [bat('b1', 'Serre A', 0, 0, { zone: 'zA' }), bat('b2', 'Serre B', 50, 0, { zone: 'zB' })],
      zones: [zone('zA', 'Zone A', null, 0, 0), zone('zB', 'Zone B', 'zA', 20, 0)],
      planches: [],
    });
    const r = elementsDejaPresents(p, { batiments: [nouveauBat('Serre A', { x: 0, y: 0 }, 0)], zones: [] });
    expect(r.exclus.batiments).toEqual([0, 1]);
    expect(r.exclus.zones).toEqual([0, 1]);
  });

  it('sans zone présente, aucun bâtiment n’est écarté à tort', () => {
    expect(elementsDejaPresents(plan(), { batiments: [], zones: [] }).exclus).toEqual({ batiments: [], zones: [], planches: [] });
  });
});

describe('T96 relecture : pas de calage ambigu', () => {
  const plan = (): PlanPrepare =>
    planDe({
      ...entete,
      batiments: [bat('a', 'Serre A', 0, 0), bat('t', 'Tunnel', 50, 0), bat('n', 'Neuf', 100, 0)],
      zones: [],
      planches: [],
    });
  const ferme = (): FermeDeLImport => ({
    batiments: [nouveauBat('Serre A', { x: 0, y: 0 }, 0), nouveauBat('Tunnel', { x: 10, y: 0 }, 0), nouveauBat(' tunnel ', { x: 20, y: 0 }, 0)],
    zones: [],
  });

  it('un nom porté par deux bâtiments de la ferme (casse et espaces ignorés) n’est pas un calage, et est dit avec son nombre', () => {
    const r = elementsDejaPresents(plan(), ferme());
    expect(r.calages).toEqual([{ batiment: 0, nom: 'Serre A' }]);
    expect(r.calagesAmbigus).toEqual([{ nom: 'Tunnel', nombre: 2 }]);
  });

  it('il reste présent (écarté, listé) : le plan ne crée pas un troisième « Tunnel »', () => {
    const r = elementsDejaPresents(plan(), ferme());
    expect(r.presents).toEqual(['Serre A', 'Tunnel']);
    expect(r.exclus.batiments).toEqual([0, 1]);
  });

  it('seul calage possible ambigu : aucun calage', () => {
    const r = elementsDejaPresents(plan(), { batiments: [nouveauBat('Tunnel', { x: 0, y: 0 }, 0), nouveauBat('Tunnel', { x: 5, y: 0 }, 0)], zones: [] });
    expect(r.calages).toEqual([]);
    expect(r.calagesAmbigus).toEqual([{ nom: 'Tunnel', nombre: 2 }]);
  });

  it('aucun nom en double : calagesAmbigus est vide', () => {
    expect(elementsDejaPresents(plan(), { batiments: [nouveauBat('Serre A', { x: 0, y: 0 }, 0)], zones: [] }).calagesAmbigus).toEqual([]);
  });
});

describe('T96 relecture : longueur et largeur inversées, le calage ajoute 90°', () => {
  const planBat = (l: number, w: number): PlanPrepare['batiments'][number] => {
    const b = planDe({ ...entete, batiments: [bat('b', 'B', 0, 0, { longueurM: l, largeurM: w })], zones: [], planches: [] }).batiments[0];
    if (b === undefined) throw new Error('bâtiment absent');
    return b;
  };

  it('28,8 × 40 dans le plan, 40 × 28,8 dans la ferme : quart de tour, et aucun écart de taille à dire', () => {
    expect(quartDeTourCalage(planBat(28.8, 40), { longueurM: 40, largeurM: 28.8 })).toBe(true);
    expect(ecartDeTailleCalage(planBat(28.8, 40), { longueurM: 40, largeurM: 28.8 })).toBeNull();
  });

  it('inversées à 10 % près (30 × 42 contre 40 × 28,8) : quart de tour, pas d’écart', () => {
    expect(quartDeTourCalage(planBat(30, 42), { longueurM: 40, largeurM: 28.8 })).toBe(true);
    expect(ecartDeTailleCalage(planBat(30, 42), { longueurM: 40, largeurM: 28.8 })).toBeNull();
  });

  it('mêmes dimensions, carré, ou tailles sans rapport : pas de quart de tour', () => {
    expect(quartDeTourCalage(planBat(40, 28.8), { longueurM: 40, largeurM: 28.8 })).toBe(false);
    expect(quartDeTourCalage(planBat(30, 30), { longueurM: 30, largeurM: 30 })).toBe(false);
    expect(quartDeTourCalage(planBat(50, 20), { longueurM: 40, largeurM: 28.8 })).toBe(false);
  });

  it('avec quartDeTour : r = 117 − 90 + 90 = 117 sur l’exemple chiffré ; C à (100 − 20·sin 117° ; 50 − 20·cos 117°), cap 207 ; avec retourne, cap 387 → 27', () => {
    const p = planDe({ ...entete, batiments: [bat('b', 'B', 10, 0), bat('c', 'C', 10, 20)], zones: [], planches: [] });
    const rad = (117 * Math.PI) / 180;
    const pose = poserPlanCale(p, { batiment: 0, centre: { x: 100, y: 50 }, orientationDeg: 117, quartDeTour: true }, false);
    expect(pose.batiments[0]?.centre.x).toBeCloseTo(100, 9);
    expect(pose.batiments[1]?.centre.x).toBeCloseTo(100 - 20 * Math.sin(rad), 9);
    expect(pose.batiments[1]?.centre.y).toBeCloseTo(50 - 20 * Math.cos(rad), 9);
    expect(pose.batiments[1]?.orientationDeg).toBeCloseTo(207, 9);
    const retourne = poserPlanCale(p, { batiment: 0, centre: { x: 100, y: 50 }, orientationDeg: 117, quartDeTour: true }, true);
    expect(retourne.batiments[1]?.orientationDeg).toBeCloseTo(27, 9);
  });

  it('sans quartDeTour (ou à false) : comme avant', () => {
    const p = planDe({ ...entete, batiments: [bat('b', 'B', 10, 0)], zones: [], planches: [] });
    const a = poserPlanCale(p, { batiment: 0, centre: { x: 1, y: 2 }, orientationDeg: 117 }, false);
    const b = poserPlanCale(p, { batiment: 0, centre: { x: 1, y: 2 }, orientationDeg: 117, quartDeTour: false }, false);
    expect(b).toEqual(a);
    expect(a.batiments[0]?.orientationDeg).toBeCloseTo(117, 9);
  });
});

describe('T96 règle 3 : la pose calée, exemple chiffré', () => {
  /**
   * B dans le plan : centre (10 ; 0), cap 90. B dans la ferme : centre (100 ; 50), cap 117. r = 27°.
   * Un bâtiment C du plan, centre (10 ; 20) (20 m AU SUD de B : le fichier compte y vers le sud), cap 90.
   * Convention de poserPlan (écart au pivot : dx est, dn = y_pivot − y nord ; x' = dx·cos r + dn·sin r, y' = −dx·sin r + dn·cos r) :
   *   C : dx 0, dn −20 → (100 − 20·sin 27° ; 50 − 20·cos 27°), cap 90 + 27 = 117.
   * (Le ticket écrit « + » aux deux coordonnées ; avec « y vers le sud » du fichier, C est au sud de B, donc « − » : on suit poserPlan.)
   */
  const plan = (): PlanPrepare =>
    planDe({
      ...entete,
      batiments: [bat('b', 'B', 10, 0), bat('c', 'C', 10, 20)],
      zones: [{ ref: 'z', nom: 'Z', contour: [[10, 10], [20, 0], [10, 0]] }],
      planches: [{ zone: 'z', code: 'P1', x: 10, y: 5, longueurM: 4, largeurM: 1, orientationDeg: 0 }],
    });
  const S27 = Math.sin((27 * Math.PI) / 180);
  const C27 = Math.cos((27 * Math.PI) / 180);
  const calage = { batiment: 0, centre: { x: 100, y: 50 }, orientationDeg: 117 };

  it('le bâtiment de calage va exactement au centre et au cap de celui de la ferme', () => {
    const b = poserPlanCale(plan(), calage, false).batiments[0];
    expect(b?.centre.x).toBeCloseTo(100, 9);
    expect(b?.centre.y).toBeCloseTo(50, 9);
    expect(b?.orientationDeg).toBeCloseTo(117, 9);
  });

  it('l’exemple chiffré : C se pose à (100 − 20·sin 27° ; 50 − 20·cos 27°), cap 117', () => {
    const c = poserPlanCale(plan(), calage, false).batiments[1];
    expect(c?.centre.x).toBeCloseTo(100 - 20 * S27, 9);
    expect(c?.centre.y).toBeCloseTo(50 - 20 * C27, 9);
    expect(c?.orientationDeg).toBeCloseTo(117, 9);
    expect(c?.centre.x).toBeCloseTo(90.9202, 4);
    expect(c?.centre.y).toBeCloseTo(32.1799, 4);
  });

  it('zone et planche tournent avec le plan autour du même pivot', () => {
    const p = poserPlanCale(plan(), calage, false);
    // (10 ; 10) du plan : dx 0, dn −10 ; (20 ; 0) : dx 10, dn 0 ; (10 ; 0) : le pivot.
    const [a, b, c] = p.zones[0]?.contour ?? [];
    expect(a?.x).toBeCloseTo(100 - 10 * S27, 9);
    expect(a?.y).toBeCloseTo(50 - 10 * C27, 9);
    expect(b?.x).toBeCloseTo(100 + 10 * C27, 9);
    expect(b?.y).toBeCloseTo(50 - 10 * S27, 9);
    expect(c?.x).toBeCloseTo(100, 9);
    expect(c?.y).toBeCloseTo(50, 9);
    const pl = p.planches[0];
    expect(pl?.centre.x).toBeCloseTo(100 - 5 * S27, 9);
    expect(pl?.centre.y).toBeCloseTo(50 - 5 * C27, 9);
    expect(pl?.orientationDeg).toBeCloseTo(27, 9);
  });

  it('cohérence avec poserPlan : sans écart de cap (r = 0), le plan est seulement translaté, comme poserPlan à 0°', () => {
    const p = plan();
    const cale = poserPlanCale(p, { batiment: 0, centre: { x: 100, y: 50 }, orientationDeg: 90 }, false);
    // poserPlan à 0° pose le centre du plan (ici celui du rectangle englobant) au centre donné : même translation relative que le calage.
    const libre = poserPlan(p, { centre: { x: 0, y: 0 }, orientationDeg: 0 });
    const ecart = (a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } => ({ x: a.x - b.x, y: a.y - b.y });
    const d = ecart(cale.batiments[1]?.centre ?? { x: 0, y: 0 }, cale.batiments[0]?.centre ?? { x: 0, y: 0 });
    const e = ecart(libre.batiments[1]?.centre ?? { x: 0, y: 0 }, libre.batiments[0]?.centre ?? { x: 0, y: 0 });
    expect(d.x).toBeCloseTo(e.x, 9);
    expect(d.y).toBeCloseTo(e.y, 9);
    expect(d.y).toBeCloseTo(-20, 9);
  });

  it('retournement de 180° : même pivot, r = 207° ; C passe à (100 + 20·sin 27° ; 50 + 20·cos 27°), cap 297 ; B reste en place, cap 297', () => {
    const p = poserPlanCale(plan(), calage, true);
    expect(p.batiments[0]?.centre.x).toBeCloseTo(100, 9);
    expect(p.batiments[0]?.centre.y).toBeCloseTo(50, 9);
    expect(p.batiments[0]?.orientationDeg).toBeCloseTo(297, 9);
    expect(p.batiments[1]?.centre.x).toBeCloseTo(100 + 20 * S27, 9);
    expect(p.batiments[1]?.centre.y).toBeCloseTo(50 + 20 * C27, 9);
    expect(p.batiments[1]?.orientationDeg).toBeCloseTo(297, 9);
  });

  it('le retournement est un demi-tour autour du centre de la ferme : chaque point p devient 2·c_f − p', () => {
    const a = poserPlanCale(plan(), calage, false);
    const b = poserPlanCale(plan(), calage, true);
    for (const [i, r] of a.batiments.entries()) {
      expect(b.batiments[i]?.centre.x).toBeCloseTo(200 - r.centre.x, 9);
      expect(b.batiments[i]?.centre.y).toBeCloseTo(100 - r.centre.y, 9);
    }
    for (const [i, pt] of (a.zones[0]?.contour ?? []).entries()) {
      expect(b.zones[0]?.contour[i]?.x).toBeCloseTo(200 - pt.x, 9);
      expect(b.zones[0]?.contour[i]?.y).toBeCloseTo(100 - pt.y, 9);
    }
  });

  it('r est pris modulo 360 : cap de la ferme 10, cap du plan 90 → r = 280 ; caps dans [0, 360[', () => {
    const p = poserPlanCale(plan(), { batiment: 0, centre: { x: 0, y: 0 }, orientationDeg: 10 }, false);
    expect(p.batiments[0]?.orientationDeg).toBeCloseTo(10, 9);
    expect(p.batiments[1]?.orientationDeg).toBeCloseTo(10, 9);
    expect(p.planches[0]?.orientationDeg).toBeCloseTo(280, 9);
    // C, au sud de B, tourne de 280° horaire (−80°) : le sud (0, −1) devient (−sin 280°, −cos 280°) = (0,985 ; −0,174).
    expect(p.batiments[1]?.centre.x).toBeCloseTo(-20 * Math.sin((280 * Math.PI) / 180), 9);
    expect(p.batiments[1]?.centre.y).toBeCloseTo(-20 * Math.cos((280 * Math.PI) / 180), 9);
  });

  it('le calage peut se faire sur un autre bâtiment que le premier ; l’ordre des éléments est celui du plan ; le plan n’est pas modifié', () => {
    const p = plan();
    const avant = JSON.stringify(p);
    const pose = poserPlanCale(p, { batiment: 1, centre: { x: 5, y: 5 }, orientationDeg: 90 }, false);
    expect(pose.batiments).toHaveLength(2);
    expect(pose.zones).toHaveLength(1);
    expect(pose.planches).toHaveLength(1);
    expect(pose.batiments[1]?.centre.x).toBeCloseTo(5, 9);
    expect(pose.batiments[1]?.centre.y).toBeCloseTo(5, 9);
    expect(pose.batiments[0]?.centre.y).toBeCloseTo(25, 9);
    expect(JSON.stringify(p)).toBe(avant);
  });
});

describe('T96 règle 4 : écart de taille du bâtiment de calage', () => {
  const planBat = (l: number, w: number): PlanPrepare['batiments'][number] => {
    const b = planDe({ ...entete, batiments: [bat('b', 'B', 0, 0, { longueurM: l, largeurM: w })], zones: [], planches: [] }).batiments[0];
    if (b === undefined) throw new Error('bâtiment absent');
    return b;
  };

  it('mêmes dimensions, ou écart de 10 % au plus sur la longueur et la largeur : aucun avertissement', () => {
    expect(ecartDeTailleCalage(planBat(40, 28.8), { longueurM: 40, largeurM: 28.8 })).toBeNull();
    expect(ecartDeTailleCalage(planBat(40, 28.8), { longueurM: 42.5, largeurM: 30 })).toBeNull();
  });

  it('plus de 10 % sur la longueur : les deux tailles', () => {
    expect(ecartDeTailleCalage(planBat(50, 28.8), { longueurM: 40, largeurM: 28.8 })).toEqual({ plan: { longueurM: 50, largeurM: 28.8 }, ferme: { longueurM: 40, largeurM: 28.8 } });
  });

  it('plus de 10 % sur la largeur seule : les deux tailles', () => {
    expect(ecartDeTailleCalage(planBat(40, 9.6), { longueurM: 40, largeurM: 12 })).toEqual({ plan: { longueurM: 40, largeurM: 9.6 }, ferme: { longueurM: 40, largeurM: 12 } });
  });
});
