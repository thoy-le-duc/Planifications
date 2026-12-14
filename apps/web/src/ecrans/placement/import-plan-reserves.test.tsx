// @vitest-environment happy-dom
/**
 * T95, compléments du développeur (décisions du chef sur les trois réserves du testeur), rendu pour de vrai (happy-dom), base
 * mémoire, vraie porte, même banc que ./import-plan-editeur.test.tsx. Plan de test fictif.
 *
 *   1. Le lot réel compte aussi les contours : un plan de 500 éléments dont le contour d'une parcelle fait 501 écritures ne se pose
 *      pas (« Poser » désactivé, message clair), rien au brouillon ni en base.
 *   2. Un bâtiment hors des plafonds de l'appli (500 m de long) est refusé dès l'aperçu, avec son nom et la limite.
 *   3. Les planches s'écrivent dans le repère de leur zone comme la fiche de la serre (T89) : celui du bâtiment pour une case de serre,
 *      celui du contour pour une parcelle ; cap relatif à ce repère.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B, TESTID_SERRE as TS } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-10-30T08:00:00.000Z');

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Objet = Record<string, unknown>;
type Ligne = Readonly<Record<string, string | number | null>>;

let conteneur: HTMLDivElement;
let racine: Root;
let base: BaseMemoire | null = null;
let placements: (readonly ChangementPlacement[])[] = [];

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
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => base?.lireDirect<Ligne>(sql, p) ?? [];
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  if (f === null) throw new Error('fiche « Importer un plan » absente');
  return f;
};

async function ouvrir(): Promise<void> {
  const b = creerBaseMemoire(SCHEMA_LOCAL);
  base = b;
  await ecrireFermePlacement(b, { origine: true });
  const reelle = creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const porte: PorteDonnees = {
    ...reelle,
    placer: (changements) => {
      placements.push(structuredClone(changements));
      return reelle.placer(changements);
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

async function importer(o: Objet): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([JSON.stringify(o)], 'plan.json', { type: 'application/json' });
  const liste = Object.assign([fichier], { item: (i: number) => (i === 0 ? fichier : null) });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: liste });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu');
}

const planFictif = (): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom: 'Plan fictif des réserves',
  batiments: [
    {
      ref: 'b1',
      nom: 'Serre fictive',
      type: 'serre_chapelle',
      x: 20,
      y: 9.6,
      longueurM: 40,
      largeurM: 19.2,
      hauteurM: 5,
      orientationDeg: 90,
      zone: 'z1',
      grille: { nb_chapelles: 2, nb_troncons: 1, largeur_allee_m: 4.4 },
    },
  ],
  zones: [
    { ref: 'z1', nom: 'Fictive serre', typeAbri: 'serre', contour: [[0, 0], [40, 0], [40, 19.2], [0, 19.2]] },
    { ref: 'z2', nom: 'Fictive serre 1', parent: 'z1', contour: [[0, 0], [40, 0], [40, 9.6], [0, 9.6]] },
    { ref: 'z3', nom: 'Fictive parcelle', typeAbri: 'plein_champ', contour: [[60, 0], [80, 0], [80, 10], [60, 10]] },
  ],
  planches: [
    { zone: 'z2', code: 'F1-1', x: 20, y: 2, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
    { zone: 'z3', code: 'FP-1', x: 70, y: 5, longueurM: 9, largeurM: 1.2, orientationDeg: 0 },
  ],
});

describe('T95 réserve 1 : le lot réel (contours compris) ne dépasse jamais 500 écritures', () => {
  it('500 éléments, dont une parcelle à contour : 501 écritures, « Poser » désactivé avec le compte ; rien au brouillon ni en base', async () => {
    await ouvrir();
    const o: Objet = {
      format: 'planifications/plan',
      version: 1,
      nom: 'Grande parcelle fictive',
      batiments: [],
      zones: [{ ref: 'z', nom: 'Parcelle fictive', typeAbri: 'plein_champ', contour: [[0, 0], [200, 0], [200, 100], [0, 100]] }],
      planches: Array.from({ length: 499 }, (_x, i) => ({ zone: 'z', code: `G${String(i + 1)}`, x: 10, y: 50, longueurM: 10, largeurM: 1, orientationDeg: 0 })),
    };
    await importer(o);
    expect(un(TI.erreurs), 'le fichier est lisible : 500 éléments').toBeNull();
    const poser = bouton(BI.poser, fiche());
    expect(desactive(poser)).toBe(true);
    expect(texte(un(TI.aide))).toContain('501 écritures');
    expect(texte(un(TI.aide))).toContain('500 au plus');
    await toucher(poser);
    expect(un(TI.fiche), 'la fiche reste ouverte').not.toBeNull();
    expect(un(TS.brouillon)).toBeNull();
    expect(placements).toEqual([]);
    expect(lignes("SELECT count(*) AS n FROM zone WHERE nom = 'Parcelle fictive'")[0]?.n).toBe(0);
  });
});

describe('T95 réserve 2 : un bâtiment hors des plafonds de l’appli est refusé dès l’aperçu', () => {
  it('600 m de long (permis par le fichier, 500 m au plus dans l’appli) : refus avec le nom du bâtiment et la limite, sans aperçu', async () => {
    await ouvrir();
    const o = planFictif();
    const b = (o.batiments as Objet[])[0];
    if (b !== undefined) Object.assign(b, { longueurM: 600, grille: null });
    await importer(o);
    const dit = texte(un(TI.erreurs));
    expect(dit).toContain('Serre fictive');
    expect(dit).toContain('500 m');
    expect(un(TI.nom)).toBeNull();
    expect(un(TS.brouillon)).toBeNull();
    expect(placements).toEqual([]);
  });
});

describe('T95 réserve 3 : les planches s’écrivent dans le repère de leur zone, comme la fiche de la serre', () => {
  it('case de serre : repère du bâtiment (planche 7,6 m au nord d’une serre au cap 90° : x = −7,6, y = 0, cap relatif 0) ; parcelle : repère du contour', async () => {
    await ouvrir();
    await importer(planFictif());
    await toucher(bouton(BI.poser, fiche()));
    await attendre(() => un(TI.fiche) === null, 'fiche fermée');
    await toucher(bouton(B.enregistrer));
    await attendre(() => placements.length === 1 && lignes("SELECT id FROM batiment WHERE nom = 'Serre fictive' AND supprime_le IS NULL").length === 1, 'plan écrit');
    const serre = lignes("SELECT * FROM emplacement WHERE code = 'F1-1' AND supprime_le IS NULL")[0];
    expect(Number(serre?.placement_x_m)).toBeCloseTo(-7.6, 3);
    expect(Number(serre?.placement_y_m)).toBeCloseTo(0, 3);
    expect(Number(serre?.orientation_deg)).toBeCloseTo(0, 3);
    // La parcelle (20 × 10 m, est-ouest) : son repère est centré sur la planche, au cap 90° ; la planche (cap 0°) y est à 270°.
    const parcelle = lignes("SELECT * FROM emplacement WHERE code = 'FP-1' AND supprime_le IS NULL")[0];
    expect(Number(parcelle?.placement_x_m)).toBeCloseTo(0, 3);
    expect(Number(parcelle?.placement_y_m)).toBeCloseTo(0, 3);
    expect(Number(parcelle?.orientation_deg)).toBeCloseTo(270, 3);
  });
});
