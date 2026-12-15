// @vitest-environment happy-dom
/**
 * Tests d'acceptation T99 — calage d'un plan importé en deux taps sur la photo (docs/backlog/T99-calage-deux-points.md, règles 2 à 5), rendu pour de vrai
 * (happy-dom), base mémoire, vraie porte. Contrat de l'écran : ./test/contrat-import.ts (section T99) ; cœur : packages/core/src/placement/plan-prepare-reperes.test.ts.
 *
 * Ferme de test : celle du placement avec `origine` (« Hangar », « Serre M1 »). Plan de test (fictif), repères « coin ouest » (0 ; 0) et « coin est » (21,5 ; 0) ;
 * bâtiments « Serre test » (0 ; 0) et « Serre est » (21,5 ; 0) — sur les repères — et « Serre sud » (0 ; 30), 30 m AU SUD de « Serre test » ; tous en 40 × 9,6 m, cap 90°.
 * Les touchers sont des clics sur la carte, comme T61 (« Tracer un chemin ») : (300 ; 400) puis (400 ; 400) px = 100 px vers l'est = 21,4782 m (0,214782 m/px à
 * ce zoom) : k = 21,4782 / 21,5 = 0,99899, pas d'avertissement. Vers le nord (300 ; 400) puis (300 ; 300) : l'est du plan devient le nord, rotation −90°.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { aBouton, aChamp, attendre, bouton, desactive, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B, TESTID_SERRE as TS } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, CHOIX_CALAGE, TESTID_IMPORT as TI, VALEUR_DEUX_POINTS } from './test/contrat-import.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, HANGAR, SERRE, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-10-30T08:00:00.000Z');
/** m/px au zoom 19, à 44° N (T61). */
const MPP_19 = 0.214782;
const K = (100 * MPP_19) / 21.5;

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Objet = Record<string, unknown>;
type Ligne = Readonly<Record<string, string | number | null>>;
type Appel = readonly { readonly sorte: string; readonly id: string }[];

const bat = (ref: string, nom: string, x: number, y: number): Objet => ({ ref, nom, type: 'hangar', x, y, longueurM: 40, largeurM: 9.6, hauteurM: 4, orientationDeg: 90 });
/** `xEst` : x du repère « coin est » (21,5 : k ≈ 1 ; 100 : k ≈ 0,21, refusé ; 20 : k ≈ 1,07, avertissement). */
const planDeuxPoints = (xEst = 21.5): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom: 'Plan à deux points',
  reperes: [{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: xEst, y: 0 }],
  batiments: [bat('a', 'Serre test', 0, 0), bat('e', 'Serre est', 21.5, 0), { ...bat('s', 'Serre sud', 0, 30), type: 'serre_chapelle', grille: { nb_chapelles: 2, nb_troncons: 1, largeur_allee_m: 100 } }],
  zones: [],
  planches: [],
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
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const nombre = (e: Element | null, a: string): number => Number(e?.getAttribute(a));
const nouveaux = (): HTMLElement[] => tous(T.batiment).filter((e) => ![SERRE, HANGAR].includes(e.getAttribute('data-id') ?? ''));
const parNom = (nom: string): HTMLElement | undefined => nouveaux().find((e) => (e.getAttribute('aria-label') ?? '').startsWith(nom));
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => banc?.base.lireDirect<Ligne>(sql, p) ?? [];
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  expect(f, 'la fiche « Importer un plan » est ouverte').not.toBeNull();
  if (f === null) throw new Error('fiche absente');
  return f;
};
const bandeau = (): string => texte(un(TI.bandeau));

async function ouvrir(): Promise<Banc> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true });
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
  await deverrouiller();
  return b;
}

async function choisir(contenu: string): Promise<void> {
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([contenu], 'plan.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
async function ouvrirEtChoisir(o: Objet = planDeuxPoints()): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
  await choisir(JSON.stringify(o));
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu (aperçu ou erreurs)');
}
async function poserEnDeuxPoints(): Promise<void> {
  await toucher(bouton(/^Poser/, fiche()));
  await attendre(() => un(TI.fiche) === null && un(TI.bandeau) !== null, 'bandeau de calage');
}

async function pointeur(el: Element, type: 'pointerdown' | 'pointerup', x: number, y: number): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }));
    await Promise.resolve();
  });
  await unTour();
}
async function toucherCarte(x: number, y: number): Promise<void> {
  const plan = un(T.plan);
  expect(plan, 'plan-placement affiché').not.toBeNull();
  if (plan === null) return;
  await pointeur(plan, 'pointerdown', x, y);
  await pointeur(plan, 'pointerup', x, y);
  await act(async () => {
    plan.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
    await Promise.resolve();
  });
  await unTour();
}
const VERS_L_EST = [{ x: 300, y: 400 }, { x: 400, y: 400 }] as const;
const VERS_LE_NORD = [{ x: 300, y: 400 }, { x: 300, y: 300 }] as const;
async function deuxTouchers(t: readonly [{ x: number; y: number }, { x: number; y: number }] = VERS_L_EST): Promise<void> {
  await toucherCarte(t[0].x, t[0].y);
  await toucherCarte(t[1].x, t[1].y);
}
const brouillon = (): number[] => {
  const b = un(TS.brouillon);
  expect(b, 'élément brouillon-serre').not.toBeNull();
  return b === null ? [] : ['data-batiments', 'data-zones', 'data-sous-zones', 'data-emplacements'].map((a) => nombre(b, a));
};

describe('T99 règle 2 : « 2 points sur la photo » est le choix par défaut', () => {
  it('« Caler sur » propose « 2 points sur la photo » (choisi), puis « Centre de la vue » ; pas de champ d’orientation ni de « Retourner »', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    const choix = liste(CI.calage, fiche());
    expect([...choix.options].map((o) => o.textContent.trim())).toEqual([CHOIX_CALAGE.deuxPoints, CHOIX_CALAGE.centre]);
    expect(choix.value).toBe(VALEUR_DEUX_POINTS);
    expect(aChamp(CI.orientation, fiche())).toBe(false);
    expect(aBouton(BI.retourner, fiche())).toBe(false);
    expect(desactive(bouton(/^Poser/, fiche()))).toBe(false);
  });

  it('un fichier SANS clé `reperes` mais avec un bâtiment : l’option « 2 points sur la photo » est proposée (repères par défaut) mais pas choisie ; les choix de T95 ne changent pas', async () => {
    await ouvrir();
    const o = planDeuxPoints();
    delete o.reperes;
    await ouvrirEtChoisir(o);
    const choix = liste(CI.calage, fiche());
    expect([...choix.options].map((x) => x.textContent.trim())).toEqual([CHOIX_CALAGE.deuxPoints, CHOIX_CALAGE.centre]);
    expect(choix.value).toBe('');
    expect(aChamp(CI.orientation, fiche())).toBe(true);
    expect(aBouton(BI.poser, fiche())).toBe(true);
  });

  it('un plan sans bâtiment ni repères (une zone seule) : pas de « 2 points sur la photo », « Centre de la vue » comme avant', async () => {
    await ouvrir();
    const o: Objet = { format: 'planifications/plan', version: 1, nom: 'Une zone', zones: [{ ref: 'z', nom: 'Parcelle seule', typeAbri: 'plein_champ', contour: [[0, 0], [20, 0], [20, 10], [0, 10]] }], batiments: [], planches: [] };
    await ouvrirEtChoisir(o);
    expect(un(TI.calage) === null || liste(CI.calage, fiche()).value === '').toBe(true);
    expect(aChamp(CI.orientation, fiche())).toBe(true);
  });

  it('« Centre de la vue » reste possible : le champ d’orientation revient et « Poser » pose tout de suite, sans bandeau', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await remplir(liste(CI.calage, fiche()), '');
    expect(aChamp(CI.orientation, fiche())).toBe(true);
    await toucher(bouton(/^Poser/, fiche()));
    await attendre(() => un(TI.fiche) === null, 'fiche fermée');
    expect(un(TI.bandeau)).toBeNull();
    expect(nouveaux()).toHaveLength(3);
  });
});

describe('T99 règle 3 : les deux taps', () => {
  it('« Poser » ferme la fiche et affiche « Touchez sur la photo : coin ouest » ; rien n’est posé ni sélectionné ; rien d’écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    expect(bandeau()).toContain('Touchez sur la photo : coin ouest');
    expect(aBouton(BI.abandonner, un(TI.bandeau) ?? document.body)).toBe(true);
    expect(nouveaux()).toHaveLength(0);
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('au premier toucher : « Touchez : coin est » ; toujours rien de posé ni de sélectionné', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await toucherCarte(VERS_L_EST[0].x, VERS_L_EST[0].y);
    expect(bandeau()).toContain('Touchez : coin est');
    expect(bandeau()).not.toContain('Touchez sur la photo');
    expect(nouveaux()).toHaveLength(0);
    expect(tous(T.batiment).filter((e) => e.getAttribute('aria-pressed') === 'true')).toHaveLength(0);
    expect(un(TS.brouillon)).toBeNull();
  });

  it('avec les repères par défaut (fichier sans `reperes`, option choisie à la main), le bandeau nomme les bouts du plus grand bâtiment (« bout ouest de Grande serre », « bout est de Grande serre »)', async () => {
    await ouvrir();
    const o: Objet = { format: 'planifications/plan', version: 1, nom: 'Plan simple', batiments: [bat('g', 'Grande serre', 0, 0)], zones: [], planches: [] };
    await ouvrirEtChoisir(o);
    await remplir(liste(CI.calage, fiche()), VALEUR_DEUX_POINTS);
    await poserEnDeuxPoints();
    expect(bandeau()).toContain('Touchez sur la photo : bout ouest de Grande serre');
    await toucherCarte(300, 400);
    expect(bandeau()).toContain('Touchez : bout est de Grande serre');
  });

  it('au second toucher, le plan se pose : le bandeau disparaît, brouillon de 3 bâtiments, rien d’écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers();
    await attendre(() => un(TI.bandeau) === null, 'bandeau fermé');
    expect(nouveaux()).toHaveLength(3);
    expect(brouillon()[0]).toBe(3);
    expect(b.placements).toEqual([]);
  });

  it('touchers vers l’est : « Serre est » à 21,478 m à l’est de « Serre test » (à l’échelle, k ≈ 0,999), « Serre sud » à 30·k m au sud, caps 90°, 40·k × 9,6·k m', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers(VERS_L_EST);
    const [a, e, s] = [parNom('Serre test'), parNom('Serre est'), parNom('Serre sud')];
    expect(nombre(e ?? null, 'data-x') - nombre(a ?? null, 'data-x')).toBeCloseTo(100 * MPP_19, 1);
    expect(nombre(e ?? null, 'data-y') - nombre(a ?? null, 'data-y')).toBeCloseTo(0, 1);
    expect(nombre(s ?? null, 'data-x') - nombre(a ?? null, 'data-x')).toBeCloseTo(0, 1);
    expect(nombre(s ?? null, 'data-y') - nombre(a ?? null, 'data-y')).toBeCloseTo(-30 * K, 1);
    expect(nombre(a ?? null, 'data-orientation')).toBeCloseTo(90, 1);
    expect(nombre(a ?? null, 'data-longueur')).toBeCloseTo(40 * K, 1);
    expect(nombre(a ?? null, 'data-largeur')).toBeCloseTo(9.6 * K, 1);
  });

  it('touchers vers le nord : le plan tourne de −90° : « Serre est » à 21,478 m au nord, « Serre sud » à 30·k m à l’est, caps 0°', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers(VERS_LE_NORD);
    const [a, e, s] = [parNom('Serre test'), parNom('Serre est'), parNom('Serre sud')];
    expect(nombre(e ?? null, 'data-x') - nombre(a ?? null, 'data-x')).toBeCloseTo(0, 1);
    expect(nombre(e ?? null, 'data-y') - nombre(a ?? null, 'data-y')).toBeCloseTo(100 * MPP_19, 1);
    expect(nombre(s ?? null, 'data-x') - nombre(a ?? null, 'data-x')).toBeCloseTo(30 * K, 1);
    expect(nombre(s ?? null, 'data-y') - nombre(a ?? null, 'data-y')).toBeCloseTo(0, 1);
    const cap = nombre(a ?? null, 'data-orientation');
    expect(Math.min(cap, 360 - cap)).toBeCloseTo(0, 1);
  });

  it('l’échelle : écart de plus de 2 % (repère à 20 m, touchers à 21,478 m : ×1,07) : « Plan mis à l’échelle ×1,07 », non bloquant ; sinon rien à signaler', async () => {
    await ouvrir();
    await ouvrirEtChoisir(planDeuxPoints(20));
    await poserEnDeuxPoints();
    await deuxTouchers();
    expect(texte(un(TI.echelle))).toMatch(/Plan mis à l.échelle ×1,07/);
    expect(nouveaux()).toHaveLength(3);
  });

  it('pas d’avertissement d’échelle à ×0,999', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers();
    expect(un(TI.echelle)).toBeNull();
  });

  it('échelle hors de 0,8 à 1,25 (repère à 100 m, touchers à 21,478 m : ×0,21) : rien n’est posé, le message dit « recommencez », le bandeau revient à la première étape', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir(planDeuxPoints(100));
    await poserEnDeuxPoints();
    await deuxTouchers();
    expect(un(TI.refusCalage)?.getAttribute('role')).toBe('alert');
    expect(texte(un(TI.refusCalage))).toMatch(/Les deux points touchés ne correspondent pas au plan \(échelle ×0,21\) : recommencez/);
    expect(nouveaux()).toHaveLength(0);
    expect(un(TS.brouillon)).toBeNull();
    expect(bandeau()).toContain('Touchez sur la photo : coin ouest');
    expect(b.placements).toEqual([]);
  });
});

describe('T99 : « Abandonner »', () => {
  it('à la première étape : le bandeau disparaît, rien n’est posé ni écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await toucher(bouton(BI.abandonner, un(TI.bandeau) ?? document.body));
    expect(un(TI.bandeau)).toBeNull();
    expect(nouveaux()).toHaveLength(0);
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('à la seconde étape (un toucher fait) : de même, et un nouvel import repart de zéro', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await toucherCarte(VERS_L_EST[0].x, VERS_L_EST[0].y);
    await toucher(bouton(BI.abandonner, un(TI.bandeau) ?? document.body));
    expect(un(TI.bandeau)).toBeNull();
    expect(nouveaux()).toHaveLength(0);
    expect(b.placements).toEqual([]);
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    expect(bandeau()).toContain('Touchez sur la photo : coin ouest');
  });

  it('après « Abandonner », un clic sur la carte ne pose plus rien', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await toucher(bouton(BI.abandonner, un(TI.bandeau) ?? document.body));
    await deuxTouchers();
    expect(nouveaux()).toHaveLength(0);
  });
});

describe('T99 règle 5 : « Enregistrer » puis « Annuler »', () => {
  async function poserEtEnregistrer(): Promise<Banc> {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers();
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && lignes("SELECT id FROM batiment WHERE nom LIKE 'Serre %' AND supprime_le IS NULL AND nom IN ('Serre test', 'Serre est', 'Serre sud')").length === 3, 'plan écrit');
    return b;
  }

  it('un seul porte.placer de 3 bâtiments ; en base, les positions suivent les deux touchers (écarts de 21,478 m et de 29,97 m)', async () => {
    const b = await poserEtEnregistrer();
    const appel = (b.placements[0] ?? []) as Appel;
    expect(appel.filter((c) => c.sorte === 'batiment')).toHaveLength(3);
    const c = (nom: string): Ligne | undefined => lignes('SELECT centre_x_m AS x, centre_y_m AS y, longueur_m AS l, largeur_m AS w, orientation_deg AS o FROM batiment WHERE nom = ? AND supprime_le IS NULL', [nom])[0];
    const [a, e, s] = [c('Serre test'), c('Serre est'), c('Serre sud')];
    expect(Number(e?.x) - Number(a?.x)).toBeCloseTo(100 * MPP_19, 2);
    expect(Number(s?.y) - Number(a?.y)).toBeCloseTo(-30 * K, 2);
    expect(Number(a?.l)).toBeCloseTo(40 * K, 2);
    expect(Number(a?.w)).toBeCloseTo(9.6 * K, 2);
    expect(Number(a?.o)).toBeCloseTo(90, 2);
    const g = lignes("SELECT nb_chapelles AS c, nb_troncons AS t, largeur_allee_m AS al FROM batiment WHERE nom = 'Serre sud' AND supprime_le IS NULL")[0];
    expect(g?.c).toBe(2);
    expect(g?.t).toBe(1);
    expect(Number(g?.al), 'la largeur d’allée suit l’échelle (100 m × 0,999)').toBeCloseTo(100 * K, 1);
  });

  it('« Annuler l’enregistrement » : un second appel, les 3 bâtiments importés disparaissent, les deux bâtiments de la ferme restent', async () => {
    const b = await poserEtEnregistrer();
    await attendre(() => un(T.annuler) !== null, '« Annuler » après l’enregistrement');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => lignes("SELECT id FROM batiment WHERE nom IN ('Serre test', 'Serre est', 'Serre sud') AND supprime_le IS NULL").length === 0, 'plan retiré');
    expect(b.placements).toHaveLength(2);
    expect(lignes('SELECT id FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL', [FERME])).toHaveLength(2);
    expect(nouveaux()).toHaveLength(0);
  });
});

describe('T99 relecture : geste concurrent', () => {
  const raisonDe = (b: HTMLElement): string => {
    const ids = (b.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x !== '');
    return ids.map((i) => texte(document.getElementById(i))).join(' ');
  };

  it('pendant l’attente des deux touchers, « Ajouter » est désactivé avec une raison ; après « Abandonner », il est de nouveau permis', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    const ajouter = bouton(B.ajouter);
    expect(desactive(ajouter)).toBe(true);
    expect(raisonDe(ajouter), 'la raison du blocage').toMatch(/calage|touch|termin|abandon|trac/i);
    await toucher(bouton(BI.abandonner, un(TI.bandeau) ?? document.body));
    expect(desactive(bouton(B.ajouter))).toBe(false);
  });

  it('une fois le plan posé, « Ajouter » est de nouveau permis', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poserEnDeuxPoints();
    await deuxTouchers();
    expect(desactive(bouton(B.ajouter))).toBe(false);
  });

  it('pendant un vrai tracé de chemin, « Ajouter » est désactivé avec une raison', async () => {
    await ouvrir();
    await toucher(bouton('Tracer un chemin'));
    await attendre(() => un('chemin-edition')?.getAttribute('data-etat') === 'trace', 'tracé ouvert');
    const ajouter = bouton(B.ajouter);
    expect(desactive(ajouter)).toBe(true);
    expect(raisonDe(ajouter)).toMatch(/chemin|trac|termin/i);
  });

  it('un tracé de chemin en cours : « Poser » en deux points ne démarre pas, il dit « Terminez ou abandonnez d’abord le chemin en cours » ; le chemin reste intact', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    // Le tracé démarre derrière la fiche (clics directs sur les éléments) : c'est le cas qu'une fiche déjà ouverte rend possible.
    await act(async () => {
      bouton('Tracer un chemin').click();
      await Promise.resolve();
    });
    await attendre(() => un('chemin-edition')?.getAttribute('data-etat') === 'trace', 'tracé ouvert derrière la fiche');
    await toucherCarte(300, 400);
    await toucherCarte(400, 400);
    await attendre(() => tous('point-chemin').length === 2, 'deux points de chemin posés');
    await toucher(bouton(/^Poser/, fiche()));
    expect(texte(document.body)).toMatch(/Terminez ou abandonnez d.abord le chemin en cours/);
    expect(un(TI.bandeau)).toBeNull();
    expect(tous('point-chemin')).toHaveLength(2);
    expect(un('chemin-edition')?.getAttribute('data-etat')).toBe('trace');
    expect(nouveaux()).toHaveLength(0);
    expect(b.placements).toEqual([]);
  });
});

describe('T99 relecture : repères par défaut trop courts, plafond après l’échelle', () => {
  it('un fichier sans `reperes` dont le plus grand bâtiment fait 8 m : « 2 points sur la photo » n’est pas proposé', async () => {
    await ouvrir();
    const o: Objet = { format: 'planifications/plan', version: 1, nom: 'Petit', batiments: [{ ...bat('c', 'Cabane', 0, 0), longueurM: 8, largeurM: 6 }], zones: [], planches: [] };
    await ouvrirEtChoisir(o);
    expect(un(TI.calage) === null || ![...liste(CI.calage, fiche()).options].some((x) => x.textContent.trim() === CHOIX_CALAGE.deuxPoints)).toBe(true);
  });

  it('un bâtiment de 480 m posé à ×1,1 (528 m) dépasse le plafond de l’appli : rien n’est posé, le refus nomme 500 m, rien n’est écrit', async () => {
    const b = await ouvrir();
    const o = planDeuxPoints(100);
    Object.assign((o.batiments as Objet[])[0] ?? {}, { longueurM: 480 });
    await ouvrirEtChoisir(o);
    await poserEnDeuxPoints();
    // 512 px vers l'est = 109,97 m pour des repères à 100 m : k = 1,0997 (×1,1).
    await toucherCarte(100, 400);
    await toucherCarte(612, 400);
    expect(un(TI.refusCalage)?.getAttribute('role')).toBe('alert');
    expect(texte(un(TI.refusCalage))).toMatch(/500/);
    expect(nouveaux()).toHaveLength(0);
    expect(un(TS.brouillon)).toBeNull();
    expect(b.placements).toEqual([]);
  });
});
