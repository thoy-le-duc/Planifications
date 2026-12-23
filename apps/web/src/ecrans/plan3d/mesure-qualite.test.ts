/**
 * T122b (règles 2 et 3) — la qualité « Auto » se juge quand la scène est prête, pas pendant le chargement ; un écran bridé à 30 images par
 * seconde (mode économie d'énergie de l'iPhone) n'est pas un téléphone lent ; la définition baisse pendant un geste qui rame, et revient.
 */
import { describe, expect, it } from 'vitest';
import {
  CLE_QUALITE_AUTO,
  IMAGES_DE_CHAUFFE,
  IMAGES_MESURE,
  cadenceEcran,
  creerMesure,
  lireQualiteAuto,
  parametresDe,
  qualiteDepart,
  qualiteMesuree,
  ratioToile,
  repliNecessaire,
  gesteTropLent,
  type Memoire,
  type Qualite,
} from './qualite-3d.ts';

const images = (n: number, pas: number, debut = 1000): number[] => Array.from({ length: n }, (_, i) => debut + i * pas);
const memoire = (m: Record<string, string>): Memoire => ({ getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } });

/** Joue des images dans une mesure et rend le verdict. */
function jouer(mesure: ReturnType<typeof creerMesure>, h: readonly number[], prete: boolean, cadence = 1000 / 60): Qualite | null {
  let verdict: Qualite | null = null;
  for (const t of h) verdict ??= mesure.noter(t, prete, cadence);
  return verdict;
}

describe('la mesure attend que la scène soit prête', () => {
  it('chargement lent (200 images à 8 par seconde) puis images rapides : Belle', () => {
    const m = creerMesure();
    expect(jouer(m, images(200, 125, 0), false)).toBeNull();
    expect(jouer(m, images(IMAGES_DE_CHAUFFE + IMAGES_MESURE, 1000 / 60, 30_000), true)).toBe('belle');
  });

  it('les premières images de la scène prête (mise en route de la carte graphique) ne comptent pas', () => {
    const m = creerMesure();
    expect(jouer(m, images(IMAGES_DE_CHAUFFE, 300, 0), true)).toBeNull();
    expect(jouer(m, images(IMAGES_MESURE, 1000 / 60, 5000), true)).toBe('belle');
  });

  it('scène prête et images lentes : Champ', () => {
    expect(jouer(creerMesure(), images(IMAGES_DE_CHAUFFE + IMAGES_MESURE, 40), true)).toBe('champ');
  });

  it('un appareil très lent est jugé en quelques secondes, sans attendre soixante images', () => {
    const verdicts = creerMesure();
    // Deux images par seconde : le verdict tombe en moins de 5 s après la mise en route.
    expect(jouer(verdicts, images(IMAGES_DE_CHAUFFE + 10, 500), true)).toBe('champ');
  });

  it('trois accrocs isolés dans une suite rapide ne font pas perdre « Belle »', () => {
    let t = 0;
    const h = Array.from({ length: IMAGES_MESURE }, (_, i) => (t += [15, 30, 45].includes(i) ? 120 : 1000 / 60));
    expect(qualiteMesuree(h)).toBe('belle');
  });
});

describe('mode économie d’énergie : l’écran plafonne à 30 images par seconde', () => {
  it('la cadence se lit sur des images sans dessin : 60, 30 ou 120 par seconde ; trop peu d’images : inconnue', () => {
    expect(cadenceEcran(images(16, 1000 / 60))).toBeCloseTo(16.7, 1);
    expect(cadenceEcran(images(16, 1000 / 30))).toBeCloseTo(33.3, 1);
    expect(cadenceEcran(images(16, 1000 / 120))).toBeCloseTo(8.3, 1);
    expect(cadenceEcran(images(4, 16))).toBeNull();
  });

  it('une cadence qui n’est celle d’aucun écran (appareil occupé à 40 ou 45 images par seconde) reste inconnue', () => {
    for (const ips of [40, 45, 27]) expect(cadenceEcran(images(16, 1000 / ips)), String(ips)).toBeNull();
    for (const ips of [60, 90, 120, 30]) expect(cadenceEcran(images(16, 1000 / ips)), String(ips)).not.toBeNull();
  });

  it('une page occupée ou cachée n’est pas une cadence : au-delà de 30 images par seconde bridées, inconnue', () => {
    expect(cadenceEcran(images(16, 90))).toBeNull();
  });

  it('30 images par seconde régulières sur un écran bridé à 30 : Belle ; sur un écran à 60 : Champ', () => {
    expect(qualiteMesuree(images(60, 1000 / 30), 1000 / 30)).toBe('belle');
    expect(qualiteMesuree(images(60, 1000 / 30), 1000 / 60)).toBe('champ');
  });

  it('bridé à 30, 4 s à 29 images par seconde ne déclenchent pas le repli ; 4 s à 15, si', () => {
    expect(repliNecessaire(images(120, 1000 / 29), 1000 / 30)).toBe(false);
    expect(repliNecessaire(images(61, 1000 / 15), 1000 / 30)).toBe(true);
    expect(repliNecessaire(images(120, 1000 / 29), 1000 / 60)).toBe(true);
  });
});

describe('ancien verdict, choix manuel et qualité de départ', () => {
  it('un « Champ » retenu par l’ancienne mesure (faussée par le chargement) est oublié, donc remesuré', () => {
    expect(CLE_QUALITE_AUTO).not.toBe('planif.vue3d.qualite-auto');
    expect(lireQualiteAuto(memoire({ 'planif.vue3d.qualite-auto': 'champ' }))).toBeNull();
  });

  it('pendant la mesure la vue est déjà en « Belle » : un bon téléphone ne change jamais de qualité sous les yeux', () => {
    expect(qualiteDepart('auto', null, true)).toBe('belle');
    expect(qualiteDepart('auto', null, false)).toBe('champ');
    expect(qualiteDepart('auto', 'champ', false)).toBe('champ');
  });

  it('le choix manuel est respecté, mesure ou pas', () => {
    expect(qualiteDepart('champ', 'belle', true)).toBe('champ');
    expect(qualiteDepart('belle', 'champ', false)).toBe('belle');
  });
});

describe('définition de la toile', () => {
  const IPHONE = { largeur: 393, hauteur: 731, ratioEcran: 3 };

  it('iPhone 15 : « Belle » dépasse 2 pixels par point, sans jamais dépasser celle de l’écran ni 4,5 millions de pixels', () => {
    const r = ratioToile('belle', IPHONE, false);
    expect(r).toBeGreaterThan(2);
    expect(r).toBeLessThanOrEqual(3);
    for (const t of [IPHONE, { largeur: 1024, hauteur: 1366, ratioEcran: 2 }, { largeur: 1920, hauteur: 1080, ratioEcran: 2 }]) {
      const k = ratioToile('belle', t, false);
      expect(k * k * t.largeur * t.hauteur).toBeLessThanOrEqual(4_500_001);
      expect(k).toBeLessThanOrEqual(t.ratioEcran);
    }
  });

  it('un écran ordinaire garde un pixel par point, jamais moins', () => {
    expect(ratioToile('belle', { largeur: 1280, hauteur: 800, ratioEcran: 1 }, false)).toBe(1);
    expect(ratioToile('belle', { largeur: 5120, hauteur: 2880, ratioEcran: 1 }, false)).toBe(1);
  });

  it('allégée pendant un geste : plus basse, et « Champ » reste à 1,5 au plus (téléphone moyen)', () => {
    expect(ratioToile('belle', IPHONE, true)).toBeLessThan(ratioToile('belle', IPHONE, false));
    expect(ratioToile('champ', IPHONE, false)).toBe(parametresDe('champ').ratioMax);
    expect(ratioToile('champ', IPHONE, false)).toBeLessThanOrEqual(1.5);
  });

  it('un geste rame quand dix images de suite tiennent mal la cadence de l’écran ; un accroc ne suffit pas', () => {
    expect(gesteTropLent(images(11, 30), 1000 / 60)).toBe(true);
    expect(gesteTropLent(images(11, 1000 / 60), 1000 / 60)).toBe(false);
    expect(gesteTropLent(images(11, 1000 / 30), 1000 / 30)).toBe(false);
    expect(gesteTropLent(images(5, 60), 1000 / 60)).toBe(false);
    expect(gesteTropLent([...images(10, 1000 / 60, 0), 230], 1000 / 60)).toBe(false);
  });
});
