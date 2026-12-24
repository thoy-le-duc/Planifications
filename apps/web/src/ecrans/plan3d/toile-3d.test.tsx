// @vitest-environment happy-dom
/**
 * T136 — changer de qualité en pleine 3D : la toile refaite a les mêmes réglages que si la vue avait été ouverte dans cette qualité.
 *
 * La toile (./toile-3d.ts), la qualité (./qualite-hook.ts) et fiber sont les vrais ; seul le moteur WebGL est factice. Comme dans un
 * navigateur, la taille du cadre n'est annoncée qu'après le rendu (ResizeObserver), et la vue rend sa scène dès que la toile se dit prête.
 */
import { act, useLayoutEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ACESFilmicToneMapping, NeutralToneMapping, PCFShadowMap, SRGBColorSpace } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useQualite3d, type Qualite3d } from './qualite-hook.ts';
import { RenduToile, useToile3d } from './toile-3d.ts';
import { CLE_QUALITE_AUTO, CLE_REGLAGE_QUALITE, type ReglageQualite } from './qualite-3d.ts';

interface MoteurFactice {
  readonly toile: HTMLCanvasElement;
  readonly options: unknown;
  readonly shadowMap: { enabled: boolean; type: number; autoUpdate: boolean; needsUpdate: boolean };
  outputColorSpace: string;
  toneMapping: number;
  toneMappingExposure: number;
  ratio: number;
  images: number;
  ombresRefaites: number;
  libere: boolean;
  contexteRendu: boolean;
}

const bancs = vi.hoisted(() => ({ moteurs: [] as unknown[], racines: new Map<HTMLCanvasElement, () => string>() }));
const moteurs = (): MoteurFactice[] => bancs.moteurs as MoteurFactice[];

/** Le moteur WebGL factice : ses réglages de départ sont ceux de three, il compte les images et les cartes d'ombres refaites. */
function moteurFactice(toile: HTMLCanvasElement, options: unknown): MoteurFactice {
  const m = {
    toile,
    options,
    domElement: toile,
    shadowMap: { enabled: false, type: PCFShadowMap, autoUpdate: true, needsUpdate: false },
    outputColorSpace: '',
    toneMapping: 0,
    toneMappingExposure: 1,
    ratio: 1,
    images: 0,
    ombresRefaites: 0,
    libere: false,
    contexteRendu: false,
    setPixelRatio: (r: number) => {
      m.ratio = r;
    },
    getPixelRatio: () => m.ratio,
    setSize: () => undefined,
    setClearColor: () => undefined,
    render: () => {
      m.images += 1;
      if (m.shadowMap.enabled && (m.shadowMap.autoUpdate || m.shadowMap.needsUpdate)) m.ombresRefaites += 1;
      m.shadowMap.needsUpdate = false;
    },
    dispose: () => {
      m.libere = true;
    },
    forceContextLoss: () => {
      m.contexteRendu = true;
    },
    xr: { enabled: false, addEventListener: () => undefined, removeEventListener: () => undefined, setAnimationLoop: () => undefined },
  };
  return m;
}

vi.mock('@react-three/fiber', async (importOriginal) => {
  const fiber = await importOriginal<typeof import('@react-three/fiber')>();
  return {
    ...fiber,
    createRoot: (toile: HTMLCanvasElement) => {
      const racine = fiber.createRoot(toile);
      const configurer = racine.configure.bind(racine);
      // Aussi la configuration que fiber fait de lui-même (sans aucun réglage) si on lui rend une scène trop tôt.
      racine.configure = (props = {}) =>
        configurer({
          ...props,
          gl: (() => {
            const m = moteurFactice(toile, props.gl);
            bancs.moteurs.push(m);
            return m;
          }) as never,
        });
      const rendre = racine.render.bind(racine);
      racine.render = (enfants) => {
        const magasin = rendre(enfants);
        bancs.racines.set(toile, () => magasin.getState().frameloop);
        return magasin;
      };
      return racine;
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Les tailles à annoncer : le navigateur le fait après le rendu, jamais pendant. */
let annonces: (() => void)[] = [];
class ObservateurFactice {
  private actif = true;
  private readonly rappel: () => void;
  constructor(rappel: () => void) {
    this.rappel = rappel;
  }
  observe(): void {
    annonces.push(() => {
      if (this.actif) this.rappel();
    });
  }
  disconnect(): void {
    this.actif = false;
  }
}

let qualite: Qualite3d;
const noter = (q: Qualite3d): void => {
  qualite = q;
};
let echecs = 0;
const surEchec = (): void => {
  echecs += 1;
};
const surImage = (): void => undefined;

function Vue() {
  const q = useQualite3d(false);
  useLayoutEffect(() => {
    noter(q);
  });
  const toileRef = useRef<HTMLCanvasElement>(null);
  const { racine, configuree, cle, imageDessinee } = useToile3d(toileRef, 40, q, surEchec);
  useLayoutEffect(() => {
    if (!configuree) return;
    const r = racine.current;
    if (r === null) return;
    flushSync(() =>
      r.render(
        <RenduToile
          surImage={(etat) => {
            imageDessinee(etat);
            surImage();
          }}
          qualite={q.qualite}
          allege={q.allege}
        />,
      ),
    );
  });
  return (
    <div>
      <div />
      <canvas key={cle} ref={toileRef} />
    </div>
  );
}

let racine: Root | null = null;
let hote: HTMLDivElement;

/** Le temps passe : tailles annoncées, promesses tenues, images demandées dessinées. */
async function laisserFaire(ms = 100): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await act(async () => {
      const dues = annonces;
      annonces = [];
      for (const d of dues) d();
      await new Promise((fin) => setTimeout(fin, ms / 3));
    });
  }
}

async function ouvrir(reglage: ReglageQualite): Promise<void> {
  localStorage.setItem(CLE_REGLAGE_QUALITE, reglage);
  hote = document.createElement('div');
  document.body.append(hote);
  const r = createRoot(hote);
  racine = r;
  act(() => {
    r.render(<Vue />);
  });
  await laisserFaire();
}

async function fermer(): Promise<void> {
  const r = racine;
  racine = null;
  if (r === null) return;
  act(() => {
    r.unmount();
  });
  await laisserFaire();
  hote.remove();
}

async function choisir(r: ReglageQualite): Promise<void> {
  act(() => {
    qualite.choisir(r);
  });
  await laisserFaire();
}

/** Le moteur de la toile à l'écran. */
function moteurAffiche(): MoteurFactice {
  const toile = hote.querySelector('canvas:not([data-testid="image-figee-3d"])');
  const m = moteurs().filter((x) => x.toile === toile);
  expect(m.length, 'un seul moteur pour la toile à l’écran').toBe(1);
  const [seul] = m;
  if (seul === undefined) throw new Error('toile sans moteur');
  return seul;
}

function reglages() {
  const m = moteurAffiche();
  return {
    contexte: m.options,
    espace: m.outputColorSpace,
    ton: m.toneMapping,
    exposition: m.toneMappingExposure,
    ombres: m.shadowMap.enabled,
    typeOmbres: m.shadowMap.type,
    ombresAChaqueImage: m.shadowMap.autoUpdate,
    definition: m.ratio,
    boucle: bancs.racines.get(m.toile)?.(),
  };
}

beforeEach(() => {
  bancs.moteurs.length = 0;
  bancs.racines.clear();
  annonces = [];
  echecs = 0;
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', ObservateurFactice);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
});

afterEach(async () => {
  await fermer();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(echecs).toBe(0);
});

async function reglagesDOuverture(q: 'belle' | 'champ') {
  await ouvrir(q);
  const r = reglages();
  await fermer();
  return r;
}

describe('T136 : ouverture directe', () => {
  it.each(['belle', 'champ'] as const)('« %s » : sRGB, ton neutre, exposition réglée, ombres refaites à la demande seulement', async (q) => {
    await ouvrir(q);
    expect(reglages()).toMatchObject({ espace: SRGBColorSpace, ton: NeutralToneMapping, exposition: 1.12, ombresAChaqueImage: false, boucle: 'demand' });
    expect(reglages().ton).not.toBe(ACESFilmicToneMapping);
    expect(reglages().contexte).toMatchObject({ antialias: q === 'belle', alpha: true, powerPreference: 'high-performance' });
  });
});

describe('T136 : changer de qualité dans la vue', () => {
  it.each([
    ['champ', 'belle'],
    ['belle', 'champ'],
  ] as const)('de « %s » à « %s » : les réglages du moteur sont ceux d’une ouverture directe', async (avant, apres) => {
    const attendus = await reglagesDOuverture(apres);
    await ouvrir(avant);
    await choisir(apres);
    expect(reglages()).toEqual(attendus);
  });

  it.each([
    ['champ', 'belle'],
    ['belle', 'champ'],
  ] as const)('de « %s » à « %s » : au repos, aucune image ni carte d’ombres refaite', async (avant, apres) => {
    await ouvrir(avant);
    await choisir(apres);
    const m = moteurAffiche();
    expect(m.images, 'la nouvelle toile est dessinée').toBeGreaterThan(0);
    const { images, ombresRefaites } = m;
    await laisserFaire(300);
    expect(m.images).toBe(images);
    expect(m.ombresRefaites).toBe(ombresRefaites);
    expect(m.shadowMap.autoUpdate).toBe(false);
  });

  it('l’ancienne toile est retirée et son moteur libéré, sans image figée qui reste', async () => {
    await ouvrir('champ');
    const ancien = moteurAffiche();
    await choisir('belle');
    expect(ancien.toile.isConnected).toBe(false);
    expect(ancien.libere).toBe(true);
    expect(ancien.contexteRendu).toBe(true);
    expect(hote.querySelectorAll('canvas')).toHaveLength(1);
    expect(moteurs().filter((m) => !m.libere)).toEqual([moteurAffiche()]);
  });

  it('bascule automatique (téléphone trop lent) : les réglages d’une ouverture en « Champ »', async () => {
    const attendus = await reglagesDOuverture('champ');
    localStorage.setItem(CLE_QUALITE_AUTO, 'belle');
    await ouvrir('auto');
    expect(qualite.qualite).toBe('belle');
    act(() => {
      qualite.replier();
    });
    await laisserFaire();
    expect(qualite.qualite).toBe('champ');
    expect(reglages()).toEqual(attendus);
  });
});
