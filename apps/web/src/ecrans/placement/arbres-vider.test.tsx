// @vitest-environment happy-dom
/**
 * T111 (décision du chef, suite de T97) : « Vider le plan » retire aussi les arbres et les surfaces de la ferme ouverte, après confirmation, et
 * « Annuler » les rétablit. `comptes-retrait` porte data-arbres et data-surfaces, et son texte les annonce. Rien chez la ferme voisine.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, texte, toucher } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur } from './test/contrat.ts';
import { BOUTONS_RETRAIT as BR, TESTID_RETRAIT as TR } from './test/contrat-retrait.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-22T08:00:00.000Z');
const AUTRE = '0192f0c1-1114-7000-8000-0000000000b2';
const uuid = (n: number): string => `0192f0c1-1114-7000-8000-${n.toString(16).padStart(12, '0')}`;
const CONTOUR = JSON.stringify([{ x: 0, y: -20 }, { x: 10, y: -20 }, { x: 10, y: -10 }]);

let m: ModuleEditeur;
let base: BaseMemoire;
let conteneur: HTMLDivElement;
let racine: Root;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});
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
  base.fermer();
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const vivants = (table: 'arbre' | 'surface_plan', f: string = FERME): number => Number(base.lireDirect<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ferme_id = ? AND supprime_le IS NULL`, [f])[0]?.n);

it('« Vider le plan » annonce, retire puis rétablit 3 arbres et 2 surfaces ; la ferme voisine garde les siens', async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true });
  for (const [n, f] of [[1, FERME], [2, FERME], [3, FERME], [4, AUTRE]] as const) {
    base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, ?, -5, 3, 7, 'noyer', NULL, NULL)`, [uuid(n), f, n]);
  }
  for (const [n, f] of [[11, FERME], [12, FERME], [13, AUTRE]] as const) {
    base.recevoir(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour, supprime_le) VALUES (?, ?, 'bassin', ?, ?, NULL)`, [uuid(n), f, `Bassin ${String(n)}`, CONTOUR]);
  }
  const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true }));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  const vider = un(TR.vider);
  if (vider === null) throw new Error('vider-plan absent');
  await toucher(vider);
  await attendre(() => un(TR.comptes) !== null, 'confirmation du retrait');
  const c = un(TR.comptes);
  expect([c?.getAttribute('data-arbres'), c?.getAttribute('data-surfaces')]).toEqual(['3', '2']);
  expect(texte(c)).toContain('3 arbres, 2 bassins et cours');
  expect([vivants('arbre'), vivants('surface_plan')], 'rien d’écrit avant « Retirer »').toEqual([3, 2]);
  await toucher(bouton(BR.retirer, un(TR.confirmation) ?? document.body));
  await attendre(() => vivants('arbre') === 0 && vivants('surface_plan') === 0, 'décor retiré');
  expect([vivants('arbre', AUTRE), vivants('surface_plan', AUTRE)]).toEqual([1, 1]);
  await attendre(() => un(T.annuler) !== null, 'bouton Annuler');
  const annuler = un(T.annuler);
  if (annuler !== null) await toucher(annuler);
  await attendre(() => vivants('arbre') === 3 && vivants('surface_plan') === 2, 'décor rétabli');
});
