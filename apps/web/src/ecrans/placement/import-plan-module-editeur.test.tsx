// @vitest-environment happy-dom
/**
 * Tests d'acceptation T112b — un plan préparé qui déclare `chapelles` et `troncon` se réimporte directement en module
 * (docs/backlog/T112b-module-enregistre.md, périmètre « Import » ; règle 4 de T112 ; fichier de plan : docs/plan-prepare.md). Rendu pour de
 * vrai (happy-dom), base mémoire, vraie porte, même banc que ./import-plan-editeur.test.tsx.
 *
 * Contrat : « Enregistrer » écrit, dans le seul `porte.placer` de l'import, pour chaque zone du plan qui déclare `chapelles: "N-M"` (ou "N")
 * sous une serre à grille, `chapelle_debut = N` et `chapelle_fin = M` sur la ligne de la zone ; `troncon: T` écrit `troncon = T` ; clé
 * absente : colonne nulle (jamais 0, jamais la valeur d'une autre zone). Les zones sans chapelles ni tronçon sont écrites comme avant.
 * L'éditeur dessine ensuite la zone sur ces chapelles : l'élément `case-serre` de chaque chapelle couverte porte l'id de la zone.
 * « Annuler » (`annuler-placement`) retire tout, zones et chapelles comprises.
 * Plan fictif : la grande serre de 13 chapelles de 9,6 m (pivoines 1-2, attente 3, asperges 1 en 4-7, 2 en 8-10, 3 en 11-13), et une serre à
 * légumes de 6 chapelles × 3 tronçons dont les zones E, F, M portent leur tronçon.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, remplir, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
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
type Appel = readonly { readonly sorte: string; readonly id: string; readonly valeurs?: Record<string, unknown> }[];

interface Banc {
  readonly base: BaseMemoire;
  readonly placements: (readonly ChangementPlacement[])[];
}
let conteneur: HTMLDivElement;
let racine: Root;
let banc: Banc | null = null;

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
  banc?.base.fermer();
  banc = null;
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, '__xss');
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const nombre = (el: Element, attribut: string): number => Number(el.getAttribute(attribut));
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => banc?.base.lireDirect<Ligne>(sql, p) ?? [];
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  expect(f, 'la fiche « Importer un plan » est ouverte').not.toBeNull();
  if (f === null) throw new Error('fiche absente');
  return f;
};

async function ouvrir(role?: 'equipier', verrouille = false): Promise<Banc> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true, ...(role === undefined ? {} : { role }) });
  const reelle = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const placements: (readonly ChangementPlacement[])[] = [];
  const porte: PorteDonnees = {
    ...reelle,
    placer: (changements) => {
      placements.push(structuredClone(changements));
      return reelle.placer(changements);
    },
  };
  const b: Banc = { base, placements };
  banc = b;
  const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  if (!verrouille) await deverrouiller();
  return b;
}

async function ouvrirLaFiche(): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
}

/** Choisit un fichier comme le ferait le navigateur : `files` de l'<input type="file"> puis un événement `change`. */
async function choisir(contenu: BlobPart, nom = 'plan.json'): Promise<void> {
  const entree = un(TI.fichier);
  expect(entree, 'le champ fichier').toBeInstanceOf(HTMLInputElement);
  if (!(entree instanceof HTMLInputElement)) return;
  const fichier = new File([contenu], nom, { type: 'application/json' });
  const liste = Object.assign([fichier], { item: (i: number) => (i === 0 ? fichier : null) });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: liste });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
const choisirPlan = (o: Objet): Promise<void> => choisir(JSON.stringify(o));

async function ouvrirEtChoisir(o: Objet): Promise<void> {
  await ouvrirLaFiche();
  await choisirPlan(o);
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu (aperçu ou erreurs)');
}

async function poser(orientation?: string): Promise<void> {
  if (orientation !== undefined) await remplir(champ(CI.orientation, fiche()), orientation);
  await toucher(bouton(BI.poser, fiche()));
  await attendre(() => un(TI.fiche) === null, 'fiche fermée');
}


const BAT_GRANDE: Objet = { ref: 'b1', nom: 'Grande serre', type: 'serre_chapelle', x: 62.4, y: 20, longueurM: 40, largeurM: 124.8, hauteurM: 6, orientationDeg: 90, zone: 'z1', grille: { nb_chapelles: 13, nb_troncons: 1, largeur_allee_m: 0 } };
const carre = (x: number, y: number, l: number, h: number): number[][] => [[x, y], [x + l, y], [x + l, y + h], [x, y + h]];

const planGrande = (): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom: 'Grande serre fictive',
  batiments: [BAT_GRANDE],
  zones: [
    { ref: 'z1', nom: 'Grande serre', typeAbri: 'serre', contour: carre(0, 0, 40, 124.8) },
    { ref: 'z2', nom: 'Pivoines', parent: 'z1', chapelles: '1-2', contour: carre(0, 0, 40, 19.2) },
    { ref: 'z3', nom: 'Attente', parent: 'z1', chapelles: '3', contour: carre(0, 19.2, 40, 9.6) },
    { ref: 'z4', nom: 'Asperges 1', parent: 'z1', chapelles: '4-7', contour: carre(0, 28.8, 40, 38.4) },
    { ref: 'z5', nom: 'Asperges 2', parent: 'z1', chapelles: '8-10', contour: carre(0, 67.2, 40, 28.8) },
    { ref: 'z6', nom: 'Asperges 3', parent: 'z1', chapelles: '11-13', contour: carre(0, 96, 40, 28.8) },
    { ref: 'z7', nom: 'Vieille zone', parent: 'z1', contour: carre(0, 0, 5, 5) },
  ],
  planches: [{ zone: 'z4', code: 'A1-1', x: 20, y: 40, longueurM: 38, largeurM: 1.2, orientationDeg: 90 }],
});

const planLegumes = (): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom: 'Serre à légumes fictive',
  batiments: [{ ref: 'b1', nom: 'Serre à légumes', type: 'serre_chapelle', x: 29, y: 67, longueurM: 133.9, largeurM: 57.6, hauteurM: 6, orientationDeg: 0, zone: 'z1', grille: { nb_chapelles: 6, nb_troncons: 3, largeur_allee_m: 4.7 } }],
  zones: [
    { ref: 'z1', nom: 'Serre à légumes', typeAbri: 'serre', contour: carre(0, 0, 57.6, 133.9) },
    // Les noms E passent avant F dans l'ordre naturel : sans `troncon`, E tomberait au tronçon 1.
    { ref: 'z2', nom: 'E3', parent: 'z1', chapelles: '3', troncon: 3, contour: carre(0, 0, 9.6, 41.5) },
    { ref: 'z3', nom: 'F1', parent: 'z1', chapelles: '1', troncon: 1, contour: carre(0, 0, 9.6, 41.5) },
    { ref: 'z4', nom: 'M2-5', parent: 'z1', chapelles: '2-5', troncon: 2, contour: carre(0, 0, 38.4, 41.5) },
  ],
  planches: [],
});

const zoneDe = (nom: string): Ligne | undefined => lignes('SELECT * FROM zone WHERE nom = ? AND ferme_id = ? AND supprime_le IS NULL', [nom, FERME])[0];

async function importerEtEnregistrer(plan: Objet): Promise<Banc> {
  const b = await ouvrir();
  await ouvrirEtChoisir(plan);
  expect(un(TI.erreurs), 'plan accepté').toBeNull();
  await poser();
  await toucher(bouton(B.enregistrer));
  const racine = String((plan.zones as Objet[]).at(0)?.nom);
  await attendre(() => b.placements.length === 1 && zoneDe(racine)?.id !== undefined, 'plan écrit');
  return b;
}

describe('T112b : un plan avec chapelles se pose directement en module', () => {
  it('grande serre : « Asperges 1 » en 4 à 7, pivoines 1-2, attente 3, asperges 2 en 8-10 et 3 en 11-13, dans la même base', async () => {
    await importerEtEnregistrer(planGrande());
    expect(zoneDe('Pivoines')).toMatchObject({ chapelle_debut: 1, chapelle_fin: 2, troncon: null });
    expect(zoneDe('Attente')).toMatchObject({ chapelle_debut: 3, chapelle_fin: 3, troncon: null });
    expect(zoneDe('Asperges 1')).toMatchObject({ chapelle_debut: 4, chapelle_fin: 7, troncon: null });
    expect(zoneDe('Asperges 2')).toMatchObject({ chapelle_debut: 8, chapelle_fin: 10 });
    expect(zoneDe('Asperges 3')).toMatchObject({ chapelle_debut: 11, chapelle_fin: 13 });
  });

  it('une zone sans `chapelles` dans le fichier garde des colonnes nulles (jamais 0, jamais celles d’une voisine) ; la zone abritée aussi', async () => {
    await importerEtEnregistrer(planGrande());
    expect(zoneDe('Vieille zone')).toMatchObject({ chapelle_debut: null, chapelle_fin: null, troncon: null });
    expect(zoneDe('Grande serre')).toMatchObject({ chapelle_debut: null, chapelle_fin: null, troncon: null });
  });

  it('un seul porte.placer : les zone_creation portent les chapelles dans leurs valeurs (annulables par la porte)', async () => {
    const b = await importerEtEnregistrer(planGrande());
    const appel = (b.placements[0] ?? []) as Appel;
    const asperges = appel.find((c) => c.sorte === 'zone_creation' && c.valeurs?.nom === 'Asperges 1');
    expect(asperges?.valeurs).toMatchObject({ chapelle_debut: 4, chapelle_fin: 7 });
  });

  it('serre à légumes : chaque zone sur son tronçon (E3 au tronçon 3, F1 au tronçon 1, M2-5 au tronçon 2 sur les chapelles 2 à 5)', async () => {
    await importerEtEnregistrer(planLegumes());
    expect(zoneDe('E3')).toMatchObject({ chapelle_debut: 3, chapelle_fin: 3, troncon: 3 });
    expect(zoneDe('F1')).toMatchObject({ chapelle_debut: 1, chapelle_fin: 1, troncon: 1 });
    expect(zoneDe('M2-5')).toMatchObject({ chapelle_debut: 2, chapelle_fin: 5, troncon: 2 });
  });

  it('l’éditeur dessine « Asperges 1 » sur les quatre chapelles 4 à 7 (éléments case-serre portant son id)', async () => {
    await importerEtEnregistrer(planGrande());
    const id = String(zoneDe('Asperges 1')?.id);
    const cases = tous('case-serre').filter((c) => c.getAttribute('data-id') === id);
    expect(cases.map((c) => nombre(c, 'data-chapelle')).sort((a, c) => a - c)).toEqual([4, 5, 6, 7]);
  });

  it('« Annuler » après l’enregistrement retire les zones et leurs chapelles', async () => {
    await importerEtEnregistrer(planGrande());
    await attendre(() => un(T.annuler) !== null, '« Annuler » après l’enregistrement');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => zoneDe('Asperges 1') === undefined, 'plan annulé');
    expect(lignes("SELECT count(*) AS n FROM zone WHERE nom = 'Asperges 1' AND supprime_le IS NULL")[0]?.n).toBe(0);
  });

  it('un plan sans `chapelles` ni `troncon` (fichier d’avant) s’importe comme avant, colonnes nulles', async () => {
    const plan = planGrande();
    for (const z of plan.zones as Objet[]) delete z.chapelles;
    await importerEtEnregistrer(plan);
    expect(zoneDe('Asperges 1')).toMatchObject({ chapelle_debut: null, chapelle_fin: null, troncon: null });
  });
});
