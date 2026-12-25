// @vitest-environment happy-dom
/**
 * T131, point 1 — au téléphone, ouvrir « À prévoir » cadre les planches marquées dans la partie
 * visible, au-dessus du panneau. Au bureau et à pied, la caméra ne bouge pas.
 *
 * Exemple chiffré : toile de 393 × 780 px, panneau dont le haut est à 330 px, bouton du haut
 * jusqu'à 60 px. Trois planches de 30 m, éloignées de 60 m. Après le vol, les quatre coins de
 * chacune tombent dans 0…393 × 60…330.
 */
import { act, createElement, Fragment, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BoxGeometry } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type NomTableLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import type { Plan } from '../plan/calculs.ts';
import type { Pose } from './cadrage.ts';
import type { VolumeFiltre } from './scene.ts';
import { Temps3d } from './Temps3d.tsx';
import { projeter, versPixel } from './test/projection.ts';

const FERME = '0192f0c1-aaaa-7000-8000-000000000001';
const LARGEUR = 393;
const HAUTEUR = 780;
const HAUT_PANNEAU = 330;
const HAUT_BOUTONS = 60;
const CHAMP = 40;
const PLANCHES = [
  { id: 'p1', x: -20, z: -30 },
  { id: 'p2', x: 0, z: 0 },
  { id: 'p3', x: 20, z: 30 },
] as const;

const parametres = { mode: 'plant_achete', densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 }, margeSecurite: 10 };
type Ligne = Readonly<Record<string, string | number | null>>;
const TABLES: Readonly<Record<string, readonly Ligne[]>> = {
  espece: [{ id: 'e1', ferme_id: FERME, nom: 'Chou' }],
  emplacement: PLANCHES.map((p) => ({ id: p.id, ferme_id: FERME, code: p.id.toUpperCase(), sorte: 'planche' })),
  serie: [{ id: 's1', ferme_id: FERME, espece_id: 'e1', variete_id: null, parametres: JSON.stringify(parametres), prevu_semis_pepiniere: null, prevu_mise_en_place: '2027-04-06', statut: 'prevue' }],
  occupation: PLANCHES.map((p) => ({ id: `o-${p.id}`, ferme_id: FERME, emplacement_id: p.id, serie_id: 's1', longueur_m: 30 })),
};

const volumes = PLANCHES.map((p) => ({ ...p, longueur: 30, largeur: 1.2, angle: 0, hauteur: 0.3, hauteurRendue: 0.3 }) as unknown as VolumeFiltre);
/** Deux semaines : une d'avril, une de mai. */
const plan2 = { saison: { id: 'sa', nom: '2027' }, semaines: [{ lundi: '2027-04-05', libelle: 'S14' }, { lundi: '2027-05-10', libelle: 'S19' }] } as unknown as Plan;

function telephone(oui: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: oui && q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
}

const rect = (x: number, y: number, width: number, height: number): DOMRect => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) });

interface Ouvert {
  readonly vols: ((depart: Pose) => Pose)[];
  readonly toile: HTMLCanvasElement;
  readonly toucher: (testid: string) => Promise<void>;
  readonly changerDeMois: (semaine: number) => Promise<void>;
  /**
   * T177 : un nouveau rendu de l'écran, hors `act`, et le doigt qui tape avant que React ait passé
   * les effets de ce rendu : au téléphone lent, la scène se redessine encore quand on touche le bouton.
   */
  readonly toucherPendantUnRendu: (testid: string) => Promise<void>;
  readonly fermer: () => void;
}

/** La lecture de la base attend `lecture` : de quoi fermer le panneau avant qu'elle finisse. */
async function monter({ aPied = false, hauteurPanneau = 390, lecture }: { aPied?: boolean; hauteurPanneau?: number; lecture?: (mois: number) => Promise<void> } = {}): Promise<Ouvert> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  for (const [table, lignes] of Object.entries(TABLES)) {
    const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table as NomTableLocale])];
    await base.writeTransaction(async (tx) => {
      for (const l of lignes) await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
    });
  }
  const reelle: PorteDonnees = creerPorte(base, { utilisateurId: 'u1' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  let lectures = 0;
  const porte: PorteDonnees =
    lecture === undefined
      ? reelle
      : new Proxy(reelle, {
          get(cible, cle) {
            const valeur: unknown = Reflect.get(cible, cle);
            if (typeof valeur !== 'function') return valeur;
            return async (...args: unknown[]) => {
              lectures += 1;
              await lecture(lectures);
              return (valeur as (...a: unknown[]) => unknown).apply(cible, args);
            };
          },
        });
  const toile = document.createElement('canvas');
  if (aPied) toile.dataset.aPied = 'oui';
  toile.getBoundingClientRect = () => rect(0, 0, LARGEUR, HAUTEUR);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // Panneau masqué (`display: none`) : un rectangle nul, comme au navigateur.
    return this.tagName === 'SECTION' && hauteurPanneau > 0 ? rect(0, HAUT_PANNEAU, LARGEUR, hauteurPanneau) : rect(0, 0, 0, 0);
  });
  const vols: ((depart: Pose) => Pose)[] = [];
  const conteneur = document.createElement('div');
  const racine = createRoot(conteneur);
  let aTaper: string | null = null;
  /** Posé après l'écran : son effet de mise en page passe au milieu du rendu, avant les effets différés de l'écran. */
  function Doigt(): null {
    useLayoutEffect(() => {
      const testid = aTaper;
      aTaper = null;
      if (testid !== null) conteneur.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`)?.click();
    });
    return null;
  }
  const ecran = (semaine: number) =>
    createElement(
      Fragment,
      null,
      createElement(Temps3d, {
        porte, fermeId: FERME, plan: plan2, semaine, surSemaine: () => undefined, saisons: [], surVoirSaison: () => undefined,
        volumes, champDegres: CHAMP, toileRef: { current: toile }, piloteRef: { current: (g: (depart: Pose) => Pose) => vols.push(g) },
        forme: () => new BoxGeometry(), surMarquage: () => undefined,
      }),
      createElement(Doigt),
    );
  const rendre = async (semaine: number): Promise<void> => {
    await act(async () => {
      racine.render(ecran(semaine));
      await Promise.resolve();
    });
  };
  await rendre(0);
  return {
    vols,
    toile,
    changerDeMois: rendre,
    toucherPendantUnRendu: async (testid) => {
      const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      global.IS_REACT_ACT_ENVIRONMENT = false;
      aTaper = testid;
      racine.render(ecran(0));
      await vi.waitFor(() => {
        expect(aTaper).toBeNull();
      });
      global.IS_REACT_ACT_ENVIRONMENT = true;
    },
    toucher: async (testid) => {
      await act(async () => {
        conteneur.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`)?.click();
        await Promise.resolve();
      });
    },
    fermer: () => {
      act(() => {
        racine.unmount();
      });
      base.fermer();
    },
  };
}

const marquees = (o: Ouvert, n: string): Promise<void> =>
  vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve();
    });
    expect(o.toile.dataset.planchesMarquees).toBe(n);
  });

async function ouvrir(options: Parameters<typeof monter>[0] = {}): Promise<Ouvert> {
  const o = await monter(options);
  await o.toucher('ouvrir-a-prevoir');
  await marquees(o, '3');
  return o;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('T131 : ouvrir « À prévoir » cadre les planches marquées', () => {
  it('au téléphone : un vol, et les planches tiennent entre le haut et le panneau', async () => {
    telephone(true);
    const { vols, fermer } = await ouvrir();
    expect(vols).toHaveLength(1);
    const pose = vols[0]?.({ position: { x: 100, y: 100, z: 100 }, cible: { x: 0, y: 0, z: 0 } });
    expect(pose).toBeDefined();
    if (pose === undefined) return;
    for (const v of volumes) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const px = versPixel(projeter(pose, CHAMP, LARGEUR / HAUTEUR, { x: v.x + (sx * v.longueur) / 2, y: v.hauteurRendue, z: v.z + (sz * v.largeur) / 2 }), LARGEUR, HAUTEUR);
        expect(px.x, `${v.id} x`).toBeGreaterThanOrEqual(0);
        expect(px.x, `${v.id} x`).toBeLessThanOrEqual(LARGEUR);
        expect(px.y, `${v.id} y`).toBeGreaterThanOrEqual(HAUT_BOUTONS);
        expect(px.y, `${v.id} y`).toBeLessThanOrEqual(HAUT_PANNEAU);
      }
    }
    fermer();
  });

  it('au bureau : la caméra ne bouge pas', async () => {
    telephone(false);
    const { vols, fermer } = await ouvrir();
    expect(vols).toHaveLength(0);
    fermer();
  });

  it('à pied, au téléphone : la caméra ne bouge pas (on reste dans l’allée)', async () => {
    telephone(true);
    const { vols, fermer } = await ouvrir({ aPied: true });
    expect(vols).toHaveLength(0);
    fermer();
  });

  it('panneau sans hauteur (masqué par la fiche d’une planche) : aucun vol, les planches ne partent pas hors écran', async () => {
    telephone(true);
    const { vols, fermer } = await ouvrir({ hauteurPanneau: 0 });
    expect(vols).toHaveLength(0);
    fermer();
  });

  it('ouvrir « À prévoir » l’annonce aux fiches ouvertes, qui se ferment : le tap a un effet visible', async () => {
    telephone(true);
    const recu: unknown[] = [];
    const noter = (e: Event): void => {
      recu.push((e as CustomEvent).detail);
    };
    window.addEventListener('planif:fiche-3d', noter);
    const o = await ouvrir();
    expect(recu).toEqual(['prevoir']);
    await o.toucher('ouvrir-a-prevoir');
    expect(recu, 'rien à la fermeture').toEqual(['prevoir']);
    window.removeEventListener('planif:fiche-3d', noter);
    o.fermer();
  });

  it('panneau fermé (✕) avant la fin de la lecture : aucun vol ensuite, même de retour sur un mois déjà lu', async () => {
    telephone(true);
    // La première lecture (avril) passe ; celles d’après (mai) ne finissent jamais.
    let avril = true;
    const o = await ouvrir({ lecture: () => (avril ? Promise.resolve() : new Promise<void>(() => undefined)) });
    await o.toucher('ouvrir-a-prevoir');
    avril = false;
    await o.changerDeMois(1);
    await o.toucher('ouvrir-a-prevoir');
    await o.toucher('fermer-a-prevoir');
    const avant = o.vols.length;
    await o.changerDeMois(0);
    expect(o.vols.length, 'aucun vol panneau fermé').toBe(avant);
    o.fermer();
  });

  it('T177 : tapé pendant que l’écran se redessine (téléphone lent), le recadrage n’est pas perdu', async () => {
    telephone(true);
    const o = await monter();
    await o.toucherPendantUnRendu('ouvrir-a-prevoir');
    await marquees(o, '3');
    expect(o.vols).toHaveLength(1);
    o.fermer();
  });
});
