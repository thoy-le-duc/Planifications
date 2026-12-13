/**
 * Tests d'acceptation T95 — importer un plan préparé : lecture stricte, bornes de taille, conflit de noms, pose
 * (docs/backlog/T95-importer-un-plan.md, règles 1 à 4). Pur : du texte et des mètres, ni DOM ni réseau. Tous les exemples sont fictifs.
 *
 * ── Contrat (à fournir dans packages/core/src/placement/plan-prepare.ts, exporté par '@planif/core/placement') ──
 *
 *   TAILLE_MAX_PLAN_OCTETS = 1_048_576      un texte de plus de 1 Mo (octets UTF-8, pas caractères) est refusé avant toute lecture
 *   ECRITURES_MAX_PLAN = 500                égal à ECRITURES_MAX_PAR_LOT ; éléments = bâtiments + zones + planches
 *   NOM_PLAN_MAX = 80
 *
 *   lirePlanPrepare(texte): ResultatLecturePlan
 *       { ok: true, plan }                       plan : PlanPrepare, exactement ci-dessous (sans `format` ni `version`)
 *       { ok: false, erreurs: readonly string[] } TOUTES les erreurs, en français, chacune commençant par son chemin puis « : »
 *                                                (« zones[3].contour : 2 points, il en faut 3 au moins ») ; jamais d'exception
 *     PlanPrepare   = { nom, batiments: PlanBatiment[], zones: PlanZone[], planches: PlanPlanche[] }
 *     PlanBatiment  = { ref, nom, type, x, y, longueurM, largeurM, hauteurM, orientationDeg, zone: string | null,
 *                       grille: { nb_chapelles, nb_troncons, largeur_allee_m } | null }          (zone et grille absents du fichier : null)
 *     PlanZone      = { ref, nom, typeAbri: TypeAbri | null, parent: string | null, contour: [x, y][] }   (typeAbri, parent absents : null)
 *     PlanPlanche   = { zone, code, x, y, longueurM, largeurM, orientationDeg }
 *     Les clés inconnues du fichier n'apparaissent pas dans le plan. Champs obligatoires : tous, sauf bâtiment.zone, bâtiment.grille,
 *     zone.typeAbri et zone.parent.
 *
 *   zonesEnConflit(plan, nomsExistants): string[]
 *       les noms (tels qu'écrits dans le plan, dans l'ordre du plan, sans doublon) des zones du plan dont le nom, sans majuscules ni
 *       espaces autour (nomComparable), est celui d'une zone déjà présente.
 *
 *   centreDuPlan(plan): { x, y }
 *       centre du rectangle englobant le plan, repère du fichier (x est, y sud) : bâtiments (rectangle tourné de leur cap), contours de
 *       zones, planches (rectangle tourné).
 *
 *   poserPlan(plan, { centre: {x, y}, orientationDeg }): PlanPose
 *       centre : le centre de la vue, repère de la ferme (x est, y NORD). Le plan est tourné de orientationDeg, sens horaire vu du ciel,
 *       autour du centre du plan, qui va au centre de la vue ; l'axe y du fichier (sud) devient l'axe y de la ferme (nord) inversé.
 *       PlanPose = { batiments: { centre, orientationDeg }[], zones: { contour: {x, y}[] }[], planches: { centre, orientationDeg }[] }
 *       dans l'ordre du plan ; les caps sont ramenés dans [0, 360[ ; aucune mutation du plan.
 */
import { describe, expect, it } from 'vitest';
import { ECRITURES_MAX_PAR_LOT } from '@planif/core';
import {
  ECRITURES_MAX_PLAN,
  NOM_PLAN_MAX,
  TAILLE_MAX_PLAN_OCTETS,
  TYPES_BATIMENT,
  centreDuPlan,
  lirePlanPrepare,
  poserPlan,
  zonesEnConflit,
} from '@planif/core/placement';

type Objet = Record<string, unknown>;

/** L'exemple du ticket (fictif). */
function exemple(): Objet {
  return {
    format: 'planifications/plan',
    version: 1,
    nom: 'Plan de démonstration',
    batiments: [
      {
        ref: 'b1',
        nom: 'Serre A',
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
      { ref: 'z1', nom: 'Serre A', typeAbri: 'serre', contour: [[0, 0], [120, 0], [120, 57.6], [0, 57.6]] },
      { ref: 'z2', nom: 'A1', parent: 'z1', contour: [[0, 0], [38, 0], [38, 9.6], [0, 9.6]] },
    ],
    planches: [{ zone: 'z2', code: 'A1-1', x: 19, y: 1.8, longueurM: 37, largeurM: 1.2, orientationDeg: 90 }],
  };
}

/** Longueur UTF-8 d'un texte, en octets (le cœur n'a ni TextEncoder ni Buffer dans ses types). */
function octets(texte: string): number {
  let n = 0;
  for (const c of texte) {
    const p = c.codePointAt(0) ?? 0;
    n += p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4;
  }
  return n;
}
const lire = (o: unknown): ReturnType<typeof lirePlanPrepare> => lirePlanPrepare(JSON.stringify(o));
const lignes = (o: Objet, cle: 'batiments' | 'zones' | 'planches'): Objet[] => {
  const l = o[cle];
  if (!Array.isArray(l)) throw new Error(`${cle} absent`);
  return l as Objet[];
};
/** L'élément `i` de la liste `cle`, à modifier en place. */
function el(o: Objet, cle: 'batiments' | 'zones' | 'planches', i: number): Objet {
  const e = lignes(o, cle)[i];
  if (e === undefined) throw new Error(`${cle}[${String(i)}] absent`);
  return e;
}
function grille(o: Objet): Objet {
  const g = el(o, 'batiments', 0).grille;
  if (typeof g !== 'object' || g === null) throw new Error('grille absente');
  return g as Objet;
}

function erreursDe(o: unknown): readonly string[] {
  const r = lire(o);
  expect(r.ok, 'le plan doit être refusé').toBe(false);
  return r.ok ? [] : r.erreurs;
}

function planDe(o: unknown): Extract<ReturnType<typeof lirePlanPrepare>, { ok: true }>['plan'] {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}

describe('T95 règle 1 : un plan valide est lu exactement', () => {
  it('l’exemple du ticket : tout est repris, les champs absents deviennent null, format et version ne restent pas', () => {
    expect(planDe(exemple())).toEqual({
      nom: 'Plan de démonstration',
      batiments: [
        {
          ref: 'b1',
          nom: 'Serre A',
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
        { ref: 'z1', nom: 'Serre A', typeAbri: 'serre', parent: null, contour: [[0, 0], [120, 0], [120, 57.6], [0, 57.6]] },
        { ref: 'z2', nom: 'A1', typeAbri: null, parent: 'z1', contour: [[0, 0], [38, 0], [38, 9.6], [0, 9.6]] },
      ],
      planches: [{ zone: 'z2', code: 'A1-1', x: 19, y: 1.8, longueurM: 37, largeurM: 1.2, orientationDeg: 90 }],
    });
  });

  it('un bâtiment sans zone ni grille : null ; un plan sans bâtiment, sans zone, sans planche est permis', () => {
    const o = exemple();
    o.batiments = [{ ref: 'h', nom: 'Hangar', type: 'hangar', x: 0, y: 0, longueurM: 10, largeurM: 5, hauteurM: 3, orientationDeg: 0 }];
    o.zones = [];
    o.planches = [];
    expect(planDe(o).batiments[0]).toMatchObject({ zone: null, grille: null });
    expect(planDe({ format: 'planifications/plan', version: 1, nom: 'Vide', batiments: [], zones: [], planches: [] })).toEqual({ nom: 'Vide', batiments: [], zones: [], planches: [] });
  });

  it('tous les types de bâtiment de l’appli et tous les types d’abri sont acceptés', () => {
    for (const type of TYPES_BATIMENT) {
      const o = exemple();
      Object.assign(el(o, 'batiments', 0), { type });
      expect(lire(o).ok, `type ${type}`).toBe(true);
    }
    for (const typeAbri of ['plein_champ', 'tunnel', 'serre', 'hors_sol']) {
      const o = exemple();
      Object.assign(el(o, 'zones', 0), { typeAbri });
      expect(lire(o).ok, `abri ${typeAbri}`).toBe(true);
    }
  });

  it('les clés inconnues sont ignorées, à la racine comme dans les éléments, et n’entrent pas dans le plan', () => {
    const o = exemple();
    o.couleur = 'rouge';
    o.arbres = [{ x: 1, y: 2 }];
    Object.assign(el(o, 'batiments', 0), { commentaire: 'x' });
    Object.assign(el(o, 'planches', 0), { inconnue: 1 });
    const plan = planDe(o);
    expect(plan).toEqual(planDe(exemple()));
    expect(Object.keys(plan).sort()).toEqual(['batiments', 'nom', 'planches', 'zones']);
  });

  it('les bornes incluses sont permises : dimensions 0,1 et 2 000, coordonnées ±5 000, hauteur 30, orientation 0 et 360, nom de 80 caractères', () => {
    const o = exemple();
    Object.assign(el(o, 'batiments', 0), { nom: 'a'.repeat(80), x: -5000, y: 5000, longueurM: 2000, largeurM: 0.1, hauteurM: 30, orientationDeg: 360 });
    Object.assign(el(o, 'planches', 0), { x: 5000, y: -5000, longueurM: 0.1, largeurM: 2000, orientationDeg: 0 });
    expect(lire(o).ok).toBe(true);
  });

  it('un nom qui ressemble à du HTML est lu tel quel, comme du texte', () => {
    const nom = '<img src=x onerror=alert(1)>';
    const o = exemple();
    o.nom = nom;
    Object.assign(el(o, 'batiments', 0), { nom });
    Object.assign(el(o, 'zones', 1), { nom });
    const plan = planDe(o);
    expect(plan.nom).toBe(nom);
    expect(plan.batiments[0]?.nom).toBe(nom);
    expect(plan.zones[1]?.nom).toBe(nom);
  });

  it('une clé __proto__ dans le fichier ne pollue rien', () => {
    const texte = JSON.stringify(exemple()).replace('{', '{"__proto__":{"pollue":true},');
    const r = lirePlanPrepare(texte);
    expect(r.ok).toBe(true);
    expect(Reflect.get({}, 'pollue')).toBeUndefined();
    if (r.ok) expect(Object.prototype.hasOwnProperty.call(r.plan, 'pollue')).toBe(false);
  });
});

describe('T95 règle 1 : chaque refus, avec son chemin', () => {
  it('un JSON illisible, ou qui n’est pas un objet : refusé, une erreur en français, sans exception', () => {
    for (const texte of ['', '{pas du json', '[]', 'null', '42', '"texte"']) {
      const r = lirePlanPrepare(texte);
      expect(r.ok, texte).toBe(false);
      if (!r.ok) {
        expect(r.erreurs.length).toBeGreaterThan(0);
        expect(r.erreurs.every((e) => e.trim() !== '')).toBe(true);
      }
    }
  });

  const cas: readonly (readonly [string, (o: Objet) => void, RegExp])[] = [
    ['un mauvais format', (o) => { o.format = 'autre/chose'; }, /^format\b/],
    ['un format absent', (o) => { delete o.format; }, /^format\b/],
    ['une mauvaise version', (o) => { o.version = 2; }, /^version\b/],
    ['une version de mauvais type', (o) => { o.version = '1'; }, /^version\b/],
    ['un nom de plan absent', (o) => { delete o.nom; }, /^nom\b/],
    ['des bâtiments qui ne sont pas une liste', (o) => { o.batiments = {}; }, /^batiments\b/],
    ['des zones absentes', (o) => { delete o.zones; }, /^zones\b/],
    ['des planches absentes', (o) => { delete o.planches; }, /^planches\b/],
    ['un champ manquant (x du bâtiment)', (o) => { delete el(o, 'batiments', 0).x; }, /^batiments\[0\]\.x\b/],
    ['un champ manquant (code de la planche)', (o) => { delete el(o, 'planches', 0).code; }, /^planches\[0\]\.code\b/],
    ['un champ manquant (contour de la zone)', (o) => { delete el(o, 'zones', 1).contour; }, /^zones\[1\]\.contour\b/],
    ['un mauvais type (x en texte)', (o) => { el(o, 'batiments', 0).x = '60'; }, /^batiments\[0\]\.x\b/],
    ['un mauvais type (nom en nombre)', (o) => { el(o, 'zones', 0).nom = 12; }, /^zones\[0\]\.nom\b/],
    ['une longueur négative', (o) => { el(o, 'batiments', 0).longueurM = -5; }, /^batiments\[0\]\.longueurM\b/],
    ['une largeur nulle', (o) => { el(o, 'batiments', 0).largeurM = 0; }, /^batiments\[0\]\.largeurM\b/],
    ['une dimension sous 0,1 m', (o) => { el(o, 'planches', 0).largeurM = 0.09; }, /^planches\[0\]\.largeurM\b/],
    ['une dimension au-dessus de 2 000 m', (o) => { el(o, 'planches', 0).longueurM = 2000.1; }, /^planches\[0\]\.longueurM\b/],
    ['une coordonnée au-dessus de 5 000 m', (o) => { el(o, 'batiments', 0).x = 5000.1; }, /^batiments\[0\]\.x\b/],
    ['une coordonnée sous −5 000 m', (o) => { el(o, 'planches', 0).y = -5000.1; }, /^planches\[0\]\.y\b/],
    ['une coordonnée de contour hors bornes', (o) => { el(o, 'zones', 0).contour = [[0, 0], [9999, 0], [0, 10]]; }, /^zones\[0\]\.contour\b/],
    ['une hauteur au-dessus de 30 m', (o) => { el(o, 'batiments', 0).hauteurM = 30.1; }, /^batiments\[0\]\.hauteurM\b/],
    ['une hauteur négative', (o) => { el(o, 'batiments', 0).hauteurM = -1; }, /^batiments\[0\]\.hauteurM\b/],
    ['une orientation au-dessus de 360', (o) => { el(o, 'batiments', 0).orientationDeg = 360.5; }, /^batiments\[0\]\.orientationDeg\b/],
    ['une orientation négative', (o) => { el(o, 'planches', 0).orientationDeg = -1; }, /^planches\[0\]\.orientationDeg\b/],
    ['un ref de bâtiment en double', (o) => { lignes(o, 'batiments').push({ ...el(o, 'batiments', 0) }); }, /^batiments\[1\]\.ref\b/],
    ['un ref de zone en double', (o) => { el(o, 'zones', 1).ref = 'z1'; }, /^zones\[1\]\.ref\b/],
    ['un ref vide', (o) => { el(o, 'zones', 1).ref = ''; }, /^zones\[1\]\.ref\b/],
    ['un bâtiment qui abrite une zone qui n’existe pas', (o) => { el(o, 'batiments', 0).zone = 'z9'; }, /^batiments\[0\]\.zone\b/],
    ['un parent qui n’existe pas', (o) => { el(o, 'zones', 1).parent = 'z9'; }, /^zones\[1\]\.parent\b/],
    ['une planche dans une zone qui n’existe pas', (o) => { el(o, 'planches', 0).zone = 'z9'; }, /^planches\[0\]\.zone\b/],
    ['une zone qui est son propre parent', (o) => { el(o, 'zones', 0).parent = 'z1'; }, /^zones\[\d\]\.parent\b/],
    ['un cycle de parents (z1 → z2 → z1)', (o) => { el(o, 'zones', 0).parent = 'z2'; }, /^zones\[\d\]\.parent\b/],
    ['un nom de plan vide', (o) => { o.nom = ''; }, /^nom\b/],
    ['un nom de bâtiment fait d’espaces', (o) => { el(o, 'batiments', 0).nom = '   '; }, /^batiments\[0\]\.nom\b/],
    ['un nom de zone de 81 caractères', (o) => { el(o, 'zones', 0).nom = 'a'.repeat(NOM_PLAN_MAX + 1); }, /^zones\[0\]\.nom\b/],
    ['un caractère de contrôle dans le nom du plan', (o) => { o.nom = 'Plan\u0007'; }, /^nom\b/],
    ['un retour à la ligne dans un nom de zone', (o) => { el(o, 'zones', 1).nom = 'A\n1'; }, /^zones\[1\]\.nom\b/],
    ['un caractère nul dans un code de planche', (o) => { el(o, 'planches', 0).code = 'A1\u0000'; }, /^planches\[0\]\.code\b/],
    ['un code de planche vide', (o) => { el(o, 'planches', 0).code = ''; }, /^planches\[0\]\.code\b/],
    ['un type de bâtiment inconnu', (o) => { el(o, 'batiments', 0).type = 'chateau'; }, /^batiments\[0\]\.type\b/],
    ['un type d’abri inconnu', (o) => { el(o, 'zones', 0).typeAbri = 'volcan'; }, /^zones\[0\]\.typeAbri\b/],
    ['un contour de 2 points', (o) => { el(o, 'zones', 1).contour = [[0, 0], [5, 5]]; }, /^zones\[1\]\.contour\b/],
    ['un contour vide', (o) => { el(o, 'zones', 1).contour = []; }, /^zones\[1\]\.contour\b/],
    ['un contour de 201 points', (o) => { el(o, 'zones', 1).contour = Array.from({ length: 201 }, (_x, i) => [i, (i * i) % 50]); }, /^zones\[1\]\.contour\b/],
    ['un point de contour à une seule coordonnée', (o) => { el(o, 'zones', 1).contour = [[0, 0], [5], [5, 5]]; }, /^zones\[1\]\.contour\b/],
    ['un point de contour en texte', (o) => { el(o, 'zones', 1).contour = [[0, 0], ['5', 0], [5, 5]]; }, /^zones\[1\]\.contour\b/],
    ['une grille à 0 chapelle', (o) => { grille(o).nb_chapelles = 0; }, /^batiments\[0\]\.grille\b/],
    ['une grille à un nombre de tronçons non entier', (o) => { grille(o).nb_troncons = 1.5; }, /^batiments\[0\]\.grille\b/],
    ['une grille à allée négative', (o) => { grille(o).largeur_allee_m = -1; }, /^batiments\[0\]\.grille\b/],
    ['une grille incomplète', (o) => { delete grille(o).nb_troncons; }, /^batiments\[0\]\.grille\b/],
  ];

  it.each(cas)('refuse %s', (_nom, modifier, chemin) => {
    const o = exemple();
    modifier(o);
    const erreurs = erreursDe(o);
    expect(erreurs.some((e) => chemin.test(e)), `une erreur sur le bon chemin parmi : ${erreurs.join(' | ')}`).toBe(true);
    expect(erreurs.every((e) => e.includes(' : ')), 'chemin, deux-points, explication').toBe(true);
  });

  it('refuse un nombre non fini (1e999 est lu comme l’infini par JSON.parse)', () => {
    const texte = JSON.stringify(exemple()).replace('"x":60', '"x":1e999');
    expect(texte).toContain('1e999');
    const r = lirePlanPrepare(texte);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.some((e) => /^batiments\[0\]\.x\b/.test(e))).toBe(true);
  });

  it('l’exemple du ticket : « zones[3].contour : 2 points, il en faut 3 au moins »', () => {
    const o = exemple();
    lignes(o, 'zones').push(
      { ref: 'z3', nom: 'A2', parent: 'z1', contour: [[0, 0], [1, 0], [1, 1]] },
      { ref: 'z4', nom: 'A3', parent: 'z1', contour: [[0, 0], [1, 1]] },
    );
    expect(erreursDe(o)).toContain('zones[3].contour : 2 points, il en faut 3 au moins');
  });

  it('toutes les erreurs sont renvoyées en une fois, pas seulement la première', () => {
    const o = exemple();
    o.nom = '';
    el(o, 'batiments', 0).x = 'ici';
    el(o, 'batiments', 0).type = 'chateau';
    el(o, 'zones', 1).contour = [[0, 0]];
    el(o, 'planches', 0).zone = 'z9';
    const erreurs = erreursDe(o);
    for (const chemin of [/^nom\b/, /^batiments\[0\]\.x\b/, /^batiments\[0\]\.type\b/, /^zones\[1\]\.contour\b/, /^planches\[0\]\.zone\b/]) {
      expect(
        erreurs.some((e) => chemin.test(e)),
        `${String(chemin)} dans ${erreurs.join(' | ')}`,
      ).toBe(true);
    }
    expect(erreurs.length).toBeGreaterThanOrEqual(5);
  });

  it('un seul champ en défaut ne fait pas inventer d’autres erreurs : une erreur, une ligne', () => {
    const o = exemple();
    el(o, 'planches', 0).orientationDeg = 400;
    expect(erreursDe(o)).toHaveLength(1);
  });
});

describe('T95 règle 2 : taille', () => {
  it('ECRITURES_MAX_PLAN est ECRITURES_MAX_PAR_LOT (500), la taille au plus 1 Mo', () => {
    expect(ECRITURES_MAX_PLAN).toBe(ECRITURES_MAX_PAR_LOT);
    expect(ECRITURES_MAX_PLAN).toBe(500);
    expect(TAILLE_MAX_PLAN_OCTETS).toBe(1_048_576);
  });

  it('un texte de plus de 1 Mo est refusé sans être lu : même un texte qui n’est pas du JSON ne dit que la taille', () => {
    const r = lirePlanPrepare('a'.repeat(TAILLE_MAX_PLAN_OCTETS + 1));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erreurs).toHaveLength(1);
      expect(r.erreurs[0]).toMatch(/1 Mo/);
    }
  });

  it('la taille se compte en octets UTF-8 : 524 289 « é » font 1 048 578 octets, refusés', () => {
    const r = lirePlanPrepare('é'.repeat(524_289));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.some((e) => e.includes('1 Mo'))).toBe(true);
  });

  it('un plan valide de exactement 1 048 576 octets est lu ; un octet de plus, refusé', () => {
    const base = { ...exemple(), remplissage: '' };
    const manque = TAILLE_MAX_PLAN_OCTETS - octets(JSON.stringify(base));
    const exact = JSON.stringify({ ...base, remplissage: 'a'.repeat(manque) });
    expect(octets(exact)).toBe(TAILLE_MAX_PLAN_OCTETS);
    expect(lirePlanPrepare(exact).ok).toBe(true);
    const trop = JSON.stringify({ ...base, remplissage: 'a'.repeat(manque + 1) });
    expect(lirePlanPrepare(trop).ok).toBe(false);
  });

  /** 1 bâtiment, 1 zone et `n` planches : n + 2 éléments. */
  function avecPlanches(n: number): Objet {
    return {
      format: 'planifications/plan',
      version: 1,
      nom: 'Gros plan',
      batiments: [{ ref: 'b', nom: 'Serre', type: 'serre_tunnel', x: 0, y: 0, longueurM: 50, largeurM: 20, hauteurM: 4, orientationDeg: 0, zone: 'z' }],
      zones: [{ ref: 'z', nom: 'Serre', typeAbri: 'tunnel', contour: [[0, 0], [50, 0], [50, 20], [0, 20]] }],
      planches: Array.from({ length: n }, (_x, i) => ({ zone: 'z', code: `P${String(i + 1)}`, x: 1, y: 1, longueurM: 10, largeurM: 1, orientationDeg: 0 })),
    };
  }

  it('500 éléments (1 + 1 + 498) : lu', () => {
    expect(lire(avecPlanches(498)).ok).toBe(true);
  });

  it('501 éléments : refusé, avec le compte et la consigne', () => {
    const erreurs = erreursDe(avecPlanches(499));
    expect(erreurs.some((e) => e.includes('501 éléments, 500 au plus par import : coupez le plan en deux fichiers'))).toBe(true);
  });

  it('l’exemple du ticket : 612 éléments, 500 au plus par import', () => {
    const erreurs = erreursDe(avecPlanches(610));
    expect(erreurs.some((e) => e.includes('612 éléments, 500 au plus par import : coupez le plan en deux fichiers'))).toBe(true);
  });
});

describe('T95 règle 3 : pas de doublon silencieux', () => {
  const plan = (): ReturnType<typeof planDe> => planDe(exemple());

  it('aucune zone existante de ce nom : aucun conflit', () => {
    expect(zonesEnConflit(plan(), ['Plein champ', 'Tunnel 1'])).toEqual([]);
    expect(zonesEnConflit(plan(), [])).toEqual([]);
  });

  it('les noms en conflit sont rendus tels qu’écrits dans le plan, sans majuscules ni espaces autour pour comparer', () => {
    expect(zonesEnConflit(plan(), ['  serre a '])).toEqual(['Serre A']);
  });

  it('une sous-zone compte aussi, l’ordre est celui du plan, sans doublon', () => {
    expect(zonesEnConflit(plan(), ['A1', 'Serre A', 'A1'])).toEqual(['Serre A', 'A1']);
  });
});

describe('T95 règle 4 : la pose (centre et rotation), exemple chiffré', () => {
  /**
   * Repère du fichier : x est, y SUD. Un bâtiment A de 40 × 9,6 m, cap 90° (sa longueur est-ouest), centre (20 ; 4,8) : il occupe
   * x 0…40, y 0…9,6. Un bâtiment B carré de 10 m, cap 0°, centre (50 ; 5) : x 45…55, y 0…10. Une zone de contour 0…55 × 0…10 et une
   * planche (centre (10 ; 2), cap 0°). Rectangle englobant : x 0…55, y 0…10, centre (27,5 ; 5).
   *
   * Pose au centre de la vue (100 ; 200) (repère de la ferme : y vers le nord), rotation 90° horaire :
   *   écart d'un point au centre du plan (dx est, dn nord = −dy fichier) → x' = dx·cos + dn·sin, y' = −dx·sin + dn·cos.
   *   A : dx −7,5, dn +0,2 → (0,2 ; 7,5) → (100,2 ; 207,5), cap 90 + 90 = 180.
   *   B : dx +22,5, dn 0 → (0 ; −22,5) → (100 ; 177,5), cap 0 + 90 = 90 (l'est devient le sud).
   *   zone : (0,0) → (105 ; 227,5), (55,0) → (105 ; 172,5), (55,10) → (95 ; 172,5), (0,10) → (95 ; 227,5).
   *   planche : dx −17,5, dn +3 → (3 ; 17,5) → (103 ; 217,5), cap 90.
   */
  function plan(): ReturnType<typeof planDe> {
    return planDe({
      format: 'planifications/plan',
      version: 1,
      nom: 'Exemple de pose',
      batiments: [
        { ref: 'a', nom: 'A', type: 'hangar', x: 20, y: 4.8, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 90 },
        { ref: 'b', nom: 'B', type: 'local', x: 50, y: 5, longueurM: 10, largeurM: 10, hauteurM: 3, orientationDeg: 0 },
      ],
      zones: [{ ref: 'z', nom: 'Z', typeAbri: 'plein_champ', contour: [[0, 0], [55, 0], [55, 10], [0, 10]] }],
      planches: [{ zone: 'z', code: 'P1', x: 10, y: 2, longueurM: 4, largeurM: 1, orientationDeg: 0 }],
    });
  }

  it('le centre du plan est celui du rectangle englobant (27,5 ; 5), cap des bâtiments compris', () => {
    const c = centreDuPlan(plan());
    expect(c.x).toBeCloseTo(27.5, 6);
    expect(c.y).toBeCloseTo(5, 6);
  });

  it('le rectangle englobant suit l’emprise tournée : un bâtiment de 40 × 9,6 m à 90° et un autre à 0° donnent 40 m d’est en ouest', () => {
    const deux = planDe({
      format: 'planifications/plan',
      version: 1,
      nom: 'Deux bâtiments',
      batiments: [
        { ref: 'a', nom: 'A', type: 'hangar', x: 20, y: 4.8, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 90 },
        { ref: 'b', nom: 'B', type: 'hangar', x: 20, y: 24.8, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 0 },
      ],
      zones: [],
      planches: [],
    });
    // A occupe x 0…40, y 0…9,6 ; B (cap 0°, longueur nord-sud) occupe x 15,2…24,8, y 4,8…44,8 : englobant x 0…40, y 0…44,8.
    const c = centreDuPlan(deux);
    expect(c.x).toBeCloseTo(20, 6);
    expect(c.y).toBeCloseTo(22.4, 6);
  });

  it('rotation 90° autour du centre : les chiffres de l’exemple', () => {
    const p = poserPlan(plan(), { centre: { x: 100, y: 200 }, orientationDeg: 90 });
    const [a, b] = p.batiments;
    expect(a?.centre.x).toBeCloseTo(100.2, 6);
    expect(a?.centre.y).toBeCloseTo(207.5, 6);
    expect(a?.orientationDeg).toBeCloseTo(180, 6);
    expect(b?.centre.x).toBeCloseTo(100, 6);
    expect(b?.centre.y).toBeCloseTo(177.5, 6);
    expect(b?.orientationDeg).toBeCloseTo(90, 6);
    const contour = p.zones[0]?.contour ?? [];
    const attendu = [{ x: 105, y: 227.5 }, { x: 105, y: 172.5 }, { x: 95, y: 172.5 }, { x: 95, y: 227.5 }];
    expect(contour).toHaveLength(4);
    for (const [i, pt] of attendu.entries()) {
      expect(contour[i]?.x, `sommet ${String(i)} x`).toBeCloseTo(pt.x, 6);
      expect(contour[i]?.y, `sommet ${String(i)} y`).toBeCloseTo(pt.y, 6);
    }
    const planche = p.planches[0];
    expect(planche?.centre.x).toBeCloseTo(103, 6);
    expect(planche?.centre.y).toBeCloseTo(217.5, 6);
    expect(planche?.orientationDeg).toBeCloseTo(90, 6);
  });

  it('rotation 0° : une simple translation, l’axe y du fichier (sud) est inversé vers le nord de la ferme', () => {
    const p = poserPlan(plan(), { centre: { x: 100, y: 200 }, orientationDeg: 0 });
    expect(p.batiments[0]?.centre.x).toBeCloseTo(92.5, 6);
    expect(p.batiments[0]?.centre.y).toBeCloseTo(200.2, 6);
    expect(p.batiments[0]?.orientationDeg).toBeCloseTo(90, 6);
    expect(p.batiments[1]?.centre.x).toBeCloseTo(122.5, 6);
    expect(p.batiments[1]?.centre.y).toBeCloseTo(200, 6);
    expect(p.zones[0]?.contour[0]?.x).toBeCloseTo(72.5, 6);
    expect(p.zones[0]?.contour[0]?.y).toBeCloseTo(205, 6);
  });

  it('les caps sont ramenés dans [0, 360[ : 90° + 300° = 30°', () => {
    const p = poserPlan(plan(), { centre: { x: 0, y: 0 }, orientationDeg: 300 });
    expect(p.batiments[0]?.orientationDeg).toBeCloseTo(30, 6);
    expect(p.batiments[1]?.orientationDeg).toBeCloseTo(300, 6);
  });

  it('une rotation de 180° envoie le centre d’un coin à l’opposé, et la pose ne modifie pas le plan', () => {
    const avant = JSON.stringify(plan());
    const p = plan();
    const pose = poserPlan(p, { centre: { x: 0, y: 0 }, orientationDeg: 180 });
    expect(JSON.stringify(p)).toBe(avant);
    // B est à 22,5 m à l'est du centre : après 180°, à 22,5 m à l'ouest.
    expect(pose.batiments[1]?.centre.x).toBeCloseTo(-22.5, 6);
    expect(pose.batiments[1]?.centre.y).toBeCloseTo(0, 6);
  });

  it('les distances entre éléments sont conservées par la rotation', () => {
    const p = plan();
    const pose = poserPlan(p, { centre: { x: 1234, y: -567 }, orientationDeg: 37 });
    const [a, b] = pose.batiments;
    const d = Math.hypot((a?.centre.x ?? 0) - (b?.centre.x ?? 0), (a?.centre.y ?? 0) - (b?.centre.y ?? 0));
    expect(d).toBeCloseTo(Math.hypot(30, 0.2), 6);
  });
});
