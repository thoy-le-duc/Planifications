// @vitest-environment happy-dom
/**
 * T131, point 1 — au téléphone, ouvrir « À prévoir » cadre les planches marquées dans la partie
 * visible, au-dessus du panneau. Au bureau et à pied, la caméra ne bouge pas.
 *
 * Exemple chiffré : toile de 393 × 780 px, panneau dont le haut est à 330 px, bouton du haut
 * jusqu'à 60 px. Trois planches de 30 m, éloignées de 60 m. Après le vol, les quatre coins de
 * chacune tombent dans 0…393 × 60…330.
 */
import { act, createElement } from 'react';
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
const plan = { saison: { id: 'sa', nom: '2027' }, semaines: [{ lundi: '2027-04-05', libelle: 'S14' }] } as unknown as Plan;

function telephone(oui: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: oui && q.includes('max-width'), addEventListener: () => undefined, removeEventListener: () => undefined }));
}

const rect = (x: number, y: number, width: number, height: number): DOMRect => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) });

async function ouvrir(aPied = false): Promise<{ vols: ((depart: Pose) => Pose)[]; fermer: () => void }> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  for (const [table, lignes] of Object.entries(TABLES)) {
    const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table as NomTableLocale])];
    await base.writeTransaction(async (tx) => {
      for (const l of lignes) await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
    });
  }
  const porte: PorteDonnees = creerPorte(base, { utilisateurId: 'u1' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  const toile = document.createElement('canvas');
  if (aPied) toile.dataset.aPied = 'oui';
  toile.getBoundingClientRect = () => rect(0, 0, LARGEUR, HAUTEUR);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'SECTION' ? rect(0, HAUT_PANNEAU, LARGEUR, 390) : rect(0, 0, 0, 0);
  });
  const vols: ((depart: Pose) => Pose)[] = [];
  const conteneur = document.createElement('div');
  const racine = createRoot(conteneur);
  await act(async () => {
    racine.render(
      createElement(Temps3d, {
        porte, fermeId: FERME, plan, semaine: 0, surSemaine: () => undefined, saisons: [], surVoirSaison: () => undefined,
        volumes, champDegres: CHAMP, toileRef: { current: toile }, piloteRef: { current: (g: (depart: Pose) => Pose) => vols.push(g) },
        forme: () => new BoxGeometry(), surMarquage: () => undefined,
      }),
    );
    await Promise.resolve();
  });
  await act(async () => {
    conteneur.querySelector<HTMLButtonElement>('[data-testid="ouvrir-a-prevoir"]')?.click();
    await Promise.resolve();
  });
  await vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve();
    });
    expect(toile.dataset.planchesMarquees).toBe('3');
  });
  return {
    vols,
    fermer: () => {
      act(() => {
        racine.unmount();
      });
      base.fermer();
    },
  };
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
    const { vols, fermer } = await ouvrir(true);
    expect(vols).toHaveLength(0);
    fermer();
  });
});
