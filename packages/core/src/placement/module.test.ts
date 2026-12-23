/**
 * Tests d'acceptation T112 — regrouper des serres en un module (docs/backlog/T112-serre-module.md, règles 1 à 3).
 * Pur : des lignes de la ferme (repère de la ferme : x vers l'est, y vers le nord, cap depuis le nord), jamais de mutation.
 *
 * ── Contrat (à fournir dans packages/core/src/placement/module.ts, exporté par '@planif/core/placement') ──
 *
 *   regrouperEnModule(ferme: FermePourModule, batimentIds: readonly string[], module: { nom: string; batimentId: string; zoneId: string }): ResultatModule
 *   appliquerModule(ferme: FermePourModule, r: ModuleCree): FermePourModule     (la ferme d'après : un seul enregistrement)
 *   defaireModule(ferme: FermePourModule, r: ModuleCree): FermePourModule       (annuler : la ferme d'avant, identique)
 *   rectanglesDeZones(module: ModuleCree): { id: string; centre: { x: number; y: number }; longueurM: number; largeurM: number }[]
 *
 *   FermePourModule = { batiments: BatimentPourModule[]; zones: { id; nom; parentId: string | null }[] }
 *   BatimentPourModule = { id; nom; centre: {x, y}; orientationDeg; longueurM; largeurM; hauteurM;
 *                          nbChapelles: number | null; nbTroncons: number | null; largeurAlleeM: number | null; zoneId: string | null }
 *   ResultatModule = ({ ok: true } & ModuleCree) | { ok: false; refus: string }     (refus : phrase claire en français, rien n'est écrit)
 *   ModuleCree = {
 *     batiment: BatimentPourModule      le module : id/zoneId = ceux de `module`, nom, centre, orientationDeg (celle des serres),
 *                                       longueurM / largeurM englobantes, hauteurM = la plus haute, grille déduite des écarts réels ;
 *     zones: { id; parentId; chapelleDebut; chapelleFin; troncon }[]   les zones gardées (même id, donc mêmes planches et même historique) ;
 *                                       parentId = module.zoneId ; chapelles et tronçons comptés de 1 (chapelle 1 côté x' négatif,
 *                                       tronçon 1 côté y' négatif, comme casesDeSerre) ;
 *     batimentsRetires: string[]        les ids des serres regroupées ;
 *     zonesRetirees: string[]           les zones abritantes vidées de leurs sous-zones (les cases passent sous la zone du module) ;
 *     resume: string                    pour l'aperçu : « 3 serres regroupées : 6 chapelles × 3 tronçons, 18 zones » ;
 *   }
 *   Règle : une serre dont la zone abritée a des sous-zones donne une case par sous-zone (ordre naturel des noms, comme casesDeSerre) ;
 *   une serre dont la zone abritée n'en a pas donne une zone sur toutes ses chapelles (la zone abritée devient une zone du module).
 *   Serres alignées = même orientation, même largeur de chapelle (largeur ÷ nb_chapelles, au mm), centres sur le même axe (1 cm) ; soit bout à bout
 *   le long de la longueur (tronçons, écarts égaux entre eux à 1 cm près = largeur d'allée, sans chevauchement), soit côte à côte dans la largeur
 *   (chapelles, accolées à 1 cm près). Pas de mélange des deux. Chaque serre a une grille (nb_chapelles renseigné).
 *
 * Ambiguïtés tranchées : le ticket donne 41,5 × 57,6 m par serre à légumes et une allée de 4,70 m (module de 133,9 m) ; la fiche T89 / T108 parle de
 * 40 m et 4,40 m (128,8 m). On suit le ticket. Le module garde les ids des zones à planches ; les zones abritantes « Serre F/M/E » sont retirées.
 */
import { describe, expect, it } from 'vitest';
import * as placement from '@planif/core/placement';

interface Pt { x: number; y: number }
interface Bat {
  id: string; nom: string; centre: Pt; orientationDeg: number; longueurM: number; largeurM: number; hauteurM: number;
  nbChapelles: number | null; nbTroncons: number | null; largeurAlleeM: number | null; zoneId: string | null;
}
interface Zone { id: string; nom: string; parentId: string | null }
interface Ferme { batiments: Bat[]; zones: Zone[] }
interface ZoneModule { id: string; parentId: string; chapelleDebut: number; chapelleFin: number; troncon: number }
interface Cree { batiment: Bat; zones: ZoneModule[]; batimentsRetires: string[]; zonesRetirees: string[]; resume: string }
type Resultat = ({ ok: true } & Cree) | { ok: false; refus: string };
interface Rect { id: string; centre: Pt; longueurM: number; largeurM: number }
interface Api {
  regrouperEnModule(f: Ferme, ids: readonly string[], m: { nom: string; batimentId: string; zoneId: string }): Resultat;
  appliquerModule(f: Ferme, r: Cree): Ferme;
  defaireModule(f: Ferme, r: Cree): Ferme;
  rectanglesDeZones(m: Cree): Rect[];
}
// Chargé sans typage fort : le module n'existe pas encore, l'échec doit venir des assertions, pas du compilateur.
const api = placement as unknown as Partial<Api>;
const exige = <K extends keyof Api>(nom: K): Api[K] => {
  const v = api[nom];
  if (v === undefined) throw new Error(`@planif/core/placement doit exporter « ${nom} » (T112)`);
  return v;
};

const MODULE = { nom: 'Serre à légumes', batimentId: 'b-module', zoneId: 'z-module' };

function geler<T>(v: T): T {
  if (typeof v === 'object' && v !== null) {
    Object.freeze(v);
    for (const x of Object.values(v)) geler(x);
  }
  return v;
}
const trier = <T extends { id: string }>(l: readonly T[]): T[] => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
const normal = (f: Ferme): Ferme => ({ batiments: trier(f.batiments), zones: trier(f.zones) });

const bat = (id: string, nom: string, centre: Pt, longueurM: number, largeurM: number, nbChapelles: number, zoneId: string, orientationDeg = 0): Bat => ({
  id, nom, centre, orientationDeg, longueurM, largeurM, hauteurM: 6, nbChapelles, nbTroncons: 1, largeurAlleeM: null, zoneId,
});

/** Serre à légumes de Théophane : trois serres F, M, E de 41,5 × 57,6 m (6 chapelles de 9,6 m), bout à bout, 4,70 m d'écart ; F au sud. */
function legumes(ecartM = 4.7): { ferme: Ferme; planches: { id: string; zoneId: string }[] } {
  const batiments: Bat[] = [];
  const zones: Zone[] = [];
  const planches: { id: string; zoneId: string }[] = [];
  ['F', 'M', 'E'].forEach((lettre, t) => {
    batiments.push(bat(`b-${lettre}`, `Serre ${lettre}`, { x: 100, y: t * (41.5 + ecartM) }, 41.5, 57.6, 6, `z-${lettre}`));
    zones.push({ id: `z-${lettre}`, nom: `Serre ${lettre}`, parentId: null });
    for (let c = 1; c <= 6; c++) {
      zones.push({ id: `z-${lettre}${String(c)}`, nom: `${lettre}${String(c)}`, parentId: `z-${lettre}` });
      for (let p = 1; p <= 6; p++) planches.push({ id: `p-${lettre}${String(c)}-${String(p)}`, zoneId: `z-${lettre}${String(c)}` });
    }
  });
  return { ferme: { batiments, zones }, planches };
}

/** Grande serre : pivoines (2 chapelles), attente (1), asperges 1 à 3 (4 + 3 + 3), côte à côte (chapelles de 9,6 m, 40 m de long), accolées. */
function grande(): Ferme {
  const l = 40;
  const defs: [string, number, number][] = [['Pivoines', 2, 0], ['Attente', 1, 19.2], ['Asperges 1', 4, 28.8], ['Asperges 2', 3, 67.2], ['Asperges 3', 3, 96]];
  const batiments = defs.map(([nom, n, ouest], i) => bat(`b${String(i)}`, nom, { x: ouest + (n * 9.6) / 2, y: 20 }, l, n * 9.6, n, `z${String(i)}`));
  const zones = defs.map(([nom], i): Zone => ({ id: `z${String(i)}`, nom, parentId: null }));
  return { batiments, zones };
}

const ok = (r: Resultat): Cree => {
  if (!r.ok) throw new Error(`refus inattendu : ${r.refus}`);
  return r;
};
const refus = (r: Resultat): string => {
  if (r.ok) throw new Error('un refus était attendu');
  return r.refus;
};

describe('T112 : les 3 serres à légumes F, M, E deviennent un module de 6 chapelles × 3 tronçons', () => {
  const { ferme, planches } = legumes();
  const ids = ['b-E', 'b-F', 'b-M']; // dans le désordre : seule la position compte
  const r = (): Cree => ok(exige('regrouperEnModule')(geler(legumes().ferme), ids, MODULE));

  it('un bâtiment englobant : 133,9 × 57,6 m, 6 chapelles, 3 tronçons, allée de 4,70 m déduite des écarts, centre et cap des serres', () => {
    const b = r().batiment;
    expect(b).toMatchObject({ id: 'b-module', nom: 'Serre à légumes', zoneId: 'z-module', orientationDeg: 0, nbChapelles: 6, nbTroncons: 3, hauteurM: 6 });
    expect(b.longueurM).toBeCloseTo(133.9, 6);
    expect(b.largeurM).toBeCloseTo(57.6, 6);
    expect(b.largeurAlleeM).toBeCloseTo(4.7, 6);
    expect(b.centre.x).toBeCloseTo(100, 6);
    expect(b.centre.y).toBeCloseTo(46.2, 6);
  });

  it('18 zones gardées avec le même id (donc leurs planches), chacune dans sa case ; F au sud est le tronçon 1', () => {
    const { zones } = r();
    expect(zones).toHaveLength(18);
    const parId = new Map(zones.map((z) => [z.id, z]));
    for (const f of ferme.zones.filter((z) => z.parentId !== null)) expect(parId.has(f.id), f.id).toBe(true);
    expect(parId.get('z-F1')).toEqual({ id: 'z-F1', parentId: 'z-module', chapelleDebut: 1, chapelleFin: 1, troncon: 1 });
    expect(parId.get('z-M4')).toEqual({ id: 'z-M4', parentId: 'z-module', chapelleDebut: 4, chapelleFin: 4, troncon: 2 });
    expect(parId.get('z-E6')).toEqual({ id: 'z-E6', parentId: 'z-module', chapelleDebut: 6, chapelleFin: 6, troncon: 3 });
  });

  it('aucune planche orpheline : chacune des 108 planches est dans une zone gardée, et aucune zone à planches n\'est retirée', () => {
    const c = r();
    const gardees = new Set(c.zones.map((z) => z.id));
    expect(planches).toHaveLength(108);
    for (const p of planches) expect(gardees.has(p.zoneId), p.id).toBe(true);
    expect(c.zonesRetirees.sort()).toEqual(['z-E', 'z-F', 'z-M']);
    expect(c.batimentsRetires.sort()).toEqual(['b-E', 'b-F', 'b-M']);
  });

  it('l\'aperçu dit ce qui sera fait', () => {
    expect(r().resume).toMatch(/3 serres/);
    expect(r().resume).toMatch(/6 chapelles/);
    expect(r().resume).toMatch(/3 tronçons/);
    expect(r().resume).toMatch(/18 zones/);
  });

  it('les cases du module recoupent les serres d\'origine : F1 = chapelle 1 du tronçon 1, 9,6 × 41,5 m, au sud-ouest', () => {
    const rects = exige('rectanglesDeZones')(r());
    expect(rects).toHaveLength(18);
    const f1 = rects.find((x) => x.id === 'z-F1');
    expect(f1?.largeurM).toBeCloseTo(9.6, 6);
    expect(f1?.longueurM).toBeCloseTo(41.5, 6);
    expect(f1?.centre.x).toBeCloseTo(-28.8 + 4.8, 6); // chapelle 1, repère du module
    expect(f1?.centre.y).toBeCloseTo(-46.2, 6); // tronçon 1, repère du module
  });

  it('un écart de 4,70 m ou de 6 m partout : l\'allée suit les écarts réels', () => {
    const six = ok(exige('regrouperEnModule')(legumes(6).ferme, ids, MODULE)).batiment;
    expect(six.largeurAlleeM).toBeCloseTo(6, 6);
    expect(six.longueurM).toBeCloseTo(3 * 41.5 + 12, 6);
  });
});

describe('T112 : pivoines + attente + asperges deviennent un module de 13 chapelles', () => {
  const faire = (): Cree => ok(exige('regrouperEnModule')(geler(grande()), ['b4', 'b2', 'b0', 'b3', 'b1'], MODULE));

  it('13 chapelles, un seul tronçon, 124,8 × 40 m, centre au milieu', () => {
    const b = faire().batiment;
    expect(b).toMatchObject({ nbChapelles: 13, nbTroncons: 1, orientationDeg: 0 });
    expect(b.largeurAlleeM ?? 0).toBe(0);
    expect(b.largeurM).toBeCloseTo(124.8, 6);
    expect(b.longueurM).toBeCloseTo(40, 6);
    expect(b.centre.x).toBeCloseTo(62.4, 6);
    expect(b.centre.y).toBeCloseTo(20, 6);
  });

  it('les zones couvrent plusieurs chapelles : Pivoines 1-2, Attente 3, Asperges 1 = 4-7, Asperges 2 = 8-10, Asperges 3 = 11-13', () => {
    const c = faire();
    const attendu: [string, number, number][] = [['z0', 1, 2], ['z1', 3, 3], ['z2', 4, 7], ['z3', 8, 10], ['z4', 11, 13]];
    expect(c.zones).toHaveLength(5);
    for (const [id, debut, fin] of attendu) {
      expect(c.zones.find((z) => z.id === id), id).toEqual({ id, parentId: 'z-module', chapelleDebut: debut, chapelleFin: fin, troncon: 1 });
    }
    expect(c.zonesRetirees).toEqual([]);
    expect(c.batimentsRetires.sort()).toEqual(['b0', 'b1', 'b2', 'b3', 'b4']);
  });

  it('rectangle d\'Asperges 1 (chapelles 4 à 7) : 38,4 × 40 m, centré à −14,4 m du centre du module', () => {
    const a1 = exige('rectanglesDeZones')(faire()).find((x) => x.id === 'z2');
    expect(a1?.largeurM).toBeCloseTo(38.4, 6);
    expect(a1?.longueurM).toBeCloseTo(40, 6);
    expect(a1?.centre.x).toBeCloseTo(-14.4, 6);
    expect(a1?.centre.y).toBeCloseTo(0, 6);
  });

  it('le résumé : 5 serres, 13 chapelles, 1 tronçon, 5 zones', () => {
    expect(faire().resume).toMatch(/5 serres/);
    expect(faire().resume).toMatch(/13 chapelles/);
    expect(faire().resume).toMatch(/5 zones/);
  });
});

describe('T112 : refus clair si les serres ne s\'alignent pas (rien n\'est écrit)', () => {
  const regrouper = (f: Ferme, ids: string[]): Resultat => exige('regrouperEnModule')(geler(f), ids, MODULE);
  /** Le rectangle de chaque zone, sur le terrain (cap 0°), est celui de sa serre (`chapelles` = 1) ou de sa chapelle : ses planches ne bougent pas. */
  const placesGardees = (f: Ferme, c: Cree, chapelles: number): void => {
    const rects = exige('rectanglesDeZones')(c);
    expect(rects).toHaveLength(c.zones.length);
    for (const r of rects) {
      const zone = f.zones.find((z) => z.id === r.id);
      const serre = f.batiments.find((b) => b.zoneId === (chapelles === 1 ? r.id : zone?.parentId));
      if (zone === undefined || serre === undefined) throw new Error(r.id);
      const rang = chapelles === 1 ? 1 : Number(zone.nom.slice(1));
      expect(c.batiment.centre.x + r.centre.x, r.id).toBeCloseTo(serre.centre.x - serre.largeurM / 2 + 9.6 * (rang - 0.5), 3);
      expect(c.batiment.centre.y + r.centre.y, r.id).toBeCloseTo(serre.centre.y, 3);
      expect(r.longueurM, r.id).toBeCloseTo(serre.longueurM, 3);
      expect(r.largeurM, r.id).toBeCloseTo(9.6, 3);
    }
  };

  it('orientation différente : refusé, la phrase parle d\'orientation et nomme la serre', () => {
    const { ferme } = legumes();
    const f: Ferme = { ...ferme, batiments: ferme.batiments.map((b) => (b.id === 'b-M' ? { ...b, orientationDeg: 90 } : b)) };
    const dit = refus(regrouper(f, ['b-F', 'b-M', 'b-E']));
    expect(dit).toMatch(/orientation/i);
    expect(dit).toContain('Serre M');
  });

  it('largeur de chapelle différente (9,6 m contre 8 m) : refusé, la phrase parle de chapelle', () => {
    const { ferme } = legumes();
    const f: Ferme = { ...ferme, batiments: ferme.batiments.map((b) => (b.id === 'b-E' ? { ...b, largeurM: 48 } : b)) };
    expect(refus(regrouper(f, ['b-F', 'b-M', 'b-E']))).toMatch(/chapelle/i);
  });

  it('décalée de 3 m sur le côté : pas sur le même axe, refusé', () => {
    const { ferme } = legumes();
    const f: Ferme = { ...ferme, batiments: ferme.batiments.map((b) => (b.id === 'b-E' ? { ...b, centre: { x: 103, y: b.centre.y } } : b)) };
    expect(refus(regrouper(f, ['b-F', 'b-M', 'b-E']))).toMatch(/align/i);
  });

  // T127 (règle 1 : une largeur d'allée par intervalle) remplace le refus de T112.
  it('écarts inégaux entre les tronçons (4,70 m puis 8 m) : accepté, chaque allée garde sa largeur et chaque planche sa place', () => {
    const { ferme } = legumes();
    const f: Ferme = { ...ferme, batiments: ferme.batiments.map((b) => (b.id === 'b-E' ? { ...b, centre: { x: 100, y: b.centre.y + 3.3 } } : b)) };
    const c = ok(regrouper(f, ['b-F', 'b-M', 'b-E']));
    expect(c.batiment).toMatchObject({ longueurM: 137.2, largeurM: 57.6, nbChapelles: 6, nbTroncons: 3, largeurAlleeM: 6.35 });
    expect((c.batiment as Bat & { grilleDetail?: unknown }).grilleDetail).toEqual({ troncons_m: [41.5, 41.5, 41.5], allees_m: [4.7, 8], exceptions: [] });
    expect(c.zones).toHaveLength(18);
    placesGardees(f, c, 6);
  });

  it('serres qui se chevauchent : refusé', () => {
    const { ferme } = legumes();
    const f: Ferme = { ...ferme, batiments: ferme.batiments.map((b) => (b.id === 'b-M' ? { ...b, centre: { x: 100, y: 30 } } : b)) };
    expect(refus(regrouper(f, ['b-F', 'b-M']))).toMatch(/chevauch/i);
  });

  it('côte à côte mais avec un vide de 2 m entre deux chapelles : refusé (les chapelles doivent être accolées)', () => {
    const f = grande();
    const decalee: Ferme = { ...f, batiments: f.batiments.map((b) => (b.id === 'b4' ? { ...b, centre: { x: b.centre.x + 2, y: b.centre.y } } : b)) };
    expect(refus(regrouper(decalee, ['b0', 'b1', 'b2', 'b3', 'b4']))).toMatch(/accol|écart|vide/i);
  });

  it('un bâtiment sans grille : refusé, il est nommé', () => {
    const f = grande();
    const sans: Ferme = { ...f, batiments: f.batiments.map((b) => (b.id === 'b1' ? { ...b, nbChapelles: null, nbTroncons: null } : b)) };
    expect(refus(regrouper(sans, ['b0', 'b1']))).toContain('Attente');
  });

  it('une seule serre, ou un identifiant inconnu : refusé', () => {
    const f = grande();
    expect(refus(regrouper(f, ['b0']))).toMatch(/deux|plusieurs|au moins/i);
    expect(refus(regrouper(f, ['b0', 'absent']))).toMatch(/introuvable|inconnu|absent/i);
  });

  /** Quatre serres d'une chapelle en carré, 4,70 m d'allée ; `d` : la quatrième, au nord-est. */
  const carre = (d: Pt): Ferme => ({
    batiments: [
      bat('a', 'A', { x: 4.8, y: 20 }, 40, 9.6, 1, 'za'),
      bat('b', 'B', { x: 14.4, y: 20 }, 40, 9.6, 1, 'zb'),
      bat('c', 'C', { x: 4.8, y: 64.7 }, 40, 9.6, 1, 'zc'),
      bat('d', 'D', d, 40, 9.6, 1, 'zd'),
    ],
    zones: ['a', 'b', 'c', 'd'].map((x) => ({ id: `z${x}`, nom: x.toUpperCase(), parentId: null })),
  });

  // T127 (« côte à côte ET bout à bout ») remplace le refus de T112.
  it('en carré (2 serres bout à bout et 2 côte à côte) : accepté, grille simple 2 × 2, allée de 4,70 m, chaque zone à sa place', () => {
    const f = carre({ x: 14.4, y: 64.7 });
    const c = ok(regrouper(f, ['a', 'b', 'c', 'd']));
    expect(c.batiment).toMatchObject({ longueurM: 84.7, largeurM: 19.2, nbChapelles: 2, nbTroncons: 2, largeurAlleeM: 4.7 });
    expect(c.batiment.centre.x).toBeCloseTo(9.6, 6);
    expect(c.batiment.centre.y).toBeCloseTo(42.35, 6);
    expect((c.batiment as Bat & { grilleDetail?: unknown }).grilleDetail ?? null).toBeNull();
    expect(c.zones.map((z) => [z.id, z.chapelleDebut, z.chapelleFin, z.troncon])).toEqual([['za', 1, 1, 1], ['zb', 2, 2, 1], ['zc', 1, 1, 2], ['zd', 2, 2, 2]]);
    placesGardees(f, c, 1);
  });

  it.each<[string, Pt]>([
    ['une serre décalée d’un mètre de travers', { x: 15.4, y: 64.7 }],
    ['une allée de 4,70 m d’un côté et de 5,70 m de l’autre', { x: 14.4, y: 65.7 }],
  ])('carré irrégulier, %s : toujours refusé, la serre est nommée', (_nom, d) => {
    const dit = refus(regrouper(carre(d), ['a', 'b', 'c', 'd']));
    expect(dit).toMatch(/align/i);
    expect(dit).toContain('« D »');
  });
});

describe('T112 : un seul enregistrement, annulable, rien n\'est modifié sur place', () => {
  it('la ferme d\'entrée n\'est pas modifiée (objet gelé)', () => {
    const f = geler(legumes().ferme);
    expect(() => exige('regrouperEnModule')(f, ['b-F', 'b-M', 'b-E'], MODULE)).not.toThrow();
  });

  it('appliquer : les 3 serres et leurs 3 zones abritantes disparaissent, le module et ses 18 zones (sous la zone du module) arrivent', () => {
    const { ferme } = legumes();
    const c = ok(exige('regrouperEnModule')(ferme, ['b-F', 'b-M', 'b-E'], MODULE));
    const apres = exige('appliquerModule')(geler(ferme), c);
    expect(apres.batiments.map((b) => b.id)).toEqual(['b-module']);
    expect(apres.zones.filter((z) => z.parentId === 'z-module')).toHaveLength(18);
    expect(apres.zones.some((z) => z.id === 'z-F')).toBe(false);
    expect(apres.zones.find((z) => z.id === 'z-module')).toMatchObject({ nom: 'Serre à légumes', parentId: null });
    expect(apres.zones.find((z) => z.id === 'z-F1')).toMatchObject({ nom: 'F1', parentId: 'z-module' });
  });

  it('annuler remet les bâtiments et les zones d\'avant, identiques', () => {
    const { ferme } = legumes();
    const c = ok(exige('regrouperEnModule')(ferme, ['b-F', 'b-M', 'b-E'], MODULE));
    const apres = exige('appliquerModule')(ferme, c);
    const retour = exige('defaireModule')(geler(apres), c);
    expect(normal(retour)).toEqual(normal(ferme));
  });

  it('annuler le module des pivoines et asperges remet aussi les 5 bâtiments d\'avant (zones inchangées)', () => {
    const f = grande();
    const c = ok(exige('regrouperEnModule')(f, ['b0', 'b1', 'b2', 'b3', 'b4'], MODULE));
    const apres = exige('appliquerModule')(f, c);
    expect(apres.batiments).toHaveLength(1);
    expect(apres.zones.filter((z) => z.parentId === 'z-module').map((z) => z.id).sort()).toEqual(['z0', 'z1', 'z2', 'z3', 'z4']);
    expect(normal(exige('defaireModule')(apres, c))).toEqual(normal(f));
  });

  it('un refus ne laisse rien : la ferme est inchangée et aucune zone n\'est annoncée', () => {
    const { ferme } = legumes();
    const r = exige('regrouperEnModule')(ferme, ['b-F'], MODULE);
    expect(r.ok).toBe(false);
    expect('zones' in r).toBe(false);
  });
});
