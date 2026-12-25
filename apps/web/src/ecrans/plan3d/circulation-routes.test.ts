/**
 * Tests d'acceptation T133 (critères 4 à 10 et exemple chiffré) : ce qui roule va là où ça roule en vrai. Temps simulé. Ferme fictive.
 *
 * ── Contrat (circulation.ts, API de T118 inchangée) ──
 *   `entree.chemins` : `CheminScene` avec `nature?` ('route' | 'chemin' | 'piste' ; absente : 'chemin').
 *   Raccordement : un bout de ligne à moins de 3 m de l'axe d'une autre (chemin ou route) la rejoint ; une ligne raccordée à rien ne
 *   porte personne (la route, elle, porte ses voitures de passage).
 *   Voitures : de passage (`versMagasin` faux), sur la route seulement, d'un bout à l'autre, à leur droite ; elles apparaissent et
 *   disparaissent aux bouts (saut d'un bout à l'autre, ou `EtatVehicule.visible === false` facultatif). Vers le magasin : route puis
 *   chemins raccordés, arrêt, retour. Sans route : aucune voiture de passage.
 *   Tracteurs : plus court trajet entre deux bâtiments ou serres desservis par les chemins ; moins de deux : aucun tracteur. Une serre
 *   dont un chemin suit l'allée se dessert sous le toit (au moins 20 m dedans dans l'exemple).
 *   La fausse route droite de secours n'existe plus : `Circulation.route` est nulle.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModuleCalculsPlan } from '../plan/test/contrat.ts';
import { PETITE_FERME, SAISON_2026, Z } from '../plan/test/petite-ferme.ts';
import type { Plan } from '../plan/calculs.ts';
import { cleCirculation, el, etatDuVehicule, genererCirculation, type Circulation, type EntreeCirculation, type Vehicule } from './circulation.ts';
import { versScene, type BatimentScene, type CheminScene, type PointScene } from './scene.ts';

type Nature = 'route' | 'chemin' | 'piste';
type Batiment = EntreeCirculation['batiments'][number];
interface Ligne {
  readonly points: readonly PointScene[];
  readonly largeur: number;
}

/** Repère de la ferme (y vers le nord) vers celui de la scène. */
const F = (x: number, y: number): PointScene => ({ x, z: -y });
const P = (x: number, z: number): PointScene => ({ x, z });

function chemin(id: string, pts: readonly PointScene[], largeur: number, nature?: Nature): CheminScene {
  return {
    id,
    nom: null,
    largeur,
    epaisseur: 0.02,
    segments: pts.slice(1).map((b, i) => {
      const a = el(pts, i);
      return { cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, longueur: Math.hypot(b.x - a.x, b.z - a.z), angle: Math.atan2(b.x - a.x, b.z - a.z) };
    }),
    ...(nature === undefined ? {} : { nature }),
  };
}
const bat = (id: string, type: Batiment['type'], x: number, z: number, largeur = 10, profondeur = 10): Batiment => ({ id, nom: id, type, x, z, largeur, profondeur, angle: 0 });
const ferme = (chemins: readonly CheminScene[], batiments: readonly Batiment[] = [], volumes: EntreeCirculation['volumes'] = []): EntreeCirculation => ({ socles: [], volumes, batiments, chemins });
const ligne = (points: readonly PointScene[], largeur: number): Ligne => ({ points, largeur });
const trace = (l: Ligne, id: string, nature?: Nature): CheminScene => chemin(id, l.points, l.largeur, nature);

function distance(p: PointScene, pts: readonly PointScene[]): number {
  let m = Infinity;
  for (let i = 1; i < pts.length; i += 1) {
    const a = el(pts, i - 1);
    const b = el(pts, i);
    const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2));
    m = Math.min(m, Math.hypot(p.x - a.x - (b.x - a.x) * t, p.z - a.z - (b.z - a.z) * t));
  }
  return m;
}
const sur = (p: PointScene, lignes: readonly Ligne[], tolerance = 0.3): boolean => lignes.some((l) => distance(p, l.points) <= l.largeur / 2 + tolerance);
const dansRect = (p: PointScene, b: { x: number; z: number; largeur: number; profondeur: number }): boolean => Math.abs(p.x - b.x) < b.largeur / 2 && Math.abs(p.z - b.z) < b.profondeur / 2;

interface Instant extends PointScene {
  readonly t: number;
  readonly visible: boolean;
}
function suivre(c: Circulation, v: Vehicule, duree = 600, pas = 1): Instant[] {
  const r: Instant[] = [];
  for (let t = 0; t <= duree; t += pas) {
    const e = etatDuVehicule(c, v, t);
    r.push({ t, x: e.x, z: e.z, visible: (e as { visible?: boolean }).visible !== false });
  }
  return r;
}
const vus = (c: Circulation, v: Vehicule, duree = 600, pas = 1): Instant[] => suivre(c, v, duree, pas).filter((p) => p.visible);
const tracteurs = (c: Circulation): Vehicule[] => c.vehicules.filter((v) => v.sorte === 'tracteur');
const voitures = (c: Circulation): Vehicule[] => c.vehicules.filter((v) => v.sorte === 'voiture');
const dePassage = (c: Circulation): Vehicule[] => voitures(c).filter((v) => !v.versMagasin);
const auMagasin = (c: Circulation): Vehicule[] => voitures(c).filter((v) => v.versMagasin);
const GRAINES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];

// ── L'exemple chiffré du ticket ─────────────────────────────────────────────────────────────

const ROUTE = ligne([F(-100, 200), F(-150, -200)], 6);
const CHEMIN_A = ligne([F(-127, 0), F(150, -130)], 5);
const ALLEE = ligne([F(150, -130), F(300, -130)], 4.7);
const PISTE = ligne([F(155, 20), F(155, -280)], 4);
const MAGASIN = bat('magasin', 'magasin', 5.1, 78.6, 10, 8);
/** La serre du ticket : 13 chapelles de 9,60 m, 300,80 m de long, une allée de 4,80 m au milieu (z = 130 en scène), de x = 160 à 284,8. */
const SERRE_X = 222.4;
const PLANCHES: EntreeCirculation['volumes'] = Array.from({ length: 13 }, (_, n) => n).flatMap((n) =>
  [-76.4, 76.4].map((dz) => ({ x: SERRE_X - 62.4 + 9.6 * (n + 0.5), z: 130 + dz, longueur: 140, largeur: 1.2, angle: Math.PI / 2, placee: true })),
);
let serre: BatimentScene;
beforeAll(async () => {
  const calculs = (await import(/* @vite-ignore */ '../plan/calculs.ts')) as ModuleCalculsPlan;
  const C = '2026-01-15T08:00:00.000Z';
  const batiment = {
    id: '0192f0c1-0133-7000-8000-00000000b133', ferme_id: '0192f0c1-0000-7000-8000-00000000f001', nom: 'Grande serre', type: 'serre_chapelle',
    longueur_m: 300.8, largeur_m: 124.8, hauteur_m: 6, centre_x_m: SERRE_X, centre_y_m: -130, orientation_deg: 0, zone_id: Z.serre,
    nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8, grille_detail: null, cree_le: C, modifie_le: C, supprime_le: null,
  };
  const b = versScene(calculs.construirePlan({ ...PETITE_FERME, ...{ batiment: [batiment] } }, { saison: SAISON_2026, aujourdhui: '2026-06-10' }) as unknown as Plan, 0).batiments[0];
  if (b === undefined) throw new Error('serre absente de la scène');
  serre = b;
});

const exemple = (): EntreeCirculation => ferme([trace(ROUTE, 'route', 'route'), trace(CHEMIN_A, 'a', 'chemin'), trace(ALLEE, 'allee', 'chemin'), trace(PISTE, 'piste', 'piste')], [serre, MAGASIN], PLANCHES);
const RESEAU = [ROUTE, CHEMIN_A, ALLEE];
const dansAllee = (p: PointScene): boolean => p.x >= 160 && p.x <= 284.8 && Math.abs(p.z - 130) <= 2.4;

describe('T133 : l’exemple chiffré, 10 minutes échantillonnées chaque seconde', () => {
  it('témoins : la serre de la scène est la bonne, la piste longe la serre, le chemin est à 2 m de la route', () => {
    expect([serre.x, serre.z, serre.largeur, serre.profondeur]).toEqual([SERRE_X, 130, 124.8, 300.8]);
    expect(serre.allees).toEqual([0]);
    expect(distance(el(CHEMIN_A.points, 0), ROUTE.points)).toBeCloseTo(1.98, 1);
  });

  it.each(['ferme-1', 'exemple', 'zz'])('graine %s : ni piste, ni planche, ni bâtiment, ni hors d’une route ou d’un chemin', (graine) => {
    const c = genererCirculation(exemple(), graine);
    expect(tracteurs(c).length).toBeGreaterThanOrEqual(1);
    expect(auMagasin(c).length).toBeGreaterThanOrEqual(1);
    expect(dePassage(c).length).toBeGreaterThanOrEqual(1);
    for (const v of c.vehicules) {
      for (const p of vus(c, v)) {
        const ici = `${v.id} à ${String(p.t)} s en (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
        const versLeMagasin = v.versMagasin && Math.hypot(p.x - MAGASIN.x, p.z - MAGASIN.z) <= 18;
        expect(sur(p, RESEAU) || versLeMagasin, `hors des chemins : ${ici}`).toBe(true);
        expect(sur(p, [PISTE], 0) && !sur(p, RESEAU), `sur la piste : ${ici}`).toBe(false);
        expect(PLANCHES.some((q) => dansRect(p, { x: q.x, z: q.z, largeur: q.largeur, profondeur: q.longueur })), `sur une planche : ${ici}`).toBe(false);
        expect(dansRect(p, MAGASIN), `dans le magasin : ${ici}`).toBe(false);
        expect(dansRect(p, serre) && !dansAllee(p), `dans la serre, hors de l’allée : ${ici}`).toBe(false);
      }
    }
  });

  it('un tracteur passe dans l’allée de la serre, sous le toit', () => {
    const c = genererCirculation(exemple(), 'ferme-1');
    expect(tracteurs(c).some((v) => vus(c, v).some((p) => dansAllee(p) && p.x > 180))).toBe(true);
  });

  it('une voiture ne sort de la route que vers le magasin', () => {
    const c = genererCirculation(exemple(), 'ferme-1');
    for (const v of dePassage(c)) for (const p of vus(c, v)) expect(distance(p, ROUTE.points), `${v.id} à ${String(p.t)} s`).toBeLessThanOrEqual(3);
    for (const v of voitures(c)) for (const p of vus(c, v)) expect(p.x, `${v.id} : aucune voiture vers la serre`).toBeLessThan(160);
  });
});

describe('T133 : les voitures traversent la route (critère 4)', () => {
  const [A, B] = [el(ROUTE.points, 0), el(ROUTE.points, 1)];
  const L = Math.hypot(B.x - A.x, B.z - A.z);
  const u = P((B.x - A.x) / L, (B.z - A.z) / L);
  const abscisse = (p: PointScene): number => (p.x - A.x) * u.x + (p.z - A.z) * u.z;
  const pres = (p: PointScene): boolean => abscisse(p) < 14 || abscisse(p) > L - 14;

  it.each(['ferme-1', 'zz'])('graine %s : à droite, sans demi-tour au milieu, apparues et disparues aux bouts, dans les deux sens', (graine) => {
    const c = genererCirculation(exemple(), graine);
    const sens = new Set<number>();
    let bouts = [Infinity, -Infinity];
    expect(dePassage(c).length).toBeGreaterThanOrEqual(1);
    for (const v of dePassage(c)) {
      const points = suivre(c, v, 600, 0.5);
      let courant = 0;
      let droites = 0;
      for (let i = 1; i < points.length; i += 1) {
        const a = el(points, i - 1);
        const b = el(points, i);
        const pas = Math.hypot(b.x - a.x, b.z - a.z);
        const continu = a.visible && b.visible && pas <= v.vitesse * 0.5 * 1.01 + 0.05;
        if (!continu) {
          // Saut, apparition ou disparition : aux bouts seulement ; un nouveau passage commence.
          if (a.visible) expect(pres(a), `${v.id} disparaît à ${String(a.t)} s au milieu`).toBe(true);
          if (b.visible) expect(pres(b), `${v.id} apparaît à ${String(b.t)} s au milieu`).toBe(true);
          if (a.visible || b.visible) courant = 0;
          continue;
        }
        bouts = [Math.min(bouts[0] ?? 0, abscisse(b)), Math.max(bouts[1] ?? 0, abscisse(b))];
        if (pas < 0.5) continue;
        const d = P((b.x - a.x) / pas, (b.z - a.z) / pas);
        const s = Math.sign(d.x * u.x + d.z * u.z);
        if (courant !== 0) expect(s, `${v.id} fait demi-tour à ${String(b.t)} s`).toBe(courant);
        courant = s;
        sens.add(s);
        // La droite du sens de marche est (−dz, dx) : le véhicule est de ce côté de l'axe.
        const t = abscisse(b);
        const ecart = (b.x - A.x - u.x * t) * -d.z + (b.z - A.z - u.z * t) * d.x;
        expect(ecart, `${v.id} à gauche à ${String(b.t)} s`).toBeGreaterThan(0.5);
        droites += 1;
      }
      expect(droites, `${v.id} roule`).toBeGreaterThan(100);
    }
    for (const v of dePassage(genererCirculation(exemple(), graine))) expect(v.vitesse).toBeGreaterThanOrEqual(7);
    expect(bouts[0], 'd’un bout').toBeLessThan(10);
    expect(bouts[1], 'à l’autre').toBeGreaterThan(L - 10);
  });

  it('dans les deux sens (sur une route seule) ; aucun tracteur sans chemin', () => {
    const c = genererCirculation(ferme([trace(ROUTE, 'route', 'route')]), 'ferme-1');
    expect(tracteurs(c)).toEqual([]);
    expect(dePassage(c).length).toBeGreaterThanOrEqual(2);
    expect(dePassage(c).length).toBeLessThanOrEqual(5);
    const sens = new Set(
      dePassage(c).map((v) => {
        const a = etatDuVehicule(c, v, 100);
        const b = etatDuVehicule(c, v, 100.2);
        return Math.sign(abscisse(b) - abscisse(a));
      }),
    );
    expect(sens.has(1) && sens.has(-1)).toBe(true);
  });

  it('les voitures du magasin : des voitures de passage restent ; arrêt devant le magasin, puis retour à la route', () => {
    const c = genererCirculation(exemple(), 'ferme-1');
    expect(auMagasin(c).length).toBeLessThan(voitures(c).length);
    for (const v of auMagasin(c)) {
      const points = vus(c, v);
      const arret = points.findIndex((p, i) => i > 0 && Math.hypot(p.x - el(points, i - 1).x, p.z - el(points, i - 1).z) < 0.05 && Math.hypot(p.x - MAGASIN.x, p.z - MAGASIN.z) <= 12);
      expect(arret, `${v.id} s’arrête au magasin`).toBeGreaterThan(0);
      expect(points.slice(arret).some((p) => distance(p, ROUTE.points) <= 3), `${v.id} repart jusqu’à la route`).toBe(true);
    }
  });
});

describe('T133 : raccordements (critère 7)', () => {
  const route = ligne([P(0, -200), P(0, 200)], 6);
  const magasin = bat('m', 'magasin', 60, 14);
  const acces = (x0: number): Ligne => ligne([P(x0, 0), P(70, 0)], 4);

  it('un bout à 2 m de la route : une voiture va au magasin ; à 12 m : personne sur ce chemin', () => {
    const oui = genererCirculation(ferme([trace(route, 'r', 'route'), trace(acces(2), 'a')], [magasin]), 'g');
    expect(auMagasin(oui).length).toBeGreaterThanOrEqual(1);
    expect(auMagasin(oui).some((v) => vus(oui, v).some((p) => Math.hypot(p.x - 60, p.z - 14) <= 12))).toBe(true);
    const non = genererCirculation(ferme([trace(route, 'r', 'route'), trace(acces(12), 'a')], [magasin]), 'g');
    expect(auMagasin(non)).toEqual([]);
    for (const v of non.vehicules) for (const p of vus(non, v)) expect(Math.abs(p.x), v.id).toBeLessThanOrEqual(3);
  });

  const hangars = [bat('o', 'hangar', -92, 0), bat('e', 'hangar', 92, 0)];
  const paire = (trou: number): EntreeCirculation => ferme([chemin('o', [P(-84, 0), P(0, 0)], 4), chemin('e', [P(trou, 0), P(84, 0)], 4)], hangars);

  it('deux chemins à 2,5 m l’un de l’autre : les tracteurs passent ; à 8 m, chacun est raccordé à rien : aucun véhicule', () => {
    const c = genererCirculation(paire(2.5), 'g');
    expect(tracteurs(c).some((v) => vus(c, v).some((p) => p.x < -60) && vus(c, v).some((p) => p.x > 60))).toBe(true);
    expect(genererCirculation(paire(8), 'g').vehicules).toEqual([]);
  });

  it('un chemin isolé loin du reste ne porte personne', () => {
    const seul = ligne([P(300, -100), P(300, 100)], 4);
    const c = genererCirculation(ferme([trace(route, 'r', 'route'), trace(acces(2), 'a'), trace(seul, 's')], [magasin, bat('x', 'hangar', 310, -100), bat('y', 'hangar', 310, 100)]), 'g');
    for (const v of c.vehicules) for (const p of vus(c, v)) expect(p.x, v.id).toBeLessThan(200);
  });
});

describe('T133 : les tracteurs (critères 5 et 6)', () => {
  const bouts = [bat('o', 'hangar', -112, 0), bat('e', 'hangar', 112, 0)];
  const direct = ligne([P(-100, 0), P(100, 0)], 4);
  const detour = ligne([P(-100, 0), P(-100, 90), P(100, 90), P(100, 0)], 4);

  it('par le plus court trajet : jamais le détour', () => {
    for (const graine of GRAINES) {
      const c = genererCirculation(ferme([trace(direct, 'd'), trace(detour, 't')], bouts), graine);
      expect(tracteurs(c).length).toBeGreaterThanOrEqual(1);
      for (const v of tracteurs(c)) for (const p of vus(c, v)) expect(p.z, `${graine} ${v.id}`).toBeLessThanOrEqual(6);
    }
  });

  it('jamais sur une piste, même si elle est plus courte', () => {
    // Le détour en deux chemins raccordés entre eux (un chemin relié à la seule piste serait « raccordé à rien » au choix de qui lit).
    const moities = [chemin('t1', [P(-100, 0), P(-100, 90), P(0, 90)], 4), chemin('t2', [P(0, 90), P(100, 90), P(100, 0)], 4)];
    const c = genererCirculation(ferme([trace(direct, 'd', 'piste'), ...moities], bouts), 'g');
    expect(tracteurs(c).length).toBeGreaterThanOrEqual(1);
    for (const v of tracteurs(c)) {
      const points = vus(c, v);
      for (const p of points) expect(sur(p, [detour]), v.id).toBe(true);
      expect(points.some((p) => p.z > 80)).toBe(true);
    }
  });

  it('sur la route seulement pour passer d’un chemin à un autre', () => {
    const route = ligne([P(-300, 0), P(300, 0)], 6);
    const ouest = ligne([P(-100, 0), P(-100, 80)], 4);
    const est = ligne([P(100, 0), P(100, 80)], 4);
    let traversee = false;
    for (const graine of GRAINES) {
      const c = genererCirculation(ferme([trace(route, 'r', 'route'), trace(ouest, 'o'), trace(est, 'e')], [bat('o', 'hangar', -100, 92), bat('e', 'hangar', 100, 92)]), graine);
      for (const v of tracteurs(c)) {
        const points = vus(c, v);
        for (const p of points) {
          expect(sur(p, [route, ouest, est]), v.id).toBe(true);
          expect(Math.abs(p.x), `${v.id} part sur la route`).toBeLessThanOrEqual(104);
        }
        if (points.some((p) => p.x < -90) && points.some((p) => p.x > 90)) traversee = true;
      }
    }
    expect(traversee).toBe(true);
  });

  it('l’allée de la serre est praticable de bout en bout', () => {
    const entree = ferme(
      [chemin('allee', [P(100, 130), P(340, 130)], 4.7)],
      [serre, bat('o', 'hangar', 92, 130), bat('e', 'hangar', 348, 130)],
      PLANCHES,
    );
    let traversee = false;
    for (const graine of GRAINES) {
      // Deux moitiés raccordées : un chemin seul n'est « raccordé à rien ».
      const c = genererCirculation({ ...entree, chemins: [chemin('o', [P(100, 130), P(150, 130)], 4.7), chemin('allee', [P(150, 130), P(340, 130)], 4.7)] }, graine);
      for (const v of tracteurs(c)) {
        const points = vus(c, v);
        if (points.some((p) => p.x < 157) && points.some((p) => p.x > 290)) traversee = true;
        for (const p of points) expect(dansRect(p, serre) && !dansAllee(p), v.id).toBe(false);
      }
    }
    expect(traversee).toBe(true);
  });

  it('un chemin qui traverse des planches n’est pas praticable', () => {
    const c = genererCirculation(
      ferme(
        [chemin('o', [P(100, 60), P(150, 60)], 4), chemin('travers', [P(150, 60), P(340, 60)], 4)],
        [serre, bat('o', 'hangar', 92, 60), bat('e', 'hangar', 348, 60)],
        PLANCHES,
      ),
      'g',
    );
    for (const v of c.vehicules) for (const p of vus(c, v)) expect(dansRect(p, serre), `${v.id} (${p.x.toFixed(1)})`).toBe(false);
  });

  it('sans bâtiment ni serre à relier : aucun tracteur', () => {
    const c = genererCirculation(ferme([trace(direct, 'd'), trace(detour, 't')]), 'g');
    expect(tracteurs(c)).toEqual([]);
  });
});

describe('T133 : sans nature, sans chemin (critère 8) ; mêmes trajets (critère 10)', () => {
  const ancienne = (): EntreeCirculation =>
    ferme([chemin('allee', [P(-90, -60), P(90, -60)], 4), chemin('traverse', [P(35, -60), P(35, 60)], 4)], [bat('o', 'hangar', -102, -60), bat('e', 'hangar', 102, -60), bat('m', 'magasin', 35, 72)]);

  it('ferme d’avant : tout est chemin, aucune voiture sauf vers le magasin, aucune route inventée', () => {
    for (const graine of GRAINES) {
      const c = genererCirculation(ancienne(), graine);
      expect(voitures(c).filter((v) => !v.versMagasin)).toEqual([]);
      expect(c.route ?? null).toBeNull();
      expect(tracteurs(c).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('ni chemin ni route, ou des pistes seulement : aucun véhicule, aucune route inventée', () => {
    const batiments = [bat('o', 'hangar', -102, -60), bat('m', 'magasin', 35, 72)];
    for (const chemins of [[], [chemin('p', [P(-90, -60), P(35, -60), P(35, 60)], 3, 'piste')]]) {
      const c = genererCirculation(ferme(chemins, batiments), 'g');
      expect(c.vehicules).toEqual([]);
      expect(c.route ?? null).toBeNull();
    }
  });

  it('même graine, mêmes positions ; la clé change quand une nature change', () => {
    const a = genererCirculation(exemple(), 'ferme-1');
    const b = genererCirculation(exemple(), 'ferme-1');
    expect(b.vehicules).toEqual(a.vehicules);
    for (const v of a.vehicules) expect(etatDuVehicule(b, v, 321.5)).toEqual(etatDuVehicule(a, v, 321.5));
    const e = exemple();
    const autre: EntreeCirculation = { ...e, chemins: [trace(ROUTE, 'route', 'chemin'), ...(e.chemins ?? []).slice(1)] };
    expect(cleCirculation(autre, 'ferme-1')).not.toBe(cleCirculation(e, 'ferme-1'));
  });
});

describe('T131 : la route finit au pied du magasin', () => {
  // La route part du pied de la façade du magasin et file à 200 m vers l'est ; un chemin la rejoint.
  const RUE = ligne([P(0, 0), P(200, 0)], 6);
  const DESSERTE = ligne([P(100, 0), P(100, 60)], 4);
  const c = (): EntreeCirculation => ferme([trace(RUE, 'rue', 'route'), trace(DESSERTE, 'd', 'chemin')], [bat('magasin', 'magasin', 0, 10, 10, 8)]);

  it('la voiture du magasin vient de l’autre bout : on la voit rouler, pour toutes les graines', () => {
    for (const graine of GRAINES) {
      const circulation = genererCirculation(c(), graine);
      const v = auMagasin(circulation)[0];
      expect(v, graine).toBeDefined();
      if (v === undefined) continue;
      const trajet = circulation.trajets.find((t) => t.id === v.trajet);
      expect(trajet?.aller.longueur ?? 0, `${graine} : longueur du trajet`).toBeGreaterThan(150);
      const loin = suivre(circulation, v).filter((p) => p.visible && Math.hypot(p.x, p.z - 3) > 50);
      expect(loin.length, `${graine} : vue loin du magasin`).toBeGreaterThan(0);
    }
  });
});
