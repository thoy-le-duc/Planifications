// @vitest-environment happy-dom
/**
 * Tests d'acceptation T95 — importer un plan préparé dans l'éditeur (docs/backlog/T95-importer-un-plan.md, règles 1 à 6, critères
 * « parcours dans l'éditeur » et « nom en HTML »), rendu pour de vrai (happy-dom), base mémoire, vraie porte. Contrat de l'écran :
 * ./test/contrat-import.ts (à lire en premier). Lecture et pose pures : packages/core/src/placement/plan-prepare.test.ts.
 *
 * Plan de test (fictif) : « Plan de la serre d'essai », 1 bâtiment, 3 zones, 3 planches :
 *   - « Serre d'essai » (serre_chapelle, centre (20 ; 9,6), 40 × 19,2 × 5 m, cap 90°, grille 2 chapelles × 1 tronçon, allée 4,4 m) abrite z1 ;
 *   - z1 « Plan serre » (serre), sa sous-zone z2 « Plan serre 1 » (2 planches « S1-1 », « S1-2 ») ;
 *   - z3 « Plan parcelle » (plein champ, contour 20 × 10 m centré en (70 ; 5)) avec la planche « PC-1 ».
 * Les contours de z1 (30 × 10 m) et z2 (5 × 5 m) sont ignorés par l'appli (zone abritée, case de serre) : ils ne valent ni l'aire du
 * bâtiment (768 m²) ni celle de la case (9,6 × 40 = 384 m²). Rectangle englobant : x 0…80, y 0…19,2, centre (40 ; 9,6) : le bâtiment est à 20 m à l'OUEST du centre du plan, la parcelle à 30 m à
 * l'est et 4,6 m au NORD du bâtiment (le fichier compte y vers le sud : 5 contre 9,6).
 * Sans rotation : parcelle = bâtiment + (50 ; +4,6). Avec 90° horaire : parcelle = bâtiment + (4,6 ; −50), cap du bâtiment 180°.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { versLocal, type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { aBouton, attendre, bouton, champ, desactive, nomAccessible, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B, TESTID_SERRE as TS } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, HANGAR, POSITION, SERRE, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-10-30T08:00:00.000Z');

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Objet = Record<string, unknown>;
type Ligne = Readonly<Record<string, string | number | null>>;
type Appel = readonly { readonly sorte: string; readonly id: string; readonly valeurs?: Record<string, unknown> }[];

/** L'élément `i` de la liste `cle` d'un plan, à modifier en place. */
function el(o: Objet, cle: 'batiments' | 'zones' | 'planches', i: number): Objet {
  const l = o[cle];
  const e = Array.isArray(l) ? (l as Objet[])[i] : undefined;
  if (e === undefined) throw new Error(`${cle}[${String(i)}] absent`);
  return e;
}

const planFictif = (nom = 'Plan de la serre d’essai'): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom,
  batiments: [
    {
      ref: 'b1',
      nom: 'Serre d’essai',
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
    { ref: 'z1', nom: 'Plan serre', typeAbri: 'serre', contour: [[0, 0], [30, 0], [30, 10], [0, 10]] },
    { ref: 'z2', nom: 'Plan serre 1', parent: 'z1', contour: [[0, 0], [5, 0], [5, 5], [0, 5]] },
    { ref: 'z3', nom: 'Plan parcelle', typeAbri: 'plein_champ', contour: [[60, 0], [80, 0], [80, 10], [60, 10]] },
  ],
  planches: [
    { zone: 'z2', code: 'S1-1', x: 20, y: 2, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
    { zone: 'z2', code: 'S1-2', x: 20, y: 3.2, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
    { zone: 'z3', code: 'PC-1', x: 70, y: 5, longueurM: 9, largeurM: 1.2, orientationDeg: 0 },
  ],
});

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
const nouveaux = (): HTMLElement[] => tous(T.batiment).filter((el) => ![SERRE, HANGAR].includes(el.getAttribute('data-id') ?? ''));
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => banc?.base.lireDirect<Ligne>(sql, p) ?? [];
const compte = (sql: string, p: readonly unknown[] = []): number => Number(lignes(sql, p)[0]?.n ?? -1);
const batimentsVivants = (): number => compte('SELECT count(*) AS n FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]);
const zonesVivantes = (): number => compte('SELECT count(*) AS n FROM zone WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]);
const emplacementsVivants = (): number => compte('SELECT count(*) AS n FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]);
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

async function ouvrirEtChoisir(o: Objet = planFictif()): Promise<void> {
  await ouvrirLaFiche();
  await choisirPlan(o);
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu (aperçu ou erreurs)');
}

async function poser(orientation?: string): Promise<void> {
  if (orientation !== undefined) await remplir(champ(CI.orientation, fiche()), orientation);
  await toucher(bouton(BI.poser, fiche()));
  await attendre(() => un(TI.fiche) === null, 'fiche fermée');
}

const messages = (): string[] => tous(TI.erreur).map((e) => texte(e));
const brouillon = (): number[] => {
  const b = un(TS.brouillon);
  expect(b, 'élément brouillon-serre').not.toBeNull();
  return b === null ? [] : ['data-batiments', 'data-zones', 'data-sous-zones', 'data-emplacements'].map((a) => nombre(b, a));
};
const vueCentre = (): { x: number; y: number } => {
  const [lat, lon] = (un(T.editeur)?.getAttribute('data-centre') ?? '0,0').split(',').map(Number);
  return versLocal(POSITION, { latitude: lat ?? 0, longitude: lon ?? 0 });
};

describe('T95 : le bouton « Importer un plan » du menu « Ajouter »', () => {
  it('plan déverrouillé, gérant : « Ajouter » propose « Importer un plan » en plus des trois chemins de T89', async () => {
    await ouvrir();
    await toucher(bouton(B.ajouter));
    expect(aBouton(BI.importer)).toBe(true);
    expect(aBouton(B.serreOuTunnel)).toBe(true);
    expect(aBouton(B.parcelle)).toBe(true);
    expect(aBouton(B.batiment)).toBe(true);
  });

  it('plan verrouillé : ni « Ajouter » ni « Importer un plan »', async () => {
    await ouvrir(undefined, true);
    expect(aBouton(B.ajouter)).toBe(false);
    expect(aBouton(BI.importer)).toBe(false);
  });

  it('équipier : ni « Ajouter » ni « Importer un plan »', async () => {
    await ouvrir('equipier');
    expect(aBouton(B.ajouter)).toBe(false);
    expect(aBouton(BI.importer)).toBe(false);
  });

  it('la fiche est un dialogue « Importer un plan » avec un champ fichier .json, rien d’autre n’est ouvert ni écrit', async () => {
    const b = await ouvrir();
    await ouvrirLaFiche();
    expect(fiche().getAttribute('role')).toBe('dialog');
    expect(nomAccessible(fiche())).toBe('Importer un plan');
    const entree = un(TI.fichier);
    expect(entree).toBeInstanceOf(HTMLInputElement);
    expect(entree?.getAttribute('type')).toBe('file');
    expect(entree?.getAttribute('accept')).toBe('.json,application/json');
    expect(un(TS.fiche)).toBeNull();
    expect(aBouton(BI.poser, fiche()) && !desactive(bouton(BI.poser, fiche()))).toBe(false);
    expect(b.placements).toEqual([]);
  });

  it('« Annuler » ferme la fiche sans rien changer', async () => {
    const b = await ouvrir();
    await ouvrirLaFiche();
    await toucher(bouton(BI.annuler, fiche()));
    expect(un(TI.fiche)).toBeNull();
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });
});

describe('T95 règle 4 : l’aperçu', () => {
  it('le nom du plan, les comptes (1 bâtiment, 3 zones, 3 planches) et un dessin ; l’orientation vaut 0 par défaut', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    expect(texte(un(TI.nom))).toBe('Plan de la serre d’essai');
    const c = un(TI.compte);
    expect(texte(c)).toBe('1 bâtiment, 3 zones, 3 planches');
    expect([nombre(c ?? document.body, 'data-batiments'), nombre(c ?? document.body, 'data-zones'), nombre(c ?? document.body, 'data-planches')]).toEqual([1, 3, 3]);
    expect(un(TI.dessin), 'dessin du plan').not.toBeNull();
    expect(un(TI.erreurs)).toBeNull();
    expect(champ(CI.orientation, fiche()).value).toBe('0');
    expect(desactive(bouton(BI.poser, fiche()))).toBe(false);
    expect(un(TS.brouillon), 'rien au brouillon avant « Poser »').toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('orientation hors de 0 à 359 ou vide : « Poser » est désactivé avec un message ; 359 est permis', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    for (const mauvaise of ['360', '-1', '']) {
      await remplir(champ(CI.orientation, fiche()), mauvaise);
      expect(desactive(bouton(BI.poser, fiche())), `orientation « ${mauvaise} »`).toBe(true);
      expect(un(TI.aide), `message pour « ${mauvaise} »`).not.toBeNull();
    }
    await remplir(champ(CI.orientation, fiche()), '359');
    expect(desactive(bouton(BI.poser, fiche()))).toBe(false);
  });
});

describe('T95 règle 1 : un fichier refusé n’écrit ni ne met rien au brouillon', () => {
  it('un fichier qui n’est pas du JSON : une erreur lisible, pas d’aperçu, pas de « Poser »', async () => {
    const b = await ouvrir();
    await ouvrirLaFiche();
    await choisir('{ ceci n’est pas du json');
    await attendre(() => un(TI.erreurs) !== null, 'erreurs affichées');
    expect(un(TI.erreurs)?.getAttribute('role')).toBe('alert');
    expect(messages().length).toBeGreaterThan(0);
    expect(un(TI.nom)).toBeNull();
    expect(!aBouton(BI.poser, fiche()) || desactive(bouton(BI.poser, fiche()))).toBe(true);
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('TOUTES les erreurs sont affichées, chacune avec son chemin', async () => {
    await ouvrir();
    const o = planFictif();
    o.nom = '';
    el(o, 'batiments', 0).type = 'chateau';
    el(o, 'zones', 1).contour = [[0, 0], [1, 1]];
    el(o, 'planches', 2).zone = 'z9';
    await ouvrirEtChoisir(o);
    const dits = messages();
    expect(dits.length).toBeGreaterThanOrEqual(4);
    for (const chemin of [/^nom\b/, /^batiments\[0\]\.type\b/, /^zones\[1\]\.contour\b/, /^planches\[2\]\.zone\b/]) {
      expect(dits.some((d) => chemin.test(d)), `${String(chemin)} dans ${dits.join(' | ')}`).toBe(true);
    }
    expect(un(TI.nom)).toBeNull();
    expect(un(TS.brouillon)).toBeNull();
  });

  it('un fichier de plus de 1 Mo est refusé (message « 1 Mo »), sans aperçu ni brouillon', async () => {
    const b = await ouvrir();
    await ouvrirLaFiche();
    await choisir(new Uint8Array(1_048_577));
    await attendre(() => un(TI.erreurs) !== null, 'refus de taille');
    expect(texte(un(TI.erreurs))).toMatch(/1 Mo/);
    expect(un(TI.nom)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('plus de 500 éléments : refusé, avec le compte (501 éléments, 500 au plus par import)', async () => {
    const b = await ouvrir();
    const o = planFictif();
    const planches = o.planches as Objet[];
    for (let i = 0; i < 494; i++) planches.push({ zone: 'z3', code: `X${String(i)}`, x: 70, y: 5, longueurM: 9, largeurM: 1.2, orientationDeg: 0 });
    await ouvrirEtChoisir(o);
    expect(texte(un(TI.erreurs))).toContain('501 éléments, 500 au plus par import : coupez le plan en deux fichiers');
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('T96 règle 1 (remplace le refus de T95) : une zone du plan qui porte le nom d’une zone de la ferme n’est plus refusée : elle est listée parmi les éléments déjà présents, avec son contenu laissé de côté', async () => {
    const b = await ouvrir();
    const o = planFictif();
    el(o, 'zones', 2).nom = ' plein  CHAMP ';
    await ouvrirEtChoisir(o);
    expect(un(TI.erreurs), 'plus de refus').toBeNull();
    expect(un(TI.nom)).not.toBeNull();
    const deja = texte(un(TI.dejaPresents));
    expect(deja).toMatch(/^1 élément déjà dans la ferme/);
    expect(deja).toContain('plein CHAMP');
    expect(texte(un(TI.compte)), 'seul ce qui sera créé est compté : la zone présente et sa planche « PC-1 » sont écartées').toBe('1 bâtiment, 2 zones, 2 planches');
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('un autre fichier, bon, remplace le refus : plus d’erreurs, l’aperçu apparaît', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await choisir('pas du json');
    await attendre(() => un(TI.erreurs) !== null, 'refus');
    await choisirPlan(planFictif());
    await attendre(() => un(TI.nom) !== null, 'aperçu');
    expect(un(TI.erreurs)).toBeNull();
  });
});

describe('T95 règle 4 : « Poser au centre de la vue » met tout au brouillon, rien n’est écrit', () => {
  it('la fiche se ferme ; brouillon : 1 bâtiment, 2 zones de premier niveau, 1 sous-zone, 3 planches ; rien n’est écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    const avant = [batimentsVivants(), zonesVivantes(), emplacementsVivants()];
    await poser();
    expect(brouillon()).toEqual([1, 2, 1, 3]);
    expect(b.placements, 'poser n’écrit rien').toEqual([]);
    expect([batimentsVivants(), zonesVivantes(), emplacementsVivants()]).toEqual(avant);
    expect(nouveaux()).toHaveLength(1);
  });

  it('sans rotation : le bâtiment est à 20 m à l’ouest du centre du plan, qui est au centre de la vue ; cap 90°, dimensions du fichier', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poser();
    const serre = nouveaux()[0];
    expect(serre).toBeDefined();
    if (serre === undefined) return;
    const c = vueCentre();
    expect(Math.abs(nombre(serre, 'data-x') - (c.x - 20))).toBeLessThan(2);
    expect(Math.abs(nombre(serre, 'data-y') - c.y)).toBeLessThan(2);
    expect(nombre(serre, 'data-orientation')).toBeCloseTo(90, 3);
    expect(nombre(serre, 'data-longueur')).toBeCloseTo(40, 3);
    expect(nombre(serre, 'data-largeur')).toBeCloseTo(19.2, 3);
    expect(serre.getAttribute('aria-label') ?? '').toMatch(/^Serre d’essai/);
  });

  it('rotation de 90° : le bâtiment passe à 20 m au nord du centre de la vue, cap 180°', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poser('90');
    const serre = nouveaux()[0];
    expect(serre).toBeDefined();
    if (serre === undefined) return;
    const c = vueCentre();
    expect(Math.abs(nombre(serre, 'data-x') - c.x)).toBeLessThan(2);
    expect(Math.abs(nombre(serre, 'data-y') - (c.y + 20))).toBeLessThan(2);
    expect(nombre(serre, 'data-orientation')).toBeCloseTo(180, 3);
  });

  it('« Abandonner les changements » retire tout, rien n’est écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poser();
    await toucher(bouton(B.abandonner));
    expect(un(TS.brouillon)).toBeNull();
    expect(nouveaux()).toHaveLength(0);
    expect(b.placements).toEqual([]);
  });
});

describe('T95 règle 5 : « Enregistrer » écrit tout en un seul lot, « Annuler » défait tout', () => {
  /** Bâtiments, zones et emplacements vivants de la ferme avant « Enregistrer ». */
  let avantEcriture: [number, number, number] = [0, 0, 0];
  async function importerEtEnregistrer(orientation?: string): Promise<Banc> {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poser(orientation);
    avantEcriture = [batimentsVivants(), zonesVivantes(), emplacementsVivants()];
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre d’essai' AND supprime_le IS NULL") === 1, 'plan écrit');
    return b;
  }

  it('un seul porte.placer : 3 zone_creation, 3 emplacement_creation, 1 bâtiment', async () => {
    const b = await importerEtEnregistrer();
    expect(b.placements).toHaveLength(1);
    const appel = (b.placements[0] ?? []) as Appel;
    expect(appel.filter((c) => c.sorte === 'zone_creation')).toHaveLength(3);
    expect(appel.filter((c) => c.sorte === 'emplacement_creation')).toHaveLength(3);
    expect(appel.filter((c) => c.sorte === 'batiment')).toHaveLength(1);
  });

  it('ordre : la zone parente avant sa sous-zone, chaque zone avant ses planches, la zone abritée avant le bâtiment', async () => {
    const b = await importerEtEnregistrer();
    const appel = (b.placements[0] ?? []) as Appel;
    const rang = (id: string): number => appel.findIndex((c) => c.id === id);
    const zones = appel.filter((c) => c.sorte === 'zone_creation');
    for (const z of zones.filter((c) => c.valeurs?.zone_parente_id != null)) expect(rang(String(z.valeurs?.zone_parente_id))).toBeLessThan(rang(z.id));
    for (const e of appel.filter((c) => c.sorte === 'emplacement_creation')) expect(rang(String(e.valeurs?.zone_id))).toBeLessThan(rang(e.id));
    const bat = appel.find((c) => c.sorte === 'batiment');
    expect(rang(String(bat?.valeurs?.zone_id))).toBeLessThan(rang(bat?.id ?? ''));
  });

  it('en base : le bâtiment avec sa grille et sa zone, les zones avec leur parent et leur type, les planches avec leurs mesures', async () => {
    await importerEtEnregistrer();
    const z1 = lignes("SELECT * FROM zone WHERE nom = 'Plan serre' AND ferme_id = ? AND supprime_le IS NULL", [FERME]);
    expect(z1).toHaveLength(1);
    expect(z1[0]).toMatchObject({ zone_parente_id: null, type_abri: 'serre' });
    const z2 = lignes("SELECT * FROM zone WHERE nom = 'Plan serre 1' AND ferme_id = ? AND supprime_le IS NULL", [FERME]);
    expect(z2).toHaveLength(1);
    expect(z2[0]?.zone_parente_id).toBe(z1[0]?.id);
    const z3 = lignes("SELECT * FROM zone WHERE nom = 'Plan parcelle' AND ferme_id = ? AND supprime_le IS NULL", [FERME]);
    expect(z3[0]).toMatchObject({ zone_parente_id: null, type_abri: 'plein_champ' });
    const bat = lignes("SELECT * FROM batiment WHERE nom = 'Serre d’essai' AND supprime_le IS NULL");
    expect(bat).toHaveLength(1);
    expect(bat[0]).toMatchObject({ ferme_id: FERME, type: 'serre_chapelle', longueur_m: 40, largeur_m: 19.2, hauteur_m: 5, orientation_deg: 90, zone_id: z1[0]?.id, nb_chapelles: 2, nb_troncons: 1, largeur_allee_m: 4.4 });
    const planches = lignes("SELECT * FROM emplacement WHERE ferme_id = ? AND code IN ('S1-1', 'S1-2', 'PC-1') AND supprime_le IS NULL ORDER BY code", [FERME]);
    expect(planches.map((p) => p.code)).toEqual(['PC-1', 'S1-1', 'S1-2']);
    expect(planches.find((p) => p.code === 'S1-1')).toMatchObject({ zone_id: z2[0]?.id, sorte: 'planche', longueur_m: 38, largeur_m: 0.75 });
    expect(planches.find((p) => p.code === 'S1-2')?.zone_id).toBe(z2[0]?.id);
    expect(planches.find((p) => p.code === 'PC-1')).toMatchObject({ zone_id: z3[0]?.id, longueur_m: 9, largeur_m: 1.2 });
    for (const p of planches) expect(p.placement_x_m, `${String(p.code)} placée`).not.toBeNull();
  });

  it('le contour de la parcelle s’écrit (4 sommets, 20 × 10 m), à sa place par rapport au bâtiment : +50 m à l’est, +4,6 m au nord', async () => {
    await importerEtEnregistrer();
    const bat = lignes("SELECT centre_x_m AS x, centre_y_m AS y FROM batiment WHERE nom = 'Serre d’essai' AND supprime_le IS NULL")[0];
    const z3 = lignes("SELECT contour FROM zone WHERE nom = 'Plan parcelle' AND supprime_le IS NULL")[0];
    expect(z3?.contour, 'contour écrit').not.toBeNull();
    const points = JSON.parse(String(z3?.contour)) as { x: number; y: number }[];
    expect(points).toHaveLength(4);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(20, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(10, 2);
    expect((Math.max(...xs) + Math.min(...xs)) / 2 - Number(bat?.x)).toBeCloseTo(50, 2);
    expect((Math.max(...ys) + Math.min(...ys)) / 2 - Number(bat?.y)).toBeCloseTo(4.6, 2);
  });

  it('avec 90° : bâtiment au cap 180°, parcelle à (+4,6 ; −50) du bâtiment, contour toujours de 4 sommets', async () => {
    await importerEtEnregistrer('90');
    const bat = lignes("SELECT centre_x_m AS x, centre_y_m AS y, orientation_deg AS o FROM batiment WHERE nom = 'Serre d’essai' AND supprime_le IS NULL")[0];
    expect(Number(bat?.o)).toBeCloseTo(180, 3);
    const z3 = lignes("SELECT contour FROM zone WHERE nom = 'Plan parcelle' AND supprime_le IS NULL")[0];
    const points = JSON.parse(String(z3?.contour)) as { x: number; y: number }[];
    expect(points).toHaveLength(4);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    expect((Math.max(...xs) + Math.min(...xs)) / 2 - Number(bat?.x)).toBeCloseTo(4.6, 2);
    expect((Math.max(...ys) + Math.min(...ys)) / 2 - Number(bat?.y)).toBeCloseTo(-50, 2);
    // La parcelle tourne avec le plan : 20 m d'est en ouest deviennent 20 m du nord au sud.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20, 2);
  });

  it('« Annuler » après l’enregistrement : un second appel, plus de zone, de planche ni de bâtiment du plan', async () => {
    const b = await importerEtEnregistrer();
    const [bats, zones, emps] = [batimentsVivants(), zonesVivantes(), emplacementsVivants()];
    expect([bats, zones, emps], 'le plan est écrit : +1 bâtiment, +3 zones, +3 planches').toEqual([avantEcriture[0] + 1, avantEcriture[1] + 3, avantEcriture[2] + 3]);
    await attendre(() => un(T.annuler) !== null, '« Annuler » après l’enregistrement');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre d’essai' AND supprime_le IS NULL") === 0, 'plan retiré');
    expect(b.placements, 'l’annulation est un second appel').toHaveLength(2);
    expect(batimentsVivants()).toBe(bats - 1);
    expect(zonesVivantes()).toBe(zones - 3);
    expect(emplacementsVivants()).toBe(emps - 3);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom LIKE 'Plan %' AND supprime_le IS NULL")).toBe(0);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code IN ('S1-1', 'S1-2', 'PC-1') AND supprime_le IS NULL")).toBe(0);
    expect(nouveaux()).toHaveLength(0);
  });
});

describe('T95 relecture : surface_m2 des zones écrites', () => {
  it('zone abritée : l’aire du bâtiment ; case de serre : l’aire de la case ; parcelle : l’aire de son contour (jamais le contour ignoré du fichier)', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poser();
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && zonesVivantes() > 0 && compte("SELECT count(*) AS n FROM zone WHERE nom = 'Plan parcelle'") === 1, 'plan écrit');
    const surface = (nom: string): number => Number(lignes('SELECT surface_m2 AS s FROM zone WHERE nom = ? AND supprime_le IS NULL', [nom])[0]?.s);
    expect(surface('Plan serre')).toBeCloseTo(768, 3);
    expect(surface('Plan serre 1')).toBeCloseTo(384, 3);
    expect(surface('Plan parcelle')).toBeCloseTo(200, 3);
  });
});

describe('T95 relecture : refus dès l’aperçu, avertissement, limites', () => {
  it.each([['0', 0], ['0,4 mm', 0.0004]])('une hauteur de %s (arrondie à 0 au millimètre) est refusée dès l’aperçu', async (_nom, hauteurM) => {
    const b = await ouvrir();
    const o = planFictif();
    el(o, 'batiments', 0).hauteurM = hauteurM;
    await ouvrirEtChoisir(o);
    expect(texte(un(TI.erreurs))).toMatch(/hauteur/i);
    expect(un(TI.nom)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('un élément à plus de 5 000 m de l’origine après la pose : « Poser » désactivé, avec un message qui le dit', async () => {
    await ouvrir();
    const loin = (ref: string, nom: string, x: number, y: number): Objet => ({ ref, nom, type: 'hangar', x, y, longueurM: 10, largeurM: 5, hauteurM: 3, orientationDeg: 0 });
    await ouvrirEtChoisir({ format: 'planifications/plan', version: 1, nom: 'Plan étendu', batiments: [loin('a', 'Nord-est', 4000, 4000), loin('b', 'Sud-ouest', -4000, -4000)], zones: [], planches: [] });
    expect(un(TI.nom), 'aperçu affiché : le fichier est lisible').not.toBeNull();
    expect(desactive(bouton(BI.poser, fiche()))).toBe(true);
    expect(texte(un(TI.aide))).toMatch(/5[\s\u00a0\u202f]?000 m/);
  });

  /** Une parcelle de 20 × 10 m centrée en (xZone ; 0) et une planche de cette zone centrée en (xPlanche ; 0). */
  const parcelleEtPlanche = (xZone: number, xPlanche: number): Objet => ({
    format: 'planifications/plan',
    version: 1,
    nom: 'Plan étiré',
    batiments: [],
    zones: [{ ref: 'z', nom: 'Parcelle étirée', typeAbri: 'plein_champ', contour: [[xZone - 10, -5], [xZone + 10, -5], [xZone + 10, 5], [xZone - 10, 5]] }],
    planches: [{ zone: 'z', code: 'P1', x: xPlanche, y: 0, longueurM: 9, largeurM: 1.2, orientationDeg: 0 }],
  });

  it('une planche à 6 000 m du centre de SA zone (comme la porte, ligne.ts) : « Poser » désactivé, même si tout reste à moins de 5 000 m de l’origine', async () => {
    await ouvrir();
    await ouvrirEtChoisir(parcelleEtPlanche(-3000, 3000));
    expect(un(TI.nom), 'aperçu affiché : le fichier est lisible').not.toBeNull();
    expect(desactive(bouton(BI.poser, fiche()))).toBe(true);
    expect(texte(un(TI.aide))).toMatch(/5[\s\u00a0\u202f]?000 m/);
  });

  it('témoin : la même planche à 4 000 m du centre de sa zone est permise', async () => {
    await ouvrir();
    await ouvrirEtChoisir(parcelleEtPlanche(-2000, 2000));
    expect(un(TI.nom)).not.toBeNull();
    expect(desactive(bouton(BI.poser, fiche()))).toBe(false);
  });

  it('le plan du test, posé au centre de la vue, reste dans les 5 000 m : « Poser » actif, aucun avertissement de planche', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    expect(desactive(bouton(BI.poser, fiche()))).toBe(false);
    expect(un(TI.avertissement)).toBeNull();
  });

  it('une planche hors de la case de sa zone, une autre hors du contour de sa parcelle : un avertissement avec le compte (2), non bloquant', async () => {
    const b = await ouvrir();
    const o = planFictif();
    (o.planches as Objet[]).push(
      { zone: 'z2', code: 'S1-3', x: 20, y: 15, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
      { zone: 'z3', code: 'PC-2', x: 100, y: 5, longueurM: 9, largeurM: 1.2, orientationDeg: 0 },
    );
    await ouvrirEtChoisir(o);
    const a = un(TI.avertissement);
    expect(a, 'avertissement affiché').not.toBeNull();
    expect(a?.getAttribute('data-planches')).toBe('2');
    expect(texte(a)).toMatch(/2 planches/);
    expect(un(TI.erreurs)).toBeNull();
    expect(desactive(bouton(BI.poser, fiche()))).toBe(false);
    await poser();
    expect(brouillon()).toEqual([1, 2, 1, 5]);
    expect(b.placements).toEqual([]);
  });

  it('500 zones de 200 points ["",""] : au plus 31 lignes d’erreur à l’écran, la dernière « et N autres erreurs »', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    const contour = `[${Array.from({ length: 200 }, () => '["",""]').join(',')}]`;
    const zones = Array.from({ length: 500 }, (_x, i) => `{"ref":"z${String(i)}","nom":"Zone ${String(i)}","contour":${contour}}`).join(',');
    await choisir(`{"format":"planifications/plan","version":1,"nom":"x","batiments":[],"zones":[${zones}],"planches":[]}`);
    await attendre(() => un(TI.erreurs) !== null, 'erreurs affichées');
    const dits = messages();
    expect(dits.length).toBeLessThanOrEqual(31);
    expect(dits.at(-1)).toMatch(/^et \d+ autres erreurs$/);
  }, 30_000);
});

describe('T95 relecture : la fiche ne reprend pas le CSS de la barre du téléphone', () => {
  // placement.css:560-574 : `.pl-barre:not(.pl-barre-colonne) .pl-bouton` et `… .pl-aide` visent les boutons de la barre du doigt.
  const SELECTEURS = ['.pl-barre:not(.pl-barre-colonne) .pl-bouton', '.pl-barre:not(.pl-barre-colonne) .pl-aide'] as const;

  /** Fait comme sur un téléphone : la barre perd `pl-barre-colonne`. Rend les éléments de `fenetre` que ces règles atteindraient. */
  function atteints(fenetre: HTMLElement): string[] {
    for (const barre of document.querySelectorAll('.pl-barre')) barre.classList.remove('pl-barre-colonne');
    return [...fenetre.querySelectorAll<HTMLElement>('.pl-bouton, .pl-aide')].filter((e) => SELECTEURS.some((sel) => e.matches(sel))).map((e) => `${e.tagName.toLowerCase()}.${e.className}`);
  }

  it('la fiche « Importer un plan » (étape du fichier, puis aperçu avec ses boutons et son aide) n’est atteinte par aucune des deux règles', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    expect(atteints(fiche())).toEqual([]);
    await choisirPlan(planFictif());
    await attendre(() => un(TI.nom) !== null, 'aperçu');
    expect(atteints(fiche())).toEqual([]);
    expect(fiche().querySelectorAll('.pl-bouton, .pl-aide').length, 'la fiche porte bien des boutons et de l’aide').toBeGreaterThan(0);
  });

  it('le formulaire « Nouveau bâtiment » non plus', async () => {
    await ouvrir();
    await toucher(bouton(B.ajouter));
    await toucher(bouton(B.batiment));
    const f = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => nomAccessible(d) === 'Nouveau bâtiment');
    expect(f, 'formulaire « Nouveau bâtiment »').toBeDefined();
    if (f === undefined) return;
    expect(atteints(f)).toEqual([]);
  });

  it('témoin : les règles atteignent bien un bouton de la barre quand elle n’est pas en colonne', async () => {
    await ouvrir();
    for (const barre of document.querySelectorAll('.pl-barre')) barre.classList.remove('pl-barre-colonne');
    const boutonsBarre = [...document.querySelectorAll<HTMLElement>('.pl-barre .pl-bouton')];
    expect(boutonsBarre.some((e) => e.matches(SELECTEURS[0]))).toBe(true);
  });
});

describe('T95 : un nom qui ressemble à du HTML s’affiche tel quel, comme du texte', () => {
  const NOM = '<img src=x onerror=window.__xss=1>';

  it('dans l’aperçu : le texte exact, aucun élément <img> créé, aucun script exécuté', async () => {
    await ouvrir();
    const o = planFictif(NOM);
    el(o, 'zones', 2).nom = NOM;
    await ouvrirEtChoisir(o);
    expect(un(TI.nom)?.textContent).toBe(NOM);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(fiche().querySelector('img')).toBeNull();
    expect(Reflect.get(window, '__xss')).toBeUndefined();
  });

  it('au brouillon, puis écrit tel quel en base', async () => {
    const b = await ouvrir();
    const o = planFictif();
    el(o, 'batiments', 0).nom = NOM;
    el(o, 'zones', 2).nom = NOM;
    await ouvrirEtChoisir(o);
    await poser();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(nouveaux()[0]?.getAttribute('aria-label') ?? '').toContain(NOM);
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && compte('SELECT count(*) AS n FROM batiment WHERE nom = ?', [NOM]) === 1, 'plan écrit');
    expect(compte('SELECT count(*) AS n FROM zone WHERE nom = ?', [NOM])).toBe(1);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(Reflect.get(window, '__xss')).toBeUndefined();
  });
});

describe('T95 règle 6 : hors de l’appli, rien', () => {
  it('lire, aperçu, poser, enregistrer : aucun fetch, aucun XMLHttpRequest, aucun sendBeacon, aucune écriture dans le stockage du navigateur', async () => {
    const b = await ouvrir();
    await attendre(() => un(T.plan) !== null || un(T.fondNeutre) !== null || un(T.editeur) !== null, 'éditeur prêt');
    const fetchEspion = vi.spyOn(globalThis, 'fetch');
    const envoyer = vi.spyOn(XMLHttpRequest.prototype, 'send');
    const balise = typeof navigator.sendBeacon === 'function' ? vi.spyOn(navigator, 'sendBeacon') : null;
    const stockage = vi.spyOn(Storage.prototype, 'setItem');
    await ouvrirEtChoisir();
    await poser();
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1, 'plan écrit');
    expect(fetchEspion).not.toHaveBeenCalled();
    expect(envoyer).not.toHaveBeenCalled();
    if (balise !== null) expect(balise).not.toHaveBeenCalled();
    expect(stockage).not.toHaveBeenCalled();
  });
});
