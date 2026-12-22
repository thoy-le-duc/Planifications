// @vitest-environment happy-dom
/**
 * Tests d'acceptation T111, règle 4 : poser, déplacer, retirer un arbre et tracer une surface dans l'éditeur, plan verrouillé
 * respecté, rien d'une autre ferme. Rendu réel (happy-dom), base mémoire, vraie porte. Contrat : ./test/contrat-arbres.ts.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, liste, remplir, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_ARBRES as BA, CHAMPS_ARBRES as CA, TESTID_ARBRES as TA } from './test/contrat-arbres.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-22T08:00:00.000Z');
const AUTRE = '0192f0c1-1112-7000-8000-0000000000b2';
const ARBRE = '0192f0c1-1112-7000-8000-0000000000c1';
const VOISIN = '0192f0c1-1112-7000-8000-0000000000c2';
const BASSIN = '0192f0c1-1112-7000-8000-0000000000d1';
const BASSIN_VOISIN = '0192f0c1-1112-7000-8000-0000000000d2';
const CONTOUR = [{ x: 0, y: -20 }, { x: 10, y: -20 }, { x: 10, y: -10 }];

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

interface Changement {
  readonly sorte: string;
  readonly id?: string;
  readonly valeurs?: Record<string, unknown>;
}
let base: BaseMemoire;
let placements: (readonly Changement[])[];
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  placements = [];
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const nombre = (el: Element | null | undefined, a: string): number => Number(el?.getAttribute(a));
const arbres = (): Record<string, unknown>[] => base.lireDirect('SELECT * FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]);
const surfaces = (): Record<string, unknown>[] => base.lireDirect('SELECT * FROM surface_plan WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]);
const aBouton = (nom: string): boolean => [...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent).trim() === nom);

async function ouvrir(o: { role?: 'equipier'; verrouille?: boolean } = {}): Promise<void> {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true, ...(o.role === undefined ? {} : { role: o.role }) });
  base.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'Ferme B', 'Europe/Paris', NULL, NULL, '{"longueur":"m","masse":"kg"}')`, [AUTRE]);
  for (const [a, f, x] of [[ARBRE, FERME, 5], [VOISIN, AUTRE, 9]] as const) {
    base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, ?, -5, 3, 7, 'noyer', 'Rangée A', NULL)`, [a, f, x]);
  }
  for (const [s, f, nom] of [[BASSIN, FERME, 'Bassin d’essai'], [BASSIN_VOISIN, AUTRE, 'Bassin voisin']] as const) {
    base.recevoir(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour, supprime_le) VALUES (?, ?, 'bassin', ?, ?, NULL)`, [s, f, nom, JSON.stringify(CONTOUR)]);
  }
  const reelle = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const porte: PorteDonnees = {
    ...reelle,
    placer: (c) => {
      placements.push(structuredClone(c) as readonly Changement[]);
      return reelle.placer(c);
    },
  };
  const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  if (o.verrouille !== true) await deverrouiller();
}

async function pointeur(el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }));
    await Promise.resolve();
  });
  await unTour();
}
async function toucherPlan(x: number, y: number): Promise<void> {
  const plan = un(T.plan);
  if (plan === null) throw new Error('plan-placement absent');
  await pointeur(plan, 'pointerdown', x, y);
  await pointeur(plan, 'pointerup', x, y);
  await act(async () => {
    plan.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
    await Promise.resolve();
  });
  await unTour();
}
async function selectionner(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus();
    el.dispatchEvent(new FocusEvent('focus'));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
async function touche(el: Element, key: string, shiftKey = false): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key, shiftKey, bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  await unTour();
}
const arbreAffiche = (id: string = ARBRE): HTMLElement => {
  const e = tous(TA.arbre).find((a) => a.getAttribute('data-id') === id);
  expect(e, 'arbre affiché').toBeDefined();
  if (e === undefined) throw new Error('arbre absent');
  return e;
};
async function enregistrer(): Promise<void> {
  await toucher(bouton('Enregistrer'));
  await unTour();
}
async function annuler(): Promise<void> {
  await attendre(() => un(T.annuler) !== null, 'bouton Annuler');
  const a = un(T.annuler);
  if (a !== null) await toucher(a);
}
async function ajouter(quoi: string): Promise<void> {
  await toucher(bouton('Ajouter'));
  await toucher(bouton(quoi));
}

describe('T111 : arbres et surfaces affichés, ceux de la ferme seulement', () => {
  it.each([
    ['gérant', {}],
    ['équipier', { role: 'equipier' as const }],
  ])('%s : position, couronne, hauteur, sorte ; rien de la ferme voisine', async (_c, o) => {
    await ouvrir(o);
    await attendre(() => tous(TA.arbre).length > 0, 'arbre');
    expect(tous(TA.arbre).map((a) => a.getAttribute('data-id'))).toEqual([ARBRE]);
    const a = arbreAffiche();
    expect([nombre(a, 'data-x'), nombre(a, 'data-y'), nombre(a, 'data-rayon'), nombre(a, 'data-hauteur'), a.getAttribute('data-sorte')]).toEqual([5, -5, 3, 7, 'noyer']);
    expect(tous(TA.surface).map((s) => [s.getAttribute('data-id'), s.getAttribute('data-genre'), s.getAttribute('data-points')])).toEqual([[BASSIN, 'bassin', '3']]);
    expect(tous(TA.surface)[0]?.getAttribute('aria-label')).toContain('Bassin d’essai');
    expect(document.body.textContent).not.toContain('Bassin voisin');
  });

  it.each([
    ['plan verrouillé', { verrouille: true }],
    ['équipier', { role: 'equipier' as const }],
  ])('%s : ni pose, ni retrait, ni déplacement', async (_c, o) => {
    await ouvrir(o);
    await attendre(() => tous(TA.arbre).length === 1, 'arbre');
    expect(aBouton('Ajouter')).toBe(false);
    expect(aBouton(BA.ajouterArbre)).toBe(false);
    await selectionner(arbreAffiche());
    await touche(arbreAffiche(), 'ArrowRight', true);
    expect(nombre(arbreAffiche(), 'data-x')).toBe(5);
    expect(aBouton(BA.retirerArbre)).toBe(false);
    expect(placements).toEqual([]);
  });
});

describe('T111 : poser, déplacer, retirer un arbre', () => {
  it('« Ajouter » → « Arbre » : un tap le met au brouillon (sorte, couronne, hauteur), « Enregistrer » l’écrit, « Annuler » le défait', async () => {
    await ouvrir();
    await ajouter(BA.ajouterArbre);
    await attendre(() => un(TA.pose) !== null, 'panneau de pose');
    expect(liste(CA.sorte).value).toBe('feuillu');
    expect([...liste(CA.sorte).options].map((o) => o.value)).toEqual(['feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste']);
    await remplir(liste(CA.sorte), 'fruitier');
    await remplir(champ(CA.rayon), '2.5');
    await remplir(champ(CA.hauteur), '4');
    await toucherPlan(400, 400);
    await attendre(() => tous(TA.arbre).length === 2, 'arbre au brouillon');
    expect(placements, 'rien n’est écrit avant « Enregistrer »').toEqual([]);
    expect(arbres()).toHaveLength(1);
    await enregistrer();
    await attendre(() => arbres().length === 2, 'arbre écrit');
    expect(placements).toHaveLength(1);
    expect(placements[0]?.map((c) => c.sorte)).toEqual(['arbre']);
    expect(arbres().find((a) => a.id !== ARBRE)).toMatchObject({ ferme_id: FERME, sorte: 'fruitier', rayon_m: 2.5, hauteur_m: 4 });
    await annuler();
    await attendre(() => arbres().length === 1, 'pose annulée');
  });

  it('déplacer au clavier puis au glissé : écrit à « Enregistrer » seulement, annulable', async () => {
    await ouvrir();
    await attendre(() => tous(TA.arbre).length === 1, 'arbre');
    await selectionner(arbreAffiche());
    await touche(arbreAffiche(), 'ArrowRight', true);
    expect(nombre(arbreAffiche(), 'data-x')).toBeCloseTo(6, 2);
    // 100 px vers l'est au zoom 19 : 21,48 m.
    await pointeur(arbreAffiche(), 'pointerdown', 300, 300);
    await pointeur(arbreAffiche(), 'pointermove', 350, 300);
    await pointeur(arbreAffiche(), 'pointermove', 400, 300);
    await pointeur(arbreAffiche(), 'pointerup', 400, 300);
    expect(Math.abs(nombre(arbreAffiche(), 'data-x') - 27.48)).toBeLessThan(0.1);
    expect(placements).toEqual([]);
    await enregistrer();
    await attendre(() => Number(arbres()[0]?.x_m) > 27, 'arbre déplacé');
    await annuler();
    await attendre(() => Number(arbres()[0]?.x_m) === 5, 'arbre remis');
    expect(arbres()[0]).toMatchObject({ y_m: -5, rayon_m: 3, hauteur_m: 7, groupe: 'Rangée A' });
  });

  it('« Retirer cet arbre » : suppression douce à « Enregistrer », rétablie par « Annuler »', async () => {
    await ouvrir();
    await attendre(() => tous(TA.arbre).length === 1, 'arbre');
    await selectionner(arbreAffiche());
    await toucher(bouton(BA.retirerArbre));
    expect(arbres(), 'rien d’écrit avant « Enregistrer »').toHaveLength(1);
    await enregistrer();
    await attendre(() => arbres().length === 0, 'arbre retiré');
    expect(base.lireDirect('SELECT supprime_le FROM arbre WHERE id = ?', [ARBRE])).toEqual([{ supprime_le: MAINTENANT.toISOString() }]);
    await annuler();
    await attendre(() => arbres().length === 1, 'arbre rétabli');
  });
});

describe('T111 : tracer et retirer une surface', () => {
  it('« Ajouter » → « Bassin ou cour » : genre, nom, trois points, « Terminer le contour », « Enregistrer », « Annuler »', async () => {
    await ouvrir();
    await ajouter(BA.ajouterSurface);
    await attendre(() => un(TA.surfaceEdition) !== null, 'panneau de la surface');
    await remplir(liste(CA.genre), 'cour');
    await remplir(champ(CA.nom), 'Cour d’essai');
    await toucherPlan(300, 400);
    await toucherPlan(400, 400);
    await toucherPlan(400, 300);
    await toucher(bouton(BA.terminer));
    expect(placements).toEqual([]);
    await enregistrer();
    await attendre(() => surfaces().length === 2, 'cour écrite');
    const cour = surfaces().find((s) => s.id !== BASSIN);
    expect(cour).toMatchObject({ ferme_id: FERME, genre: 'cour', nom: 'Cour d’essai' });
    expect(JSON.parse(String(cour?.contour))).toHaveLength(3);
    expect(base.lireDirect('SELECT count(*) AS n FROM zone WHERE ferme_id = ?', [FERME]), 'une surface n’est pas une zone de culture').toEqual([{ n: 2 }]);
    await annuler();
    await attendre(() => surfaces().length === 1, 'cour annulée');
  });

  it('« Retirer cette surface » puis « Enregistrer »', async () => {
    await ouvrir();
    await attendre(() => tous(TA.surface).length === 1, 'bassin');
    const s = tous(TA.surface)[0];
    if (s === undefined) return;
    await selectionner(s);
    await toucher(bouton(BA.retirerSurface));
    await enregistrer();
    await attendre(() => surfaces().length === 0, 'bassin retiré');
  });
});
