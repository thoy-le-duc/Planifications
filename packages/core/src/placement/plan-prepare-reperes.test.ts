/**
 * Tests d'acceptation T99 — calage d'un plan importé en deux taps sur la photo (docs/backlog/T99-calage-deux-points.md, règles 1 et 4). Pur : du texte et
 * des mètres. Exemples fictifs.
 *
 * ── Contrat (à ajouter à packages/core/src/placement/plan-prepare.ts, exporté par '@planif/core/placement') ──
 *
 *   Repere = { nom: string, x: number, y: number }                       repère du plan (y vers le sud)
 *   PlanPrepare.reperes?: readonly [Repere, Repere]                       ABSENT (pas de clé) quand le fichier n'a pas de `reperes` : les lectures
 *                                                                        existantes (toEqual sans `reperes`) ne changent pas
 *   lirePlanPrepare : clé facultative `reperes`, exactement 2 objets { nom, x, y } ; nom : mêmes règles que les autres textes (non vide, 80 caractères au
 *       plus, ni contrôle ni invisible) ; x, y : nombres finis de −5 000 à 5 000 ; les deux points à 10 m l'un de l'autre au moins. Refus avec leur chemin :
 *       « reperes : 3 points, il en faut 2 », « reperes[1].x … », « reperes : les deux points sont à 5 m l'un de l'autre, il en faut 10 au moins ».
 *       Les clés inconnues d'un repère sont ignorées. `reperes` ne compte pas dans les 500 éléments.
 *   REPERES_DISTANCE_MIN_M = 10, ECHELLE_MIN = 0.8, ECHELLE_MAX = 1.25
 *   reperesDuPlan(plan): readonly [Repere, Repere] | null
 *       ceux du fichier ; sinon les deux extrémités du grand axe du plus grand bâtiment (plus grande longueur × largeur), « bout ouest de <nom> » (le plus petit x)
 *       et « bout est de <nom> » ; null sans bâtiment ni repères. Grand axe : centre ± (longueur / 2) · (sin cap ; −cos cap) dans le repère du plan.
 *   poserPlanDeuxPoints(plan, touches: [PointLocal, PointLocal], reperes?: [Repere, Repere]): ResultatDeuxPoints      (reperes : par défaut reperesDuPlan(plan))
 *       touches : les deux points touchés, repère de la ferme (y vers le nord). Similitude (translation, rotation, échelle uniforme k) qui envoie le repère 1 sur
 *       la touche 1 et le repère 2 sur la touche 2, mêmes conventions que poserPlan (rotation horaire vue du ciel ; plan y sud, ferme y nord) :
 *         k = |touche2 − touche1| / |repère2 − repère1| ;   r = cap(touche1→touche2 dans la ferme) − cap(repère1→repère2 dans le plan) (modulo 360) ;
 *         un point P du plan : dx = P.x − R1.x, dn = R1.y − P.y ; ferme = touche1 + k · (dx·cos r + dn·sin r ; −dx·sin r + dn·cos r) ;
 *         un cap c devient (c + r) modulo 360 ; longueurs ET largeurs multipliées par k.
 *   RELECTURE CRITIQUE : repères par défaut — quand l'écart nord-sud entre les deux bouts du grand axe domine l'écart est-ouest (strictement ; à 45° : est-ouest),
 *       « bout nord de X » (le plus petit y du plan) et « bout sud de X » ; si les deux bouts sont à moins de 10 m l'un de l'autre : null (pas de repères par défaut) ;
 *       dimensions.allees: (number | null)[] : la largeur d'allée de la grille de chaque bâtiment × k (null sans grille) ; après l'échelle, un bâtiment qui dépasse
 *       le plafond de l'appli (500 m de long, 200 m de large : PLAFONDS_BATIMENT) est refusé : { ok: false, erreur } qui nomme la limite (« 500 »).
 *       { ok: true, pose: PlanPose, echelle: k, rotationDeg: r, dimensions: { batiments, planches : { longueurM, largeurM }[] }, avertissement: string | null }
 *       { ok: false, erreur: string }
 *       k hors de [0,8 ; 1,25] (bornes incluses permises) : { ok: false, erreur: « Les deux points touchés ne correspondent pas au plan (échelle ×0,5) : recommencez » }
 *       (k écrit à la française, 2 décimales au plus, zéros inutiles retirés) ; k de 0,98 à 1,02 : avertissement null ; sinon (jusqu'aux bornes) :
 *       « Plan mis à l'échelle ×1,05 » ; deux touches confondues : refusé de même.
 */
import { describe, expect, it } from 'vitest';
import { ECHELLE_MAX, ECHELLE_MIN, REPERES_DISTANCE_MIN_M, lirePlanPrepare, poserPlanDeuxPoints, reperesDuPlan, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

const lire = (o: unknown): ReturnType<typeof lirePlanPrepare> => lirePlanPrepare(JSON.stringify(o));
function planDe(o: unknown): PlanPrepare {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}
const erreursDe = (o: unknown): readonly string[] => {
  const r = lire(o);
  expect(r.ok, 'le plan doit être refusé').toBe(false);
  return r.ok ? [] : r.erreurs;
};
const bat = (ref: string, nom: string, x: number, y: number, ecart: Objet = {}): Objet => ({ ref, nom, type: 'hangar', x, y, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 90, ...ecart });
const entete = { format: 'planifications/plan', version: 1, nom: 'Plan à deux points' };
const REPERES = [{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 100, y: 0 }];

/** L'exemple du ticket : repères (0 ; 0) et (100 ; 0) ; un bâtiment C (10 ; 20) cap 90, un contour, une planche. */
function exemple(ecart: Objet = {}): Objet {
  return {
    ...entete,
    reperes: REPERES.map((r) => ({ ...r })),
    batiments: [bat('c', 'C', 10, 20)],
    zones: [{ ref: 'z', nom: 'Z', contour: [[0, 10], [20, 10], [20, 30], [0, 30]] }],
    planches: [{ zone: 'z', code: 'P1', x: 30, y: 0, longueurM: 5, largeurM: 1, orientationDeg: 0 }],
    ...ecart,
  };
}
const el = (o: Objet, i: number): Objet => {
  const r = o.reperes;
  const e = Array.isArray(r) ? (r as Objet[])[i] : undefined;
  if (e === undefined) throw new Error(`reperes[${String(i)}] absent`);
  return e;
};

describe('T99 règle 1 : lecture de `reperes`', () => {
  it('deux repères valides sont lus tels quels ; les clés inconnues d’un repère sont ignorées', () => {
    const o = exemple();
    Object.assign(el(o, 0), { couleur: 'rouge' });
    expect(planDe(o).reperes).toEqual([{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 100, y: 0 }]);
  });

  it('sans `reperes`, le plan n’a pas la clé : les lectures existantes ne changent pas', () => {
    const o = exemple();
    delete o.reperes;
    const plan = planDe(o);
    expect(Object.keys(plan)).not.toContain('reperes');
  });

  it('les bornes incluses : 10 m exactement, ±5 000 m, nom de 80 caractères', () => {
    const o = exemple({ reperes: [{ nom: 'a'.repeat(80), x: -5000, y: 5000 }, { nom: 'b', x: -4990, y: 5000 }] });
    expect(lire(o).ok).toBe(true);
  });

  const cas: readonly (readonly [string, (o: Objet) => void, RegExp])[] = [
    ['un seul point', (o) => { o.reperes = [{ ...REPERES[0] }]; }, /^reperes\b/],
    ['trois points', (o) => { o.reperes = [...REPERES.map((r) => ({ ...r })), { nom: 'tiers', x: 50, y: 50 }]; }, /^reperes\b/],
    ['aucun point', (o) => { o.reperes = []; }, /^reperes\b/],
    ['une liste absente (un objet)', (o) => { o.reperes = {}; }, /^reperes\b/],
    ['null', (o) => { o.reperes = null; }, /^reperes\b/],
    ['un nom absent', (o) => { delete el(o, 0).nom; }, /^reperes\[0\]\.nom\b/],
    ['un nom vide', (o) => { el(o, 1).nom = ''; }, /^reperes\[1\]\.nom\b/],
    ['un nom de 81 caractères', (o) => { el(o, 1).nom = 'a'.repeat(81); }, /^reperes\[1\]\.nom\b/],
    ['un nom en nombre', (o) => { el(o, 0).nom = 12; }, /^reperes\[0\]\.nom\b/],
    ['un caractère de contrôle dans le nom', (o) => { el(o, 0).nom = 'ouest\u0007'; }, /^reperes\[0\]\.nom\b/],
    ['un caractère invisible dans le nom (U+200B)', (o) => { el(o, 0).nom = 'ou​est'; }, /^reperes\[0\]\.nom\b/],
    ['un nom fait d’espaces', (o) => { el(o, 0).nom = '   '; }, /^reperes\[0\]\.nom\b/],
    ['un x absent', (o) => { delete el(o, 1).x; }, /^reperes\[1\]\.x\b/],
    ['un y en texte', (o) => { el(o, 1).y = '0'; }, /^reperes\[1\]\.y\b/],
    ['un x au-dessus de 5 000', (o) => { el(o, 1).x = 5000.1; }, /^reperes\[1\]\.x\b/],
    ['un y sous −5 000', (o) => { el(o, 0).y = -5000.1; }, /^reperes\[0\]\.y\b/],
    ['deux points à 9,99 m', (o) => { o.reperes = [{ nom: 'a', x: 0, y: 0 }, { nom: 'b', x: 9.99, y: 0 }]; }, /^reperes\b/],
    ['deux points confondus', (o) => { o.reperes = [{ nom: 'a', x: 5, y: 5 }, { nom: 'b', x: 5, y: 5 }]; }, /^reperes\b/],
  ];

  it.each(cas)('refuse %s', (_nom, modifier, chemin) => {
    const o = exemple();
    modifier(o);
    const erreurs = erreursDe(o);
    expect(erreurs.some((e) => chemin.test(e)), erreurs.join(' | ')).toBe(true);
    expect(erreurs.every((e) => e.includes(' : '))).toBe(true);
  });

  it('refuse un nombre non fini (1e999)', () => {
    const texte = JSON.stringify(exemple()).replace('"x":100', '"x":1e999');
    expect(texte).toContain('1e999');
    const r = lirePlanPrepare(texte);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.some((e) => /^reperes\[1\]\.x\b/.test(e))).toBe(true);
  });

  it('le message de distance dit les deux distances : « 5 m », « 10 au moins »', () => {
    const erreurs = erreursDe(exemple({ reperes: [{ nom: 'a', x: 0, y: 0 }, { nom: 'b', x: 3, y: 4 }] }));
    const e = erreurs.find((x) => /^reperes\b/.test(x)) ?? '';
    expect(e).toContain('5 m');
    expect(e).toContain('10');
  });

  it('les constantes : 10 m, ×0,8 et ×1,25', () => {
    expect([REPERES_DISTANCE_MIN_M, ECHELLE_MIN, ECHELLE_MAX]).toEqual([10, 0.8, 1.25]);
  });
});

describe('T99 règle 1 : repères par défaut', () => {
  const sansReperes = (batiments: Objet[]): PlanPrepare => planDe({ ...entete, batiments, zones: [], planches: [] });

  it('ceux du fichier, quand il en a', () => {
    expect(reperesDuPlan(planDe(exemple()))).toEqual([{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 100, y: 0 }]);
  });

  it('sinon les deux extrémités du grand axe du plus grand bâtiment : « bout ouest de Grande serre » (0 ; 30) et « bout est de Grande serre » (120 ; 30)', () => {
    const plan = sansReperes([bat('p', 'Petit hangar', 300, 10, { longueurM: 10, largeurM: 5 }), bat('g', 'Grande serre', 60, 30, { longueurM: 120, largeurM: 57.6 })]);
    const r = reperesDuPlan(plan);
    expect(r?.[0].nom).toBe('bout ouest de Grande serre');
    expect(r?.[1].nom).toBe('bout est de Grande serre');
    expect(r?.[0].x).toBeCloseTo(0, 9);
    expect(r?.[0].y).toBeCloseTo(30, 9);
    expect(r?.[1].x).toBeCloseTo(120, 9);
    expect(r?.[1].y).toBeCloseTo(30, 9);
  });

  it('le grand axe suit le cap : cap 45° (nord-est), 100 m : les bouts sont à ±35,355 m en x et en y du centre ; l’ouest est celui qui a le plus petit x', () => {
    const r = reperesDuPlan(sansReperes([bat('d', 'Diagonale', 100, 100, { longueurM: 100, largeurM: 10, orientationDeg: 45 })]));
    expect(r?.[0].nom).toBe('bout ouest de Diagonale');
    expect(r?.[0].x).toBeCloseTo(100 - 35.3553, 3);
    expect(r?.[0].y).toBeCloseTo(100 + 35.3553, 3);
    expect(r?.[1].x).toBeCloseTo(100 + 35.3553, 3);
    expect(r?.[1].y).toBeCloseTo(100 - 35.3553, 3);
  });

  it('le plus grand est celui de plus grande aire (longueur × largeur), pas seulement le plus long', () => {
    const plan = sansReperes([bat('long', 'Long et fin', 0, 0, { longueurM: 100, largeurM: 2 }), bat('gros', 'Court et large', 200, 0, { longueurM: 50, largeurM: 40 })]);
    expect(reperesDuPlan(plan)?.[0].nom).toBe('bout ouest de Court et large');
  });

  it('sans bâtiment ni repères : null', () => {
    expect(reperesDuPlan(planDe({ ...entete, batiments: [], zones: [{ ref: 'z', nom: 'Z', contour: [[0, 0], [5, 0], [5, 5]] }], planches: [] }))).toBeNull();
  });
});

describe('T99 relecture : repères par défaut, nord-sud et trop courts', () => {
  const sansReperes = (batiments: Objet[]): PlanPrepare => planDe({ ...entete, batiments, zones: [], planches: [] });

  it('un grand axe nord-sud (cap 0°, 100 m) : « bout nord de Long » (50 ; 0) et « bout sud de Long » (50 ; 100)', () => {
    const r = reperesDuPlan(sansReperes([bat('l', 'Long', 50, 50, { longueurM: 100, largeurM: 10, orientationDeg: 0 })]));
    expect(r?.[0].nom).toBe('bout nord de Long');
    expect(r?.[1].nom).toBe('bout sud de Long');
    expect(r?.[0].x).toBeCloseTo(50, 9);
    expect(r?.[0].y).toBeCloseTo(0, 9);
    expect(r?.[1].x).toBeCloseTo(50, 9);
    expect(r?.[1].y).toBeCloseTo(100, 9);
  });

  it('cap 180° (l’axe est le même) : mêmes repères, le nord est toujours le plus petit y', () => {
    const r = reperesDuPlan(sansReperes([bat('l', 'Long', 50, 50, { longueurM: 100, largeurM: 10, orientationDeg: 180 })]));
    expect(r?.[0].nom).toBe('bout nord de Long');
    expect(r?.[0].y).toBeLessThan(r?.[1].y ?? 0);
  });

  it('cap 20° : l’écart nord-sud (94 m) domine l’est-ouest (34 m) → nord/sud ; cap 60° : l’est-ouest domine → ouest/est', () => {
    expect(reperesDuPlan(sansReperes([bat('a', 'Tilt', 0, 0, { longueurM: 100, largeurM: 10, orientationDeg: 20 })]))?.[0].nom).toBe('bout nord de Tilt');
    expect(reperesDuPlan(sansReperes([bat('a', 'Tilt', 0, 0, { longueurM: 100, largeurM: 10, orientationDeg: 60 })]))?.[0].nom).toBe('bout ouest de Tilt');
  });

  it('un plus grand bâtiment de 8 m de long : ses bouts sont à moins de 10 m : pas de repères par défaut (null)', () => {
    expect(reperesDuPlan(sansReperes([bat('p', 'Cabane', 0, 0, { longueurM: 8, largeurM: 6 })]))).toBeNull();
  });

  it('10 m exactement : permis', () => {
    expect(reperesDuPlan(sansReperes([bat('p', 'Abri', 0, 0, { longueurM: 10, largeurM: 6 })]))).not.toBeNull();
  });

  it('des repères du fichier trop courts ne sont jamais remplacés : ils sont refusés à la lecture', () => {
    expect(lire(exemple({ reperes: [{ nom: 'a', x: 0, y: 0 }, { nom: 'b', x: 8, y: 0 }] })).ok).toBe(false);
  });
});

describe('T99 relecture : largeur d’allée et plafonds après l’échelle', () => {
  const serre = (o: Objet = {}): PlanPrepare =>
    planDe({
      ...entete,
      reperes: REPERES.map((r) => ({ ...r })),
      batiments: [bat('s', 'Serre à grille', 10, 20, { type: 'serre_chapelle', grille: { nb_chapelles: 2, nb_troncons: 2, largeur_allee_m: 4.4 }, ...o }), bat('n', 'Sans grille', 50, 20)],
      zones: [],
      planches: [],
    });
  const avec = (plan: PlanPrepare, d: number) => poserPlanDeuxPoints(plan, [{ x: 10, y: 20 }, { x: 10, y: 20 + d }]);

  it('×1,25 : la largeur d’allée 4,4 m devient 5,5 m ; sans grille : null', () => {
    const r = avec(serre(), 125);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.dimensions.allees[0]).toBeCloseTo(5.5, 9);
    expect(r.dimensions.allees[1]).toBeNull();
    expect(r.dimensions.allees).toHaveLength(2);
  });

  it('×1 : l’allée reste 4,4 m', () => {
    const r = avec(serre(), 100);
    if (r.ok) expect(r.dimensions.allees[0]).toBeCloseTo(4.4, 9);
    expect(r.ok).toBe(true);
  });

  it('un bâtiment de 480 m posé à ×1,1 (528 m) dépasse le plafond de 500 m : refusé, l’erreur nomme la limite', () => {
    const r = avec(serre({ longueurM: 480 }), 110);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toMatch(/500/);
  });

  it('une largeur de 190 m posée à ×1,1 (209 m) dépasse le plafond de 200 m : refusé', () => {
    const r = avec(serre({ largeurM: 190 }), 110);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toMatch(/200/);
  });

  it('pile au plafond : 400 m à ×1,25 = 500 m est permis', () => {
    expect(avec(serre({ longueurM: 400 }), 125).ok).toBe(true);
  });
});

describe('T99 règle 4 : la pose par deux points, exemple chiffré', () => {
  /**
   * Repères (0 ; 0) et (100 ; 0) dans le plan, touches (10 ; 20) et (10 ; 120) dans la ferme : k = 1, r = 0° − 90° → −90° (270°) : l'est du plan va au nord de la ferme.
   *   C (10 ; 20) cap 90, 40 × 9,6 : dx 10, dn −20 → (20 ; 10) → (30 ; 30), cap 90 + 270 = 0 ;
   *   contour (0 ; 10) : dx 0, dn −10 → (10 ; 0) → (20 ; 20) ; (20 ; 10) → dx 20, dn −10 → (10 ; 20) → (20 ; 40) ;
   *   planche (30 ; 0) cap 0 : dx 30, dn 0 → (0 ; 30) → (10 ; 50), cap 270.
   */
  const touches = [{ x: 10, y: 20 }, { x: 10, y: 120 }] as const;
  const pose = (t: readonly [{ x: number; y: number }, { x: number; y: number }] = touches) => {
    const r = poserPlanDeuxPoints(planDe(exemple()), t);
    if (!r.ok) throw new Error(r.erreur);
    return r;
  };

  it('k = 1, rotation 270°, aucun avertissement', () => {
    const r = pose();
    expect(r.echelle).toBeCloseTo(1, 12);
    expect(r.rotationDeg).toBeCloseTo(270, 9);
    expect(r.avertissement).toBeNull();
  });

  it('le bâtiment C se pose à (30 ; 30), cap 0 ; ses dimensions restent 40 × 9,6', () => {
    const r = pose();
    expect(r.pose.batiments[0]?.centre.x).toBeCloseTo(30, 9);
    expect(r.pose.batiments[0]?.centre.y).toBeCloseTo(30, 9);
    expect(r.pose.batiments[0]?.orientationDeg).toBeCloseTo(0, 9);
    expect(r.dimensions.batiments[0]).toEqual({ longueurM: 40, largeurM: 9.6 });
  });

  it('le contour suit : (0 ; 10) → (20 ; 20), (20 ; 10) → (20 ; 40)', () => {
    const c = pose().pose.zones[0]?.contour ?? [];
    expect(c).toHaveLength(4);
    expect(c[0]?.x).toBeCloseTo(20, 9);
    expect(c[0]?.y).toBeCloseTo(20, 9);
    expect(c[1]?.x).toBeCloseTo(20, 9);
    expect(c[1]?.y).toBeCloseTo(40, 9);
  });

  it('la planche (30 ; 0) cap 0 se pose à (10 ; 50), cap 270', () => {
    const p = pose().pose.planches[0];
    expect(p?.centre.x).toBeCloseTo(10, 9);
    expect(p?.centre.y).toBeCloseTo(50, 9);
    expect(p?.orientationDeg).toBeCloseTo(270, 9);
  });

  it('les deux repères vont exactement sur les deux touches (par la planche du repère 2 : un point du plan à (100 ; 0) → (10 ; 120))', () => {
    const o = exemple({ planches: [{ zone: 'z', code: 'P1', x: 100, y: 0, longueurM: 5, largeurM: 1, orientationDeg: 0 }, { zone: 'z', code: 'P2', x: 0, y: 0, longueurM: 5, largeurM: 1, orientationDeg: 0 }] });
    const r = poserPlanDeuxPoints(planDe(o), touches);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pose.planches[0]?.centre.x).toBeCloseTo(10, 9);
    expect(r.pose.planches[0]?.centre.y).toBeCloseTo(120, 9);
    expect(r.pose.planches[1]?.centre.x).toBeCloseTo(10, 9);
    expect(r.pose.planches[1]?.centre.y).toBeCloseTo(20, 9);
  });

  it('sans rotation : touches (0 ; 0) et (100 ; 0) → le plan est seulement translaté, y du plan (sud) devient le sud de la ferme', () => {
    const r = poserPlanDeuxPoints(planDe(exemple()), [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rotationDeg).toBeCloseTo(0, 9);
    expect(r.pose.batiments[0]?.centre.x).toBeCloseTo(10, 9);
    expect(r.pose.batiments[0]?.centre.y).toBeCloseTo(-20, 9);
    expect(r.pose.batiments[0]?.orientationDeg).toBeCloseTo(90, 9);
  });

  it('les repères du plan sont pris par défaut : un plan sans `reperes` se pose sur les bouts de son plus grand bâtiment', () => {
    const o = exemple();
    delete o.reperes;
    const plan = planDe({ ...o, batiments: [bat('g', 'Grande', 50, 0, { longueurM: 100, largeurM: 20 })], zones: [], planches: [] });
    const r = poserPlanDeuxPoints(plan, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.echelle).toBeCloseTo(1, 12);
    expect(r.pose.batiments[0]?.centre.x).toBeCloseTo(50, 9);
    expect(r.pose.batiments[0]?.centre.y).toBeCloseTo(0, 9);
  });

  it('ne modifie pas le plan', () => {
    const plan = planDe(exemple());
    const avant = JSON.stringify(plan);
    poserPlanDeuxPoints(plan, touches);
    expect(JSON.stringify(plan)).toBe(avant);
  });
});

describe('T99 règle 4 : l’échelle', () => {
  /** Touches espacées de `d` m, le long du nord, pour des repères distants de 100 m : k = d / 100. */
  const avec = (d: number) => poserPlanDeuxPoints(planDe(exemple()), [{ x: 10, y: 20 }, { x: 10, y: 20 + d }]);

  it('×1,25 (la borne haute) est permis : C se pose à (35 ; 32,5), 50 × 12 ; la planche 6,25 × 1,25 ; avertissement « ×1,25 »', () => {
    const r = avec(125);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.echelle).toBeCloseTo(1.25, 12);
    expect(r.pose.batiments[0]?.centre.x).toBeCloseTo(35, 9);
    expect(r.pose.batiments[0]?.centre.y).toBeCloseTo(32.5, 9);
    expect(r.dimensions.batiments[0]?.longueurM).toBeCloseTo(50, 9);
    expect(r.dimensions.batiments[0]?.largeurM).toBeCloseTo(12, 9);
    expect(r.dimensions.planches[0]?.longueurM).toBeCloseTo(6.25, 9);
    expect(r.dimensions.planches[0]?.largeurM).toBeCloseTo(1.25, 9);
    expect(r.pose.zones[0]?.contour[0]?.x).toBeCloseTo(22.5, 9);
    expect(r.avertissement).toMatch(/×1,25/);
  });

  it('×0,8 (la borne basse) est permis : longueurs et largeurs × 0,8', () => {
    const r = avec(80);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.dimensions.batiments[0]?.longueurM).toBeCloseTo(32, 9);
    expect(r.dimensions.batiments[0]?.largeurM).toBeCloseTo(7.68, 9);
    expect(r.avertissement).toMatch(/×0,8/);
  });

  it.each([[126, '1,26'], [79, '0,79'], [50, '0,5'], [200, '2'], [10, '0,1']])('à %s m pour 100 m : refusé, « Les deux points touchés ne correspondent pas au plan (échelle ×%s) : recommencez »', (d, k) => {
    const r = avec(d);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toBe(`Les deux points touchés ne correspondent pas au plan (échelle ×${k}) : recommencez`);
  });

  it('deux touches confondues : refusé (échelle nulle)', () => {
    const r = poserPlanDeuxPoints(planDe(exemple()), [{ x: 10, y: 20 }, { x: 10, y: 20 }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreur).toMatch(/ne correspondent pas au plan/);
  });

  it('×1,05 : « Plan mis à l’échelle ×1,05 », non bloquant (le plan est posé)', () => {
    const r = avec(105);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.avertissement).toMatch(/^Plan mis à l.échelle ×1,05$/);
  });

  it.each([[98], [100], [102]])('à %s m pour 100 m (de ×0,98 à ×1,02) : aucun avertissement', (d) => {
    const r = avec(d);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.avertissement).toBeNull();
  });

  it.each([[97, '0,97'], [103, '1,03']])('à %s m : juste hors de 0,98-1,02, avertissement ×%s', (d, k) => {
    const r = avec(d);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.avertissement).toMatch(new RegExp(`×${k}`));
  });
});
