// @vitest-environment happy-dom
/**
 * Tests d'acceptation T133 (critères 1 et 2) : la nature d'un chemin dans l'éditeur de placement, sur le plan et à l'import.
 *
 * ── Contrat ──
 *   Tracé (`chemin-edition`) : liste « Nature du chemin » : route « Route goudronnée », chemin « Chemin de la ferme » (au départ),
 *   piste « Passage » ; écrite dans `valeurs.nature`.
 *   Chemin posé : le toucher (élément `chemin`) ouvre `chemin-fiche` (data-id) avec la même liste ; « Enregistrer » écrit
 *   { sorte: 'chemin', id, valeurs: { nature } } ; « Annuler » remet la valeur d'avant. En lecture seule : pas de liste.
 *   Plan : chaque `chemin` porte data-nature et la classe pl-chemin-<nature> ; une route a en plus `axe-chemin` (data-id, classe
 *   pl-chemin-axe, en pointillés) ; une piste est un trait fin (stroke-width ≤ 3).
 *   Import d'un plan préparé : les `chemins` du fichier sont écrits avec leur nature, posés comme le reste, annulables.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, liste, remplir, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_IMPORT as BI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-23T08:00:00.000Z');
const id = (n: number): string => `0192f0c1-1330-7000-8000-0000000000c${String(n)}`;
const AUTRE = '0192f0c1-1330-7000-8000-0000000000b2';
const NATURE = 'Nature du chemin';
let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

let base: BaseMemoire | null = null;
let placements: (readonly ChangementPlacement[])[];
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
  base?.fermer();
  base = null;
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const element = (testid: string, ident: string): Element | null => document.querySelector(`[data-testid="${testid}"][data-id="${ident}"]`);
function lire<R>(sql: string, p: readonly unknown[]): R[] {
  if (base === null) throw new Error('base fermée');
  return base.lireDirect<R>(sql, p);
}
const nature = (ident: string): unknown => lire<{ nature: unknown }>('SELECT nature FROM chemin WHERE id = ?', [ident])[0]?.nature;

async function ouvrir(o: { ordinateur?: boolean } = {}): Promise<void> {
  const b = creerBaseMemoire(SCHEMA_LOCAL);
  base = b;
  await ecrireFermePlacement(b, { origine: true });
  // La colonne n'existe pas encore avant le ticket : on écrit les chemins sans elle, puis on la remplit.
  for (const [n, x] of [[1, 0], [2, 10], [3, 20]] as const) {
    b.recevoir(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, supprime_le) VALUES (?, ?, ?, ?, 4, NULL)`, [id(n), FERME, `C${String(n)}`, JSON.stringify([{ x, y: 0 }, { x, y: 30 }])]);
  }
  for (const [n, v] of [[1, 'route'], [3, 'piste']] as const) {
    try {
      b.recevoir('UPDATE chemin SET nature = ? WHERE id = ?', [v, id(n)]);
    } catch {
      /* Avant le ticket : la colonne manque, les tests qui lisent la nature échouent. */
    }
  }
  b.recevoir(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, supprime_le) VALUES (?, ?, 'Voisin', '[{"x":0,"y":0},{"x":1,"y":1}]', 2, NULL)`, [id(9), AUTRE]);
  const reelle = creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const porte: PorteDonnees = {
    ...reelle,
    placer: (c) => {
      placements.push(structuredClone(c));
      return reelle.placer(c);
    },
  };
  const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: o.ordinateur ?? true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  await attendre(() => tous('chemin').length === 3, 'les trois chemins de la ferme');
}

async function frapper(el: Element | null, x = 300, y = 400): Promise<void> {
  expect(el, 'élément à toucher').not.toBeNull();
  if (el === null) return;
  await act(async () => {
    const o = { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', o));
    el.dispatchEvent(new MouseEvent('click', o));
    await Promise.resolve();
  });
  await unTour();
}
const options = (s: HTMLSelectElement): [string, string][] => [...s.options].map((o) => [o.value, o.textContent.trim()]);
const OPTIONS: [string, string][] = [['route', 'Route goudronnée'], ['chemin', 'Chemin de la ferme'], ['piste', 'Passage']];

async function annuler(): Promise<void> {
  await attendre(() => un(T.annuler) !== null, '« Annuler »');
  const a = un(T.annuler);
  if (a !== null) await toucher(a);
}

describe('T133 : le plan de l’éditeur', () => {
  it('route avec son axe en pointillés, chemin, piste en trait fin ; rien de la ferme voisine', async () => {
    await ouvrir();
    const vus = [1, 2, 3].map((n) => element('chemin', id(n)));
    expect(vus.map((e) => e?.getAttribute('data-nature'))).toEqual(['route', 'chemin', 'piste']);
    expect(vus.map((e) => e?.classList.contains(`pl-chemin-${e.getAttribute('data-nature') ?? ''}`))).toEqual([true, true, true]);
    expect(tous('axe-chemin').map((e) => e.getAttribute('data-id'))).toEqual([id(1)]);
    expect(tous('axe-chemin')[0]?.classList.contains('pl-chemin-axe')).toBe(true);
    expect(Number(vus[2]?.getAttribute('stroke-width'))).toBeLessThanOrEqual(3);
    expect(element('chemin', id(9))).toBeNull();
  });

  it('les trois styles sont différents et l’axe est en pointillés', () => {
    const css = readFileSync(join(import.meta.dirname, 'placement.css'), 'utf8');
    const regle = (classe: string): string => new RegExp(`\\.${classe}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    const traits = ['route', 'chemin', 'piste'].map((n) => /stroke:\s*([^;]+);/.exec(regle(`pl-chemin-${n}`))?.[1]?.trim());
    expect(traits.every((t) => t !== undefined), 'un `stroke` par nature').toBe(true);
    expect(new Set(traits).size).toBe(3);
    expect(regle('pl-chemin-axe')).toMatch(/stroke-dasharray:/);
  });
});

describe('T133 : choisir la nature', () => {
  async function tracer(): Promise<void> {
    await toucher(bouton('Tracer un chemin'));
    await attendre(() => un('chemin-edition')?.getAttribute('data-etat') === 'trace', 'tracé ouvert');
    for (const [x, y] of [[300, 400], [400, 400]] as const) await frapper(un(T.plan), x, y);
    await toucher(bouton('Terminer le chemin'));
  }

  it('au tracé : trois natures en mots simples, « Chemin de la ferme » au départ ; la route choisie est écrite, puis annulable', async () => {
    await ouvrir();
    await tracer();
    const s = liste(NATURE, un('chemin-edition') ?? document);
    expect(options(s)).toEqual(OPTIONS);
    expect(s.value).toBe('chemin');
    await remplir(s, 'route');
    expect(placements).toEqual([]);
    await toucher(bouton(B.enregistrer));
    await attendre(() => placements.length === 1, 'un appel à porte.placer');
    const c = placements[0]?.find((x) => x.sorte === 'chemin') as unknown as { id: string; valeurs: { nature?: string } };
    expect(c.valeurs.nature).toBe('route');
    await attendre(() => nature(c.id) === 'route', 'route en base');
    await annuler();
    await attendre(() => lire<{ s: unknown }>('SELECT supprime_le AS s FROM chemin WHERE id = ?', [c.id])[0]?.s !== null, 'création annulée');
  });

  it('un chemin posé : le toucher, changer sa nature, enregistrer ; « Annuler » remet l’ancienne', async () => {
    await ouvrir();
    await frapper(element('chemin', id(2)));
    await attendre(() => un('chemin-fiche') !== null, 'fiche du chemin');
    expect(un('chemin-fiche')?.getAttribute('data-id')).toBe(id(2));
    const s = liste(NATURE, un('chemin-fiche') ?? document);
    expect(options(s)).toEqual(OPTIONS);
    expect(s.value).toBe('chemin');
    await remplir(s, 'piste');
    expect(placements).toEqual([]);
    await toucher(bouton(B.enregistrer));
    await attendre(() => nature(id(2)) === 'piste', 'piste en base');
    expect(placements[0]?.filter((x) => x.sorte === 'chemin')).toEqual([{ sorte: 'chemin', id: id(2), valeurs: { nature: 'piste' } }]);
    await attendre(() => element('chemin', id(2))?.getAttribute('data-nature') === 'piste', 'plan redessiné');
    await annuler();
    await attendre(() => nature(id(2)) === null, 'retour à nul');
  });

  it('en lecture seule (téléphone) : la nature se voit, aucune liste pour la changer', async () => {
    await ouvrir({ ordinateur: false });
    expect(element('chemin', id(1))?.getAttribute('data-nature')).toBe('route');
    await frapper(element('chemin', id(1)));
    expect([...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.value === 'piste'))).toBe(false);
    expect(placements).toEqual([]);
  });
});

describe('T133 : importer un plan préparé avec des chemins', () => {
  // Le Hangar du plan est déjà dans la ferme (centre (−10 ; 15), cap 0°) : un point (x ; y) du fichier tombe en (−10 + x ; 15 − y).
  const PLAN = {
    format: 'planifications/plan', version: 1, nom: 'Chemins d’essai',
    batiments: [{ ref: 'h', nom: 'Hangar', type: 'hangar', x: 0, y: 0, longueurM: 20, largeurM: 12, hauteurM: 6, orientationDeg: 0 }],
    zones: [], planches: [],
    chemins: [
      { nom: 'Communale', nature: 'route', largeurM: 6, points: [[0, 40], [50, 40]] },
      { nom: 'Vers le champ', largeurM: 4, points: [[0, 40], [0, 20]] },
    ],
  };

  it('les chemins sont écrits avec leur nature, à leur place ; « Annuler » les retire', async () => {
    await ouvrir();
    await toucher(bouton(B.ajouter));
    await toucher(bouton(BI.importer));
    await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
    const entree = un(TI.fichier);
    if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
    const fichier = new File([JSON.stringify(PLAN)], 'plan.json', { type: 'application/json' });
    await act(async () => {
      Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
      entree.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await unTour();
    await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu');
    expect(un(TI.erreurs)).toBeNull();
    await toucher(bouton(/^Poser/, un(TI.fiche) ?? document));
    await attendre(() => un(TI.fiche) === null, 'fiche fermée');
    await toucher(bouton(B.enregistrer));
    const importes = (): Record<string, unknown>[] => lire<Record<string, unknown>>(`SELECT * FROM chemin WHERE ferme_id = ? AND nom IN ('Communale', 'Vers le champ') AND supprime_le IS NULL ORDER BY nom`, [FERME]);
    await attendre(() => importes().length === 2, 'deux chemins écrits');
    expect(importes().map((c) => [c.nom, c.nature ?? 'chemin', c.largeur_m, JSON.parse(String(c.points)) as unknown])).toEqual([
      ['Communale', 'route', 6, [{ x: -10, y: -25 }, { x: 40, y: -25 }]],
      ['Vers le champ', 'chemin', 4, [{ x: -10, y: -25 }, { x: -10, y: -5 }]],
    ]);
    await annuler();
    await attendre(() => importes().length === 0, 'import annulé');
  });
});
