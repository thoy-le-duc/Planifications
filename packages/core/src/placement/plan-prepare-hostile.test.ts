/**
 * Tests T95 (relecture critique) — fichier hostile, noms, plan vide, grands contours. Complète ./plan-prepare.test.ts (qui garde son
 * contrat). Pur, exemples fictifs.
 *
 * ── Contrat ajouté ──
 *   lirePlanPrepare : dès que bâtiments + zones + planches dépasse 500, UNE erreur « N éléments, 500 au plus par import… », sans lire les
 *       éléments ; au plus 30 erreurs détaillées, puis, s'il y en avait davantage, une dernière ligne « et N autres erreurs » (N = le reste,
 *       toujours au moins 2) ; la recherche de boucles de parents est linéaire ; un plan sans aucun élément est refusé (« plan vide »).
 *   Tout texte du fichier (nom du plan, ref, nom, code) refuse U+200B…U+200F, U+202A…U+202E, U+2066…U+2069, U+FEFF (en plus des contrôles).
 *   Deux zones de même nom (NFKC, espaces internes ramenés à un seul, espace insécable comprise, sans casse ni accents) : refusé, chemin
 *   `zones[i].nom` ; deux bâtiments de même nom : `batiments[i].nom` (un bâtiment et une zone peuvent porter le même nom).
 *   zonesEnConflit compare de la même façon.
 *   centreDuPlan et poserPlan : min et max par boucle, jamais Math.min(...liste) (150 000 points sans plantage).
 */
import { describe, expect, it } from 'vitest';
import { centreDuPlan, lirePlanPrepare, poserPlan, zonesEnConflit, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

function exemple(): Objet {
  return {
    format: 'planifications/plan',
    version: 1,
    nom: 'Plan de démonstration',
    batiments: [{ ref: 'b1', nom: 'Serre A', type: 'serre_chapelle', x: 60, y: 30, longueurM: 120, largeurM: 57.6, hauteurM: 6, orientationDeg: 90, zone: 'z1', grille: { nb_chapelles: 6, nb_troncons: 3, largeur_allee_m: 4.7 } }],
    zones: [
      { ref: 'z1', nom: 'Serre A', typeAbri: 'serre', contour: [[0, 0], [120, 0], [120, 57.6], [0, 57.6]] },
      { ref: 'z2', nom: 'A1', parent: 'z1', contour: [[0, 0], [38, 0], [38, 9.6], [0, 9.6]] },
    ],
    planches: [{ zone: 'z2', code: 'A1-1', x: 19, y: 1.8, longueurM: 37, largeurM: 1.2, orientationDeg: 90 }],
  };
}
const liste = (o: Objet, cle: 'batiments' | 'zones' | 'planches'): Objet[] => o[cle] as Objet[];
function el(o: Objet, cle: 'batiments' | 'zones' | 'planches', i: number): Objet {
  const e = liste(o, cle)[i];
  if (e === undefined) throw new Error(`${cle}[${String(i)}] absent`);
  return e;
}
const lire = (o: unknown): ReturnType<typeof lirePlanPrepare> => lirePlanPrepare(JSON.stringify(o));
function erreursDe(r: ReturnType<typeof lirePlanPrepare>): readonly string[] {
  expect(r.ok, 'le plan doit être refusé').toBe(false);
  return r.ok ? [] : r.erreurs;
}
function planDe(o: unknown): PlanPrepare {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}
const enteteVide = '{"format":"planifications/plan","version":1,"nom":"x","batiments":[],"zones":[],"planches":[';

describe('T95 relecture : un fichier hostile ne fige pas le téléphone', () => {
  it('1 Mo de {} dans planches : une seule erreur, celle du nombre d’éléments, vite', () => {
    const n = 349_000;
    const texte = `${enteteVide}${'{},'.repeat(n - 1)}{}]}`;
    expect(texte.length).toBeLessThanOrEqual(1_048_576);
    const debut = Date.now();
    const erreurs = erreursDe(lirePlanPrepare(texte));
    expect(Date.now() - debut).toBeLessThan(1000);
    expect(erreurs).toHaveLength(1);
    expect(erreurs[0]).toContain('349 000 éléments, 500 au plus par import');
  });

  it('501 planches vides : une seule erreur (le compte), les éléments ne sont pas lus', () => {
    const erreurs = erreursDe(lirePlanPrepare(`${enteteVide}${'{},'.repeat(500)}{}]}`));
    expect(erreurs).toHaveLength(1);
    expect(erreurs[0]).toContain('501 éléments, 500 au plus par import');
  });

  it('500 zones de 200 points ["",""] : au plus 31 lignes, dont « et N autres erreurs » en dernier', () => {
    const point = '["",""]';
    const contour = `[${Array.from({ length: 200 }, () => point).join(',')}]`;
    const zones = Array.from({ length: 500 }, (_x, i) => `{"ref":"z${String(i)}","nom":"Zone ${String(i)}","contour":${contour}}`).join(',');
    const texte = `{"format":"planifications/plan","version":1,"nom":"x","batiments":[],"zones":[${zones}],"planches":[]}`;
    expect(texte.length).toBeLessThanOrEqual(1_048_576);
    const erreurs = erreursDe(lirePlanPrepare(texte));
    expect(erreurs.length).toBeLessThanOrEqual(31);
    expect(erreurs).toHaveLength(31);
    expect(erreurs[30]).toMatch(/^et \d+ autres erreurs$/);
    expect(Number(/\d+/.exec(erreurs[30] ?? '')?.[0])).toBeGreaterThanOrEqual(2);
    expect(erreurs.slice(0, 30).every((e) => e.includes(' : ') && !e.startsWith('et '))).toBe(true);
  });

  /** n planches dans une zone qui n'existe pas : une erreur chacune. */
  function planches(n: number): Objet {
    const o = exemple();
    o.planches = Array.from({ length: n }, (_x, i) => ({ zone: 'zX', code: `P${String(i)}`, x: 1, y: 1, longueurM: 5, largeurM: 1, orientationDeg: 0 }));
    return o;
  }

  it('exactement 30 erreurs : toutes affichées, pas de ligne « et … autres »', () => {
    const erreurs = erreursDe(lire(planches(30)));
    expect(erreurs).toHaveLength(30);
    expect(erreurs.some((e) => e.startsWith('et '))).toBe(false);
  });

  it('32 erreurs : les 30 premières, puis « et 2 autres erreurs »', () => {
    const erreurs = erreursDe(lire(planches(32)));
    expect(erreurs).toHaveLength(31);
    expect(erreurs[0]).toMatch(/^planches\[0\]\.zone\b/);
    expect(erreurs[29]).toMatch(/^planches\[29\]\.zone\b/);
    expect(erreurs[30]).toBe('et 2 autres erreurs');
  });

  /** Une chaîne de n zones (z0 est la racine), chacune fille de la précédente ; `bouclee` : la racine devient fille de la dernière. */
  function chaine(n: number, bouclee: boolean): string {
    const zones = Array.from({ length: n }, (_x, i) => {
      const parent = i > 0 ? `"parent":"z${String(i - 1)}",` : bouclee ? `"parent":"z${String(n - 1)}",` : '';
      return `{"ref":"z${String(i)}","nom":"Zone ${String(i)}",${parent}"contour":[[0,0],[10,0],[10,10]]}`;
    });
    return `{"format":"planifications/plan","version":1,"nom":"x","batiments":[],"zones":[${zones.join(',')}],"planches":[]}`;
  }

  it('une chaîne de 4 000 zones se lit en moins de 300 ms (refusée : trop d’éléments)', () => {
    const texte = chaine(4000, false);
    const debut = Date.now();
    const r = lirePlanPrepare(texte);
    expect(Date.now() - debut).toBeLessThan(300);
    expect(r.ok).toBe(false);
  });

  it('une chaîne de 500 zones (la limite) se lit en moins de 300 ms ; bouclée, une seule boucle signalée', () => {
    let debut = Date.now();
    expect(lirePlanPrepare(chaine(500, false)).ok).toBe(true);
    expect(Date.now() - debut).toBeLessThan(300);
    debut = Date.now();
    const erreurs = erreursDe(lirePlanPrepare(chaine(500, true)));
    expect(Date.now() - debut).toBeLessThan(300);
    expect(erreurs.filter((e) => e.includes('boucle'))).toHaveLength(1);
    expect(erreurs.length).toBeLessThanOrEqual(31);
  });
});

describe('T95 relecture : caractères invisibles et de direction', () => {
  const invisibles = [
    ...Array.from({ length: 5 }, (_x, i) => 0x200b + i),
    ...Array.from({ length: 5 }, (_x, i) => 0x202a + i),
    ...Array.from({ length: 4 }, (_x, i) => 0x2066 + i),
    0xfeff,
  ];
  const champs: readonly (readonly [string, (o: Objet, v: string) => void, RegExp])[] = [
    ['le nom du plan', (o, v) => { o.nom = `Plan${v}`; }, /^nom\b/],
    ['le nom d’un bâtiment', (o, v) => { el(o, 'batiments', 0).nom = `Serre${v}`; }, /^batiments\[0\]\.nom\b/],
    ['la ref d’un bâtiment', (o, v) => { el(o, 'batiments', 0).ref = `b${v}1`; }, /^batiments\[0\]\.ref\b/],
    ['le nom d’une zone', (o, v) => { el(o, 'zones', 1).nom = `A${v}1`; }, /^zones\[1\]\.nom\b/],
    ['la ref d’une zone', (o, v) => { el(o, 'zones', 1).ref = `z${v}2`; }, /^zones\[1\]\.ref\b/],
    ['le code d’une planche', (o, v) => { el(o, 'planches', 0).code = `A1${v}-1`; }, /^planches\[0\]\.code\b/],
  ];

  it.each(invisibles.map((c) => [`U+${c.toString(16).toUpperCase().padStart(4, '0')}`, String.fromCodePoint(c)] as const))('%s est refusé dans tout texte du fichier', (_nom, caractere) => {
    for (const [nom, poser, chemin] of champs) {
      const o = exemple();
      poser(o, caractere);
      const erreurs = erreursDe(lire(o));
      expect(erreurs.some((e) => chemin.test(e)), `${nom} : ${erreurs.join(' | ')}`).toBe(true);
    }
  });

  // Catégories Unicode Cf (format), Zl et Zp : invisibles ou qui changent la mise en page, refusés dans tout texte du fichier.
  const formats = [0x00ad, 0x061c, 0x180e, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xe0041, 0xe0001, 0xe007f, 0x2028, 0x2029, 0x0600, 0x110bd];

  it.each(formats.map((c) => [`U+${c.toString(16).toUpperCase().padStart(4, '0')}`, String.fromCodePoint(c)] as const))('%s (catégorie Cf, Zl ou Zp) est refusé dans tout texte du fichier', (_nom, caractere) => {
    for (const [nom, poser, chemin] of champs) {
      const o = exemple();
      poser(o, caractere);
      const erreurs = erreursDe(lire(o));
      expect(erreurs.some((e) => chemin.test(e)), `${nom} : ${erreurs.join(' | ')}`).toBe(true);
    }
  });

  it('« Serre » + trait d’union conditionnel (U+00AD) + « A », et « Serre » + U+2060 + « A » : refusés comme nom de zone, de bâtiment et de plan', () => {
    for (const c of ['\u00ad', '\u2060']) {
      const o = exemple();
      el(o, 'zones', 0).nom = `Serre${c}A`;
      el(o, 'batiments', 0).nom = `Serre${c}A`;
      o.nom = `Serre${c}A`;
      const erreurs = erreursDe(lire(o));
      for (const chemin of [/^zones\[0\]\.nom\b/, /^batiments\[0\]\.nom\b/, /^nom\b/]) expect(erreurs.some((e) => chemin.test(e)), `${String(chemin)} : ${erreurs.join(' | ')}`).toBe(true);
    }
  });

  // « Lettres blanches » (Hangul filler, demi-largeur) : catégorie Lo, pas Cf, mais invisibles : refusées aussi.
  const blanches = [0x3164, 0x115f, 0x1160, 0xffa0];

  it.each(blanches.map((c) => [`U+${c.toString(16).toUpperCase().padStart(4, '0')}`, String.fromCodePoint(c)] as const))('%s (lettre blanche) est refusé dans tout texte du fichier', (_nom, caractere) => {
    for (const [nom, poser, chemin] of champs) {
      const o = exemple();
      poser(o, caractere);
      const erreurs = erreursDe(lire(o));
      expect(erreurs.some((e) => chemin.test(e)), `${nom} : ${erreurs.join(' | ')}`).toBe(true);
    }
  });

  it('« Serre » + U+3164 + « A » est refusé comme nom de zone (il ne passe pas pour une zone distincte de « Serre A »)', () => {
    const o = exemple();
    el(o, 'zones', 1).nom = 'Serre\u3164A';
    expect(erreursDe(lire(o)).some((e) => /^zones\[1\]\.nom\b/.test(e))).toBe(true);
  });

  it('l’espace insécable (U+00A0) et l’espace fine ne sont pas des caractères invisibles : permis', () => {
    const o = exemple();
    el(o, 'batiments', 0).nom = 'Serre B';
    el(o, 'zones', 1).nom = 'A 1';
    expect(lire(o).ok).toBe(true);
  });
});

describe('T95 relecture : noms comparés comme l’appli les compare', () => {
  it('deux zones de même nom (casse, espaces autour, espaces internes, insécable) : refusé sur la seconde', () => {
    for (const second of ['serre a', '  Serre A ', 'Serre   A', 'Serre A', 'Serre   A', 'SERRÉ A', 'Ｓerre Ａ']) {
      const o = exemple();
      el(o, 'zones', 1).nom = second;
      const erreurs = erreursDe(lire(o));
      expect(erreurs.some((e) => /^zones\[1\]\.nom\b/.test(e)), `« ${second} » : ${erreurs.join(' | ')}`).toBe(true);
    }
  });

  it('une sous-zone de même nom que sa zone parente est refusée aussi', () => {
    const o = exemple();
    el(o, 'zones', 1).nom = 'Serre A';
    expect(erreursDe(lire(o)).some((e) => /^zones\[1\]\.nom\b/.test(e))).toBe(true);
  });

  it('deux bâtiments de même nom : refusé sur le second', () => {
    const o = exemple();
    liste(o, 'batiments').push({ ...el(o, 'batiments', 0), ref: 'b2', zone: null, nom: ' serre  a ' });
    const erreurs = erreursDe(lire(o));
    expect(erreurs.some((e) => /^batiments\[1\]\.nom\b/.test(e)), erreurs.join(' | ')).toBe(true);
  });

  it('un bâtiment et une zone peuvent porter le même nom (« Serre A » dans l’exemple du ticket)', () => {
    expect(lire(exemple()).ok).toBe(true);
  });

  it('zonesEnConflit : NFKC, espaces internes et insécables ramenés à un seul', () => {
    const plan = planDe(exemple());
    for (const existant of ['Serre   A', 'Serre A', ' serre   a', 'Ｓerre Ａ', 'Sérre A']) {
      expect(zonesEnConflit(plan, [existant]), `« ${existant} »`).toEqual(['Serre A']);
    }
    expect(zonesEnConflit(plan, ['SerreA', 'Serre B'])).toEqual([]);
  });
});

describe('T95 relecture : un plan vide est refusé à la lecture', () => {
  it('0 bâtiment, 0 zone, 0 planche : refusé, avec un message qui dit qu’il est vide', () => {
    const erreurs = erreursDe(lire({ format: 'planifications/plan', version: 1, nom: 'Vide', batiments: [], zones: [], planches: [] }));
    expect(erreurs).toHaveLength(1);
    expect(erreurs[0]).toMatch(/vide/);
  });

  it('un seul élément suffit : une planche seule n’est pas vide au sens du compte, mais sa zone manque (refusée pour ça)', () => {
    const o = exemple();
    o.batiments = [];
    o.zones = [];
    expect(erreursDe(lire(o)).some((e) => e.includes('vide'))).toBe(false);
  });
});

describe('T95 relecture : grands contours, min et max par boucle', () => {
  function grosPlan(n: number): PlanPrepare {
    const base = planDe(exemple());
    const contour = Array.from({ length: n }, (_x, i): readonly [number, number] => [i % 1000, Math.floor(i / 1000)]);
    return { ...base, zones: [{ ref: 'g', nom: 'Gros', typeAbri: null, parent: null, contour }], batiments: [], planches: [] };
  }

  it('centreDuPlan avec 150 000 points : pas de plantage, le centre du rectangle englobant (499,5 ; 74,5)', () => {
    const c = centreDuPlan(grosPlan(150_000));
    expect(c.x).toBeCloseTo(499.5, 6);
    expect(c.y).toBeCloseTo(74.5, 6);
  });

  it('poserPlan avec 150 000 points : pas de plantage, un sommet posé par point', () => {
    const pose = poserPlan(grosPlan(150_000), { centre: { x: 0, y: 0 }, orientationDeg: 0 });
    expect(pose.zones[0]?.contour).toHaveLength(150_000);
  });
});
