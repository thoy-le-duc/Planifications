// @vitest-environment happy-dom
/**
 * T111 (relecture 2) : un plan posé en deux points l'est à l'échelle des touchers. Au réimport calé sur son bâtiment :
 *   - les arbres sont reconnus à cette échelle, lue sur le bâtiment : aucun à créer ; ce qui est créé garde la place de T96 ;
 *   - `avertissement-arbres-import-plan` s'affiche aussi en mode calé, dès qu'il reste des arbres à créer dans une ferme qui en a déjà ;
 *   - au-delà de 500 écritures avec un brouillon vide, le refus des deux touchers dit de couper le fichier ou de caler sur un bâtiment.
 * Données fictives.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur } from './test/contrat.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-22T08:00:00.000Z');
const AVERTISSEMENT = 'avertissement-arbres-import-plan';
const uuid = (n: number): string => `0192f0c1-1116-7000-8000-${n.toString(16).padStart(12, '0')}`;
type Objet = Record<string, unknown>;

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
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  if (f === null) throw new Error('fiche absente');
  return f;
};
const poser = (): HTMLElement => bouton(/^Poser/, fiche());
const calage = (): HTMLSelectElement => liste(CI.calage, fiche());

/** Un arbre du fichier en (10 + 3i ; 10) : calé sur le hangar (ferme : (−10 ; 15), cap 0°), il tombe en (3i ; 5). */
const arbres = (n: number): Objet[] => Array.from({ length: n }, (_, i) => ({ x: 10 + (i % 100) * 3, y: 10 + Math.floor(i / 100) * 3, rayonM: 1, hauteurM: 4, sorte: 'noyer' }));
const hangar = (nom = 'Hangar'): Objet => ({ ref: 'h', nom, type: 'hangar', x: 0, y: 0, longueurM: 20, largeurM: 12, hauteurM: 6, orientationDeg: 0 });
const REPERES = [{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 20, y: 0 }];
const plan = (o: Objet = {}): Objet => ({ format: 'planifications/plan', version: 1, nom: 'Plan d’essai', batiments: [hangar()], zones: [], planches: [], arbres: arbres(3), reperes: REPERES, ...o });

async function ouvrir(arbresFerme: number, o: Objet): Promise<void> {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true });
  for (let i = 0; i < arbresFerme; i++) {
    base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, ?, ?, 1, 4, 'noyer', NULL, NULL)`, [uuid(1000 + i), FERME, (i % 100) * 3, 5 - Math.floor(i / 100) * 3]);
  }
  const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true }));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  await choisir(o);
}
async function choisir(o: Objet): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche');
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([JSON.stringify(o)], 'plan.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
  await attendre(() => un(TI.nom) !== null, 'plan lu');
}
async function deuxTouchers(x2 = 393, x1 = 300): Promise<void> {
  await toucher(poser());
  await attendre(() => un(TI.bandeau) !== null, 'bandeau de calage');
  // Au zoom 19 : 0,214782 m par pixel.
  for (const [x, y] of [[x1, 400], [x2, 400]] as const) {
    const p = un(T.plan);
    if (p === null) throw new Error('plan absent');
    await act(async () => {
      for (const type of ['pointerdown', 'pointerup'] as const) p.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }));
      p.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
      await Promise.resolve();
    });
    await unTour();
  }
}

const nbArbres = (): number => Number(base.lireDirect<{ n: number }>('SELECT count(*) AS n FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL', [FERME])[0]?.n);
async function enregistrer(n: number): Promise<void> {
  await toucher(bouton(B.enregistrer));
  await attendre(() => nbArbres() === n, `${String(n)} arbres écrits`);
  await unTour();
}

describe('T111 : réimport d’un plan posé en deux points', () => {
  /** 100 arbres sur 200 m, repères à 200 m l'un de l'autre ; « Remise » n'est pas dans la ferme. */
  const grand = (o: Objet = {}): Objet =>
    plan({
      batiments: [hangar('Remise')],
      reperes: [{ nom: 'ouest', x: 0, y: 0 }, { nom: 'est', x: 200, y: 0 }],
      arbres: Array.from({ length: 100 }, (_, i) => ({ x: i * 2, y: 20, rayonM: 1, hauteurM: 4, sorte: 'noyer' })),
      ...o,
    });

  it('premier import à ×1,005, réimport par défaut : aucun arbre à créer, aucun avertissement', async () => {
    await ouvrir(0, grand());
    // 201 m entre les deux touchers, au lieu de 200.
    await deuxTouchers(100 + 201 / 0.214782, 100);
    await attendre(() => un(TI.bandeau) === null, 'plan posé');
    await enregistrer(100);
    const [remise] = base.lireDirect<{ longueur_m: number }>("SELECT longueur_m FROM batiment WHERE ferme_id = ? AND nom = 'Remise'", [FERME]);
    expect(remise?.longueur_m).toBeCloseTo(20.1, 2);

    await choisir(grand());
    expect(calage().value).toBe('h');
    expect(un(TI.compte)?.getAttribute('data-arbres')).toBe('0');
    expect(un(AVERTISSEMENT)).toBeNull();
    // Un demi-tour pose les arbres ailleurs : ils ne sont plus reconnus, et la fiche le dit.
    await toucher(bouton('Retourner de 180°', fiche()));
    expect(un(AVERTISSEMENT)).not.toBeNull();
  }, 30_000);
});

describe('T111 : avertissement en mode calé', () => {
  it('des arbres restent à créer dans une ferme qui en a : dit combien, sans bloquer, et juste s’ils sont nouveaux', async () => {
    await ouvrir(3, plan({ arbres: arbres(5) }));
    expect(calage().value).toBe('h');
    expect(un(TI.compte)?.getAttribute('data-arbres')).toBe('2');
    expect(texte(un(AVERTISSEMENT))).toMatch(/2 arbres.*nouveaux.*en double/);
    expect(desactive(poser())).toBe(false);
  });

  it.each([
    ['tous reconnus', 3, 3],
    ['ferme sans arbre', 0, 3],
    ['plan sans arbre', 3, 0],
  ])('%s : aucun avertissement', async (_cas, ferme, n) => {
    await ouvrir(ferme, plan({ arbres: arbres(n) }));
    await remplir(calage(), 'h');
    expect(un(AVERTISSEMENT)).toBeNull();
  });
});

describe('T111 : trop d’écritures après les deux touchers', () => {
  it('brouillon vide : couper le fichier ou caler sur un bâtiment, pas « enregistrez d’abord »', async () => {
    await ouvrir(501, plan({ batiments: [hangar('Remise')], arbres: arbres(501) }));
    await deuxTouchers();
    const refus = texte(un(TI.refusCalage));
    expect(refus).toMatch(/Trop d’écritures/);
    expect(refus).toMatch(/coupez le (?:fichier|plan)/i);
    expect(refus).toMatch(/calez-le sur un bâtiment/);
    expect(refus).not.toMatch(/enregistrez d’abord/);
  });
});
