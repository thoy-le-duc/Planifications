// @vitest-environment happy-dom
/**
 * Tests d'acceptation T111 — importer 171 arbres, 3 bassins et 3 cours, annuler, réimporter (critère du ticket ; règle 3).
 * Contrats : ./test/contrat-import.ts et ./test/contrat-arbres.ts. Données fictives.
 *
 * Le plan a un bâtiment « Hangar », déjà dans la ferme (ferme-placement : centre (−10 ; 15), cap 0°) : le calage par défaut le
 * prend ; un point (x ; y) du fichier tombe donc en (−10 + x ; 15 − y).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_IMPORT as BI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { BOUTONS_SERRE as B, TESTID_SERRE as TS } from './test/contrat-serre.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-22T08:00:00.000Z');
const AUTRE = '0192f0c1-1113-7000-8000-0000000000b2';
let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Objet = Record<string, unknown>;
const GROUPES: readonly (readonly [string, number, string])[] = [['Rangée A', 50, 'noyer'], ['Bois B', 40, 'feuillu'], ['Arbres C', 43, 'conifere'], ['Haie D', 22, 'arbuste'], ['Haie E', 11, 'arbuste'], ['Massif F', 5, 'fruitier']];
/** 171 arbres en grille de 3 m, rayon 1 m. Le premier : (10 ; 10) du fichier. */
function arbresDuPlan(): Objet[] {
  const sortie: Objet[] = [];
  for (const [groupe, n, sorte] of GROUPES) {
    for (let i = 0; i < n; i++) sortie.push({ x: 10 + (sortie.length % 19) * 3, y: 10 + Math.floor(sortie.length / 19) * 3, rayonM: 1, hauteurM: 6, sorte, groupe });
  }
  return sortie;
}
const surfacesDuPlan = (): Objet[] =>
  Array.from({ length: 6 }, (_, i) => ({ genre: i < 3 ? 'bassin' : 'cour', nom: `${i < 3 ? 'Bassin' : 'Cour'} ${String((i % 3) + 1)}`, contour: [[i * 15, 60], [i * 15 + 10, 60], [i * 15 + 10, 70], [i * 15, 70]] }));
const hangar = { ref: 'h', nom: 'Hangar', type: 'hangar', x: 0, y: 0, longueurM: 20, largeurM: 12, hauteurM: 6, orientationDeg: 0 };
const planDecor = (o: Objet = {}): Objet => ({ format: 'planifications/plan', version: 1, nom: 'Décor d’essai', batiments: [hangar], zones: [], planches: [], arbres: arbresDuPlan(), surfaces: surfacesDuPlan(), ...o });

let base: BaseMemoire;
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
  base.fermer();
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const compte = (table: 'arbre' | 'surface_plan', f: string = FERME): number => Number(base.lireDirect<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ferme_id = ? AND supprime_le IS NULL`, [f])[0]?.n);
const nombre = (el: Element | null, a: string): number => Number(el?.getAttribute(a));
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  if (f === null) throw new Error('fiche « Importer un plan » absente');
  return f;
};

async function ouvrir(): Promise<void> {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true });
  // Une autre ferme a un arbre et un bassin « Bassin 1 » là où le plan les posera : ils ne comptent pas.
  base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES ('0192f0c1-1113-7000-8000-0000000000c1', ?, 0, 5, 1, 6, 'noyer', NULL, NULL)`, [AUTRE]);
  base.recevoir(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour, supprime_le) VALUES ('0192f0c1-1113-7000-8000-0000000000d1', ?, 'bassin', 'Bassin 1', '[{"x":0,"y":0},{"x":1,"y":0},{"x":0,"y":1}]', NULL)`, [AUTRE]);
  const reelle = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const porte: PorteDonnees = {
    ...reelle,
    placer: (c) => {
      placements.push(structuredClone(c));
      return reelle.placer(c);
    },
  };
  const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
}

async function choisirPlan(o: Objet): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([JSON.stringify(o)], 'plan.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu');
}
const comptes = (): number[] => [nombre(un(TI.compte), 'data-arbres'), nombre(un(TI.compte), 'data-surfaces')];
async function poser(): Promise<void> {
  await toucher(bouton(/^Poser/, fiche()));
  await attendre(() => un(TI.fiche) === null, 'fiche fermée');
}
async function enregistrer(arbres: number): Promise<void> {
  await toucher(bouton(B.enregistrer));
  await attendre(() => compte('arbre') === arbres, `${String(arbres)} arbres écrits`);
  await unTour();
}
async function annuler(): Promise<void> {
  await attendre(() => un(T.annuler) !== null, 'bouton Annuler');
  const a = un(T.annuler);
  if (a !== null) await toucher(a);
}
async function importer(o: Objet = planDecor(), arbres = 171): Promise<void> {
  await choisirPlan(o);
  await poser();
  await enregistrer(arbres);
}

describe('T111 : importer 171 arbres, 3 bassins et 3 cours', () => {
  it('l’aperçu compte ce qui sera créé ; le brouillon aussi ; rien n’est écrit', async () => {
    await ouvrir();
    await choisirPlan(planDecor());
    expect(un(TI.erreurs)).toBeNull();
    expect(comptes()).toEqual([171, 6]);
    expect(texte(un(TI.compte))).toContain('171 arbres');
    await poser();
    expect([nombre(un(TS.brouillon), 'data-arbres'), nombre(un(TS.brouillon), 'data-surfaces')]).toEqual([171, 6]);
    expect(placements).toEqual([]);
    expect(compte('arbre')).toBe(0);
  });

  it('« Enregistrer » : un seul porte.placer ; positions calées sur le hangar, mesures du fichier ; rien chez l’autre ferme', async () => {
    await ouvrir();
    await importer();
    expect(placements).toHaveLength(1);
    const sortes = (placements[0] ?? []).map((c): string => c.sorte);
    expect([sortes.filter((s) => s === 'arbre').length, sortes.filter((s) => s === 'surface_plan').length, sortes.length]).toEqual([171, 6, 177]);
    expect(compte('surface_plan')).toBe(6);
    expect(base.lireDirect('SELECT rayon_m, hauteur_m, sorte, groupe FROM arbre WHERE ferme_id = ? AND x_m = 0 AND y_m = 5', [FERME])).toEqual([{ rayon_m: 1, hauteur_m: 6, sorte: 'noyer', groupe: 'Rangée A' }]);
    expect([compte('arbre', AUTRE), compte('surface_plan', AUTRE)]).toEqual([1, 1]);
  });

  it('« Annuler » défait tout d’un geste ; le réimport recrée tout', async () => {
    await ouvrir();
    await importer();
    await annuler();
    await attendre(() => compte('arbre') === 0 && compte('surface_plan') === 0, 'import annulé');
    expect(placements).toHaveLength(2);
    await choisirPlan(planDecor());
    expect(comptes()).toEqual([171, 6]);
    await poser();
    await enregistrer(171);
    expect(compte('surface_plan')).toBe(6);
  });

  it('réimporter le même plan calé ne crée aucun doublon', async () => {
    await ouvrir();
    await importer();
    await choisirPlan(planDecor());
    expect(comptes()).toEqual([0, 0]);
    const p = [...fiche().querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Poser'));
    expect(p === undefined || desactive(p), '« Poser » : rien à créer').toBe(true);
    expect([compte('arbre'), compte('surface_plan')]).toEqual([171, 6]);
  });

  it('réimport après avoir retiré un arbre et un bassin : eux seuls sont recréés', async () => {
    await ouvrir();
    await importer();
    base.recevoir(`UPDATE arbre SET supprime_le = ? WHERE ferme_id = ? AND x_m = 0 AND y_m = 5`, [MAINTENANT.toISOString(), FERME]);
    base.recevoir(`UPDATE surface_plan SET supprime_le = ? WHERE ferme_id = ? AND nom = 'Bassin 2'`, [MAINTENANT.toISOString(), FERME]);
    await unTour();
    await choisirPlan(planDecor());
    expect(comptes()).toEqual([1, 1]);
    await poser();
    await enregistrer(171);
    expect(compte('surface_plan')).toBe(6);
  });

  it('plus de 500 écritures (600 arbres) : lu, mais « Poser » désactivé, rien d’écrit', async () => {
    await ouvrir();
    await choisirPlan(planDecor({ arbres: Array.from({ length: 600 }, (_, i) => ({ x: i, y: 10, rayonM: 1, hauteurM: 6, sorte: 'noyer' })) }));
    expect(un(TI.erreurs)).toBeNull();
    expect(desactive(bouton(/^Poser/, fiche()))).toBe(true);
    expect(un(TI.aide)).not.toBeNull();
    expect(placements).toEqual([]);
  });

  it('en deux points (échelle ×1,074) : positions et contours à l’échelle, couronne et hauteur inchangées', async () => {
    await ouvrir();
    const o = planDecor({
      batiments: [],
      reperes: [{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 20, y: 0 }],
      arbres: [{ x: 0, y: 0, rayonM: 4, hauteurM: 9, sorte: 'noyer' }, { x: 20, y: 0, rayonM: 4, hauteurM: 9, sorte: 'noyer' }],
      surfaces: [{ genre: 'cour', nom: 'Cour 1', contour: [[0, 5], [20, 5], [20, 15], [0, 15]] }],
    });
    await choisirPlan(o);
    await toucher(bouton(/^Poser/, fiche()));
    await attendre(() => un(TI.bandeau) !== null, 'bandeau de calage');
    for (const [x, y] of [[300, 400], [400, 400]] as const) {
      const plan = un(T.plan);
      if (plan === null) throw new Error('plan-placement absent');
      await act(async () => {
        for (const type of ['pointerdown', 'pointerup'] as const) plan.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }));
        plan.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
        await Promise.resolve();
      });
      await unTour();
    }
    await attendre(() => un(TI.bandeau) === null, 'plan posé');
    await enregistrer(2);
    const a = base.lireDirect<{ x_m: number; rayon_m: number; hauteur_m: number }>('SELECT x_m, rayon_m, hauteur_m FROM arbre WHERE ferme_id = ? ORDER BY x_m', [FERME]);
    expect((a[1]?.x_m ?? 0) - (a[0]?.x_m ?? 0)).toBeCloseTo(100 * 0.214782, 1);
    expect(a.map((l) => [l.rayon_m, l.hauteur_m])).toEqual([[4, 9], [4, 9]]);
    const contour = JSON.parse(String(base.lireDirect<{ contour: string }>('SELECT contour FROM surface_plan WHERE ferme_id = ?', [FERME])[0]?.contour)) as { x: number }[];
    expect(Math.max(...contour.map((p) => p.x)) - Math.min(...contour.map((p) => p.x))).toBeCloseTo(100 * 0.214782, 1);
  });
});
