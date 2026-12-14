// @vitest-environment happy-dom
/**
 * T95 relecture (point 5) : un plan de 330 zones de 200 points ne recalcule NI le refus NI le dessin quand on tape dans le champ
 * « Orientation du plan (°) » (useMemo). Observé par les appels au cœur : refusDeLAppli, zonesEnConflit, zonesSansContour (le refus) et
 * centreDuPlan (le dessin) ne sont plus appelés après la lecture du fichier, quelle que soit la saisie.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, toucher, unTour, remplir } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';

const appels = vi.hoisted(() => ({ refus: 0, conflits: 0, sansContour: 0, centre: 0 }));
vi.mock('@planif/core/placement', async (original) => {
  const m = await original<typeof import('@planif/core/placement')>();
  return {
    ...m,
    refusDeLAppli: (...a: Parameters<typeof m.refusDeLAppli>) => {
      appels.refus++;
      return m.refusDeLAppli(...a);
    },
    zonesEnConflit: (...a: Parameters<typeof m.zonesEnConflit>) => {
      appels.conflits++;
      return m.zonesEnConflit(...a);
    },
    zonesSansContour: (...a: Parameters<typeof m.zonesSansContour>) => {
      appels.sansContour++;
      return m.zonesSansContour(...a);
    },
    centreDuPlan: (...a: Parameters<typeof m.centreDuPlan>) => {
      appels.centre++;
      return m.centreDuPlan(...a);
    },
  };
});

const CHEMIN = './index.ts';
let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

let conteneur: HTMLDivElement;
let racine: Root;
let base: BaseMemoire | null = null;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base?.fermer();
  base = null;
});
const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);

/** 330 zones de 200 points entiers (cercles de 80 m de rayon, tous les 200 m), sur une grille de 20 × 17. */
function grosPlan(): string {
  const zones = Array.from({ length: 330 }, (_x, i) => {
    const [cx, cy] = [-1900 + (i % 20) * 200, -1600 + Math.floor(i / 20) * 200];
    const contour = Array.from({ length: 200 }, (_y, k) => {
      const a = (k / 200) * 2 * Math.PI;
      return `[${String(Math.round(cx + 80 * Math.cos(a)))},${String(Math.round(cy + 80 * Math.sin(a)))}]`;
    });
    return `{"ref":"z${String(i)}","nom":"Zone ${String(i)}","typeAbri":"plein_champ","contour":[${contour.join(',')}]}`;
  });
  return `{"format":"planifications/plan","version":1,"nom":"Gros plan","batiments":[],"zones":[${zones.join(',')}],"planches":[]}`;
}

describe('T95 relecture : taper dans l’orientation ne refait ni le refus ni le dessin', () => {
  it('330 zones de 200 points : aucun appel au refus ni au dessin pendant la saisie', async () => {
    const b = creerBaseMemoire(SCHEMA_LOCAL);
    base = b;
    await ecrireFermePlacement(b, { origine: true });
    const porte: PorteDonnees = creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date('2026-10-30T08:00:00.000Z') });
    const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true };
    await act(async () => {
      racine.render(createElement(m.EditeurPlacement, proprietes));
      await Promise.resolve();
    });
    await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
    await deverrouiller();
    await toucher(bouton(B.ajouter));
    await toucher(bouton(BI.importer));
    await attendre(() => un(TI.fiche) !== null, 'fiche');
    const entree = un(TI.fichier);
    if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
    const fichier = new File([grosPlan()], 'plan.json', { type: 'application/json' });
    await act(async () => {
      Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
      entree.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await attendre(() => un(TI.dessin) !== null || un(TI.erreurs) !== null, 'plan lu', 600);
    expect(un(TI.dessin), 'aperçu affiché').not.toBeNull();
    await unTour();
    const avant = { ...appels };
    expect(avant.refus, 'le refus a été calculé une fois au moins').toBeGreaterThan(0);
    expect(avant.centre, 'le dessin a été calculé une fois au moins').toBeGreaterThan(0);
    const orientation = champ(CI.orientation, un(TI.fiche) ?? document.body);
    for (const valeur of ['1', '12', '123', '45']) await remplir(orientation, valeur);
    expect(appels).toEqual(avant);
  });
});
