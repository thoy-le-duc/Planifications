/**
 * T132 — les cultures dessinées ne dépendent pas du chemin : une semaine atteinte pas à pas (avec ce qui se garde ou se prépare d'une
 * semaine à l'autre), en avant puis en arrière, donne les mêmes instances qu'un rendu neuf qui la calcule d'un coup. Successions,
 * planches partagées, gouttière, planche sous serre et filtre compris. three seul, sans navigateur ni WebGL.
 */
import { InstancedMesh, Mesh, PerspectiveCamera, type BufferGeometry, type InstancedBufferGeometry, type InterleavedBufferAttribute } from 'three';
import type { DateCalendaire } from '@planif/core';
import { profilParDefaut } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { AvancePlants, plantsDeLaSemaine, type EntreePlantsSemaine } from './deroule-plants.ts';
import type { CultureLue, CulturesLues, PlaceLue } from './donnees-plants.ts';
import { partagesDeLaSemaine } from './partages.ts';
import { RenduCultures } from './rendu-cultures.ts';
import { appliquerFiltres, FILTRES_TOUT, type FiltresScene, type Scene, type VolumeScene } from './scene.ts';

const PREMIER_LUNDI = Date.UTC(2027, 0, 4);
const jourDe = (semaine: number, jours = 0): DateCalendaire => new Date(PREMIER_LUNDI + (7 * semaine + jours) * 86_400_000).toISOString().slice(0, 10) as DateCalendaire;

interface Culture {
  readonly espece: string;
  /** Semaines de mise en place, de première récolte, d'arrachage. */
  readonly s: readonly [number, number, number];
  readonly place?: PlaceLue;
}
const metres = (quantite: number): PlaceLue => ({ unite: 'longueur', quantite, positionM: null });
/** Une succession, un partage, des cultures seules, une gouttière et un hiver sans rien. */
const PLANCHES: readonly (readonly Culture[])[] = [
  [{ espece: 'Laitue', s: [10, 16, 18] }, { espece: 'Carotte', s: [18, 30, 34] }],
  [{ espece: 'Laitue', s: [12, 18, 20], place: metres(15) }, { espece: 'Radis', s: [14, 19, 24], place: metres(15) }],
  [{ espece: 'Tomate', s: [15, 26, 42] }],
  [{ espece: 'Chou pommé', s: [16, 28, 33], place: metres(12) }],
  [{ espece: 'Fraisier', s: [9, 18, 30] }],
  [{ espece: 'Concombre', s: [19, 25, 40] }],
  [{ espece: 'Courgette', s: [20, 27, 38] }],
  [{ espece: 'Poireau', s: [22, 36, 45] }],
  [],
];
const N = 27;
const planche = (i: number): readonly Culture[] => PLANCHES[i % PLANCHES.length] ?? [];
const decalage = (i: number): number => Math.floor(i / PLANCHES.length);

const parOccupation = new Map<string, CultureLue>();
const occupations = new Map<string, readonly string[]>();
for (let i = 0; i < N; i += 1) {
  occupations.set(`p${String(i)}`, planche(i).map((_, k) => `p${String(i)}-${String(k)}`));
  planche(i).forEach(({ espece, s, place }, k) => {
    const date = (n: number): { prevue: DateCalendaire; reelle: null } => ({ prevue: jourDe(n + decalage(i), 2 * i), reelle: null });
    parOccupation.set(`p${String(i)}-${String(k)}`, {
      espece,
      profil: profilParDefaut(espece).profil,
      ecartementM: 0.35,
      annuelle: { miseEnPlace: date(s[0]), debutRecolte: date(s[1]), finRecolte: date(s[2] - 1), arrachage: date(s[2]) },
      perenne: null,
      ...(place === undefined ? {} : { place }),
    });
  });
}
const cultures: CulturesLues = { parOccupation, horsSol: new Set(['p4', 'p13']) };
const socles: Scene['socles'] = [];
const batiments: Scene['batiments'] = [{ id: 'serre', nom: 'Serre', type: 'serre_tunnel', forme: 'tunnel', x: 2, z: 0, angle: 0, largeur: 9, profondeur: 34, hauteur: 3, nefs: 1, arceaux: [], zoneId: 'z', couleur: '#ffffff', opacite: 0.2 }];

function entree(semaine: number): EntreePlantsSemaine {
  const jour = jourDe(semaine);
  const volumes = Array.from({ length: N }, (_, i): VolumeScene => {
    const id = `p${String(i)}`;
    const montree = (occupations.get(id) ?? []).find((o) => {
      const a = parOccupation.get(o)?.annuelle;
      return (a?.miseEnPlace.prevue ?? '9') <= jour && jour < (a?.arrachage.prevue ?? '0');
    });
    return { id, code: id, zoneId: i % 2 === 0 ? 'z' : 'y', x: 1.6 * (i - N / 2), z: 0, longueur: 30, largeur: 1, hauteur: 0.3, angle: Math.PI / 2, placee: true, couleur: montree === undefined ? '#cccccc' : '#2E7D32', cleFamille: null, culture: montree ?? null, occupationId: montree ?? null };
  });
  return { scene: { semaine, libelleSemaine: '', socles, volumes, batiments }, occupations, cultures, jour, mode: 'realise' };
}

function camera(): PerspectiveCamera {
  const c = new PerspectiveCamera(40, 1.6, 0.1, 2000);
  c.position.set(3, 9, 24);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld();
  return c;
}

/** Tout ce que les cultures donnent à dessiner : chaque maillage visible, sa forme et les nombres de ses instances. */
function instances(r: RenduCultures): string[] {
  // Deux hauteurs d'écran : la portée se recalcule, au lieu de garder celle d'une semaine passée (voulu pendant le déroulé).
  r.rechoisir();
  r.suivre(camera(), 701, 1280);
  r.suivre(camera(), 700, 1280);
  const nombres = (a: ArrayLike<number>, n: number): string => Array.from({ length: n }, (_, i) => a[i]).join(' ');
  return r.groupe.children
    .flatMap((o): string[] => {
      if (!(o instanceof Mesh) || !o.visible) return [];
      const forme = nombres((o.geometry as BufferGeometry).getAttribute('position').array, 60);
      if (o instanceof InstancedMesh) return [`${forme}|${nombres(o.instanceMatrix.array, 16 * o.count)}|${nombres(o.instanceColor?.array ?? [], 3 * o.count)}`];
      const g = o.geometry as InstancedBufferGeometry;
      if (g.instanceCount === 0) return [];
      const { array, stride } = (g.getAttribute('iA') as InterleavedBufferAttribute).data;
      return [`${forme}|${nombres(array, stride * g.instanceCount)}`];
    })
    .sort();
}

function neuf(semaine: number, qualite: 'belle' | 'champ', filtres: FiltresScene): string[] {
  const e = entree(semaine);
  const r = new RenduCultures();
  r.fixerQualite(qualite);
  // Une copie de ce qui est lu : rien de gardé d'un calcul précédent.
  r.peupler(e.scene, appliquerFiltres(e.scene, filtres), plantsDeLaSemaine(e), partagesDeLaSemaine({ ...e, cultures: { ...cultures } }));
  const vu = instances(r);
  r.liberer();
  return vu;
}

/** Un booléen : un écart ne doit pas afficher des millions de nombres. */
const memes = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const ZONE_Z: FiltresScene = { ...FILTRES_TOUT, zones: new Set(['z']) };

describe.each(['belle', 'champ'] as const)('T132 : les cultures, semaine par semaine, en « %s »', (qualite) => {
  it.each([['sans filtre', FILTRES_TOUT], ['une zone estompée', ZONE_Z]] as const)('en avant puis en arrière, les mêmes instances qu’un calcul neuf (%s)', (_, filtres) => {
    const r = new RenduCultures();
    r.fixerQualite(qualite);
    const avance = new AvancePlants();
    const montrer = (semaine: number): string[] => {
      const e = entree(semaine);
      r.peupler(e.scene, appliquerFiltres(e.scene, filtres), avance.plantsPour(e), partagesDeLaSemaine(e));
      return instances(r);
    };
    const [debut, fin] = [8, 48];
    const vues = new Map<number, string[]>();
    for (let s = debut; s <= fin; s += 1) {
      const vu = montrer(s);
      vues.set(s, vu);
      expect(memes(vu, neuf(s, qualite, filtres)), `semaine ${String(s)}, en avant`).toBe(true);
      // Pendant la lecture, la semaine suivante se prépare d'avance.
      avance.preparer(entree(s + 1));
    }
    // Les semaines montrent bien des choses différentes, dont des cultures.
    expect(new Set([...vues.values()].map((v) => v.join())).size).toBeGreaterThan(30);
    for (let s = fin - 1; s >= debut; s -= 1) {
      expect(memes(montrer(s), vues.get(s) ?? []), `semaine ${String(s)}, en arrière`).toBe(true);
    }
  });
});

describe('T132 : la semaine suivante, préparée d’avance pendant la lecture', () => {
  it('préparer ne change rien à l’écran ; la semaine affichée ensuite est celle d’un calcul neuf, même si un filtre a changé entre-temps', () => {
    const r = new RenduCultures();
    r.fixerQualite('champ');
    const montrer = (semaine: number, filtres: FiltresScene): string[] => {
      const e = entree(semaine);
      r.peupler(e.scene, appliquerFiltres(e.scene, filtres), plantsDeLaSemaine(e), partagesDeLaSemaine(e));
      return instances(r);
    };
    for (let s = 12; s <= 44; s += 1) {
      const filtres = s % 5 === 0 ? ZONE_Z : FILTRES_TOUT;
      const vu = montrer(s, filtres);
      expect(memes(vu, neuf(s, 'champ', filtres)), `semaine ${String(s)}`).toBe(true);
      const suivante = entree(s + 1);
      r.prevoir(suivante.scene, plantsDeLaSemaine(suivante), partagesDeLaSemaine(suivante));
      expect(memes(instances(r), vu), `semaine ${String(s)}, la suivante préparée`).toBe(true);
    }
  });

  it('les partages préparés sont repris tels quels ; une autre semaine, une autre lecture de la base ou d’autres dates se recalculent', () => {
    const e = entree(17);
    const prepares = partagesDeLaSemaine(e);
    expect(prepares.size).toBeGreaterThan(0);
    expect(partagesDeLaSemaine(entree(17))).toBe(prepares);
    expect(partagesDeLaSemaine({ ...entree(17), cultures: { ...cultures } })).not.toBe(prepares);
    expect(partagesDeLaSemaine({ ...entree(17), mode: 'prevu' })).not.toBe(prepares);
    expect(partagesDeLaSemaine(entree(18))).not.toBe(prepares);
  });
});
