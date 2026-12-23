// @vitest-environment happy-dom
/**
 * T122b (règle 2) — la qualité côté React : rien n'est jugé tant que la scène n'est pas prête, l'écran bridé à 30 images par seconde
 * (économie d'énergie) garde « Belle », l'ancien verdict est remesuré, le choix manuel est respecté.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { chargerJuge, useQualite3d, type Qualite3d } from './qualite-hook.ts';
import { balancementEncore, sonde } from './balancement.ts';
import { CLE_QUALITE_AUTO, CLE_REGLAGE_QUALITE } from './qualite-3d.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let vus: Qualite3d[] = [];
let racine: Root;
/** Images demandées par la mesure, pas encore dessinées. */
let demandee = false;
function Sonde({ prete }: { readonly prete: boolean }) {
  vus.push(useQualite3d(prete));
  return null;
}
const etat = (): Qualite3d => {
  const vu = vus[vus.length - 1];
  if (vu === undefined) throw new Error('hook non rendu');
  return vu;
};
const rendre = (prete: boolean): void => {
  act(() => {
    racine.render(createElement(Sonde, { prete }));
  });
};
/** Une nouvelle ouverture de la vue, sur le même appareil (même mémoire). */
const rouvrir = (): void => {
  act(() => {
    racine.unmount();
  });
  demandee = true;
  enAttente = [];
  vus = [];
  racine = createRoot(document.createElement('div'));
  rendre(true);
};
/** Page cachée (écran verrouillé, autre onglet) pendant `ms` : plus aucune image, puis retour. */
const cacher = (ms: number): void => {
  const poser = (cachee: boolean): void => {
    Object.defineProperty(document, 'hidden', { value: cachee, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  act(() => {
    poser(true);
    vi.advanceTimersByTime(ms);
    poser(false);
  });
};
const demander = (): void => {
  demandee = true;
};
/**
 * L'écran : une image tous les `pasMs` ; la vue ne dessine que ce qui est demandé (ou chaque image si `geste`), en `dessinMs` au moins.
 * `vehicules` : une animation demande une image toutes les 33 ms, sauf pendant la sonde ; son étiquette couvre l'image du geste qui
 * tombe en même temps (la vue dit alors que la caméra a bougé, donc que l'image compte).
 */
let pasEcran = 1000 / 60;
let enAttente: FrameRequestCallback[] = [];
interface Ecran { readonly dessinMs?: number; readonly geste?: boolean; readonly animation?: boolean; readonly vehicules?: boolean }
function ecran(dureeMs: number, o: Ecran = {}): void {
  const fin = performance.now() + dureeMs;
  let n = 0;
  let vehicule = performance.now();
  let dessinee = false;
  act(() => {
    while (performance.now() < fin) {
      // Une image lourde retarde l'image suivante de l'écran.
      vi.advanceTimersByTime(dessinee ? Math.max(pasEcran, o.dessinMs ?? 0) : pasEcran);
      const rappels = enAttente;
      enAttente = [];
      for (const r of rappels) r(performance.now());
      const anime = o.vehicules === true && !sonde.enCours && performance.now() - vehicule >= 33;
      const voulue = demandee || o.geste === true;
      dessinee = voulue || anime;
      if (!dessinee) continue;
      if (anime) vehicule = performance.now();
      demandee = false;
      n += 1;
      etat().noterImage(demander, voulue && (o.animation !== true || n % 5 !== 0));
    }
  });
}

// Le juge est un morceau à part : chargé d'avance, les images du faux écran restent synchrones.
beforeAll(chargerJuge);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.stubGlobal('requestAnimationFrame', (r: FrameRequestCallback) => enAttente.push(r));
  vi.stubGlobal('cancelAnimationFrame', () => {
    enAttente = [];
  });
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
  localStorage.clear();
  sonde.enCours = false;
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  pasEcran = 1000 / 60;
  // L'ouverture dessine toujours au moins une image.
  demandee = true;
  enAttente = [];
  vus = [];
  racine = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('T122b (relecture) : une mesure faussée ne juge pas l’appareil', () => {
  it('écran verrouillé pendant la mesure, ou pendant la sonde : elle repart au retour, « Belle »', () => {
    for (const avant of [150, 300, 500, 900, 1300]) {
      localStorage.clear();
      rouvrir();
      ecran(avant);
      cacher(60_000);
      ecran(4000);
      expect(etat(), `caché après ${String(avant)} ms`).toMatchObject({ qualite: 'belle', mesure: 'faite' });
      expect(localStorage.getItem(CLE_QUALITE_AUTO)).toBe('belle');
    }
  });

  it('le système gèle la page pendant la mesure sans la dire cachée : la mesure recommence', () => {
    rendre(true);
    ecran(1000);
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('écran verrouillé pendant un geste : pas de repli au retour', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    ecran(2500, { geste: true });
    cacher(30_000);
    ecran(2500, { geste: true });
    ecran(3000);
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
  });

  it('économie d’énergie et véhicules en route : 10 s de geste ne déclassent pas, et la netteté reste', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    pasEcran = 1000 / 30;
    rendre(true);
    ecran(2000);
    ecran(10_000, { geste: true, vehicules: true });
    expect(etat().allege.current).toBe(false);
    ecran(4000, { vehicules: true });
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
  });

  it('un doigt posé sans bouger, véhicules en route : une image sur deux n’est pas de la lenteur', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    ecran(1000, { geste: true });
    ecran(8000, { vehicules: true });
    ecran(1000);
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
  });

  it('un appareil lent (33 ms par image) dont les véhicules roulent n’est pas pris pour un écran bridé : « Champ »', () => {
    rendre(true);
    ecran(12_000, { vehicules: true, dessinMs: 34 });
    expect(etat()).toMatchObject({ qualite: 'champ', mesure: 'faite' });
  });

  it('pendant la sonde, le balancement des plants se tait', () => {
    sonde.enCours = true;
    expect(balancementEncore(1000, 1001, false)).toBe(false);
    sonde.enCours = false;
    expect(balancementEncore(1000, 1001, false)).toBe(true);
  });
});

describe('T122b (relecture) : aucun verdict « Champ » n’est définitif', () => {
  it('déclassé une fois, l’appareil redevenu rapide retrouve « Belle » à une ouverture suivante, jamais sous les yeux', () => {
    rendre(true);
    ecran(8000, { dessinMs: 60 });
    expect(etat().qualite).toBe('champ');
    let ouvertures = 0;
    while (ouvertures < 4 && etat().qualite === 'champ') {
      rouvrir();
      const depart = etat().qualite;
      ecran(5000);
      expect(etat().qualite, 'la qualité ne change pas pendant qu’on travaille').toBe(depart);
      ouvertures += 1;
    }
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
    rouvrir();
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('un appareil vraiment lent n’est pas rappelé à « Belle » à chaque ouverture : les essais s’espacent', () => {
    // Lent en « Belle » (45 ms par image), à l'aise en « Champ ».
    const jouer = (): boolean => {
      const belle = etat().qualite === 'belle';
      ecran(5000, { dessinMs: belle ? 45 : 10 });
      return belle;
    };
    rendre(true);
    jouer();
    const essais: boolean[] = [];
    for (let i = 0; i < 20; i += 1) {
      rouvrir();
      essais.push(jouer());
    }
    expect(essais.filter(Boolean).length).toBeGreaterThanOrEqual(2);
    expect(essais.filter(Boolean).length).toBeLessThanOrEqual(6);
  });

  it('un essai manqué ne change rien pendant qu’on travaille : « Champ » revient à l’ouverture suivante', () => {
    rendre(true);
    ecran(8000, { dessinMs: 45 });
    let essaye = false;
    for (let i = 0; i < 4 && !essaye; i += 1) {
      rouvrir();
      essaye = etat().qualite === 'belle';
      ecran(5000, { dessinMs: essaye ? 45 : 10 });
    }
    expect(essaye).toBe(true);
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
    rouvrir();
    expect(etat().qualite).toBe('champ');
  });

  it('rechoisir « Auto » efface le verdict et remesure', () => {
    rendre(true);
    ecran(8000, { dessinMs: 60 });
    expect(etat().qualite).toBe('champ');
    act(() => {
      etat().choisir('champ');
    });
    act(() => {
      etat().choisir('auto');
    });
    demandee = true;
    expect(etat()).toMatchObject({ reglage: 'auto', mesure: 'attente' });
    ecran(5000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });
});

describe('useQualite3d', () => {
  it('chargement lent puis images rapides : « Belle », du début à la fin', () => {
    rendre(false);
    ecran(8000, { geste: true, dessinMs: 150 });
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'attente' });
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite', message: null });
    expect(localStorage.getItem(CLE_QUALITE_AUTO)).toBe('belle');
  });

  it('les plants qui se balancent pendant la mesure ne l’arrêtent pas', () => {
    rendre(true);
    ecran(4000, { animation: true });
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('scène prête mais images à 20 par seconde : « Champ »', () => {
    rendre(true);
    ecran(10_000, { dessinMs: 50 });
    expect(etat()).toMatchObject({ qualite: 'champ', mesure: 'faite' });
  });

  it('écran bridé à 30 images par seconde : « Belle » à la mesure, et toujours après 6 s de geste', () => {
    pasEcran = 1000 / 30;
    rendre(true);
    ecran(6000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
    ecran(6000, { geste: true });
    ecran(3000);
    expect(etat()).toMatchObject({ qualite: 'belle', message: null });
  });

  it('écran bridé après l’ouverture : la cadence est relue avant tout repli', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    pasEcran = 1000 / 29;
    ecran(6000, { geste: true });
    ecran(3000);
    expect(etat().qualite).toBe('belle');
  });

  it('un vrai manque de fluidité (15 images par seconde pendant 6 s) replie sur « Champ », le geste fini', () => {
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    rendre(true);
    ecran(6000, { geste: true, dessinMs: 66 });
    ecran(3000);
    expect(etat().qualite).toBe('champ');
    expect(etat().message).not.toBeNull();
  });

  it('un ancien verdict « Champ » est remesuré', () => {
    localStorage.setItem('planif.vue3d.qualite-auto', 'champ');
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'belle', mesure: 'faite' });
  });

  it('un choix manuel n’est ni mesuré ni changé', () => {
    localStorage.setItem(CLE_REGLAGE_QUALITE, 'champ');
    rendre(true);
    ecran(4000);
    expect(etat()).toMatchObject({ qualite: 'champ', reglage: 'champ', mesure: 'sans' });
    act(() => {
      etat().choisir('belle');
    });
    ecran(6000, { geste: true, dessinMs: 66 });
    ecran(3000);
    expect(etat()).toMatchObject({ qualite: 'belle', reglage: 'belle', message: null });
  });

  it('un geste qui rame baisse la définition, l’arrêt la rend ; au repos, plus aucune image demandée', () => {
    localStorage.setItem(CLE_REGLAGE_QUALITE, 'belle');
    rendre(true);
    expect(etat().allege.current).toBe(false);
    ecran(1500, { geste: true, dessinMs: 40 });
    expect(etat().allege.current).toBe(true);
    ecran(1000);
    expect(etat().allege.current).toBe(false);
    ecran(1000);
    expect(demandee).toBe(false);
  });
});
