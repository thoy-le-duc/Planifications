// @vitest-environment happy-dom
/**
 * Tests d'acceptation T96 — importer un plan calé sur un bâtiment déjà placé (docs/backlog/T96-caler-import.md, règles 1 à 5), rendu pour de
 * vrai (happy-dom), base mémoire, vraie porte. Contrat de l'écran : ./test/contrat-import.ts (section T96). Cœur : plan-prepare-cale.test.ts.
 *
 * Ferme de test : celle du placement avec `origine` et `triTunnel` : bâtiment « Tri-tunnel » (serre tunnel 40 × 28,8 m, centre (200 ; 60), cap 0°)
 * qui abrite la zone « Tri-tunnel » et ses sous-zones « Manon 1 » à « Manon 3 » (9 planches non placées), « Hangar », « Serre M1 », « Tunnel 1 »…
 *
 * Plan de test (fictif), repère du fichier (x est, y sud) :
 *   - bâtiment « Tri-tunnel » (ref bt) : centre (100 ; 100), 40 × 28,8 m, cap 90°, sans zone : DÉJÀ dans la ferme, c'est le bâtiment de calage ;
 *   - bâtiment « Serre neuve » : centre (100 ; 140), 40 × 19,2 m, cap 90°, grille 2 chapelles × 1 tronçon, abrite la zone « Serre neuve » ;
 *   - zones « Manon 1 », « Manon 2 », « Manon 3 » (DÉJÀ dans la ferme), « Serre neuve », sa sous-zone « Serre neuve 1 », et « Parcelle neuve »
 *     (plein champ, 20 × 10 m, centre (170 ; 105)) ;
 *   - planches « M1-1» (Manon 1) et « M3-1 » (Manon 3) : écartées avec leur zone ; « N1 », « N2 » (Serre neuve 1) et « PN » (Parcelle neuve) : créées.
 * Déjà présents : 4 éléments (« Tri-tunnel » et 3 Manon). Créés : 1 bâtiment, 3 zones, 3 planches.
 *
 * Calage : r = cap ferme − cap plan = 0 − 90 = −90°, pivot (100 ; 100) → (200 ; 60). « Serre neuve » est à 40 m au sud du pivot :
 *   (200 + (−40)·sin(−90°) ; 60) = (240 ; 60), cap 90 − 90 = 0°. Retournée (r = 90°) : (160 ; 60), cap 180°.
 *   « Parcelle neuve » : écart (est 70, nord −5) → centre (205 ; 130), et ses 20 × 10 m deviennent 10 (est-ouest) × 20 (nord-sud).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { aBouton, aChamp, attendre, bouton, champ, desactive, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B, TESTID_SERRE as TS } from './test/contrat-serre.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI } from './test/contrat-import.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, HANGAR, MANON, MANON_PLANCHES, SAISON, SERRE, TRI_TUNNEL, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-10-30T08:00:00.000Z');

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Objet = Record<string, unknown>;
type Ligne = Readonly<Record<string, string | number | null>>;
type Appel = readonly { readonly sorte: string; readonly id: string; readonly valeurs?: Record<string, unknown> }[];

function el(o: Objet, cle: 'batiments' | 'zones' | 'planches', i: number): Objet {
  const l = o[cle];
  const e = Array.isArray(l) ? (l as Objet[])[i] : undefined;
  if (e === undefined) throw new Error(`${cle}[${String(i)}] absent`);
  return e;
}

const carre = (x: number, y: number): number[][] => [[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]];
const planCale = (): Objet => ({
  format: 'planifications/plan',
  version: 1,
  nom: 'Plan calé d’essai',
  batiments: [
    { ref: 'bt', nom: 'Tri-tunnel', type: 'serre_tunnel', x: 100, y: 100, longueurM: 40, largeurM: 28.8, hauteurM: 4, orientationDeg: 90 },
    { ref: 'bn', nom: 'Serre neuve', type: 'serre_chapelle', x: 100, y: 140, longueurM: 40, largeurM: 19.2, hauteurM: 5, orientationDeg: 90, zone: 'zn', grille: { nb_chapelles: 2, nb_troncons: 1, largeur_allee_m: 4.4 } },
  ],
  zones: [
    { ref: 'zm1', nom: 'Manon 1', contour: carre(0, 0) },
    { ref: 'zm2', nom: 'Manon 2', contour: carre(20, 0) },
    { ref: 'zm3', nom: 'Manon 3', contour: carre(40, 0) },
    { ref: 'zn', nom: 'Serre neuve', typeAbri: 'serre', contour: [[80, 130.4], [120, 130.4], [120, 149.6], [80, 149.6]] },
    { ref: 'zn1', nom: 'Serre neuve 1', parent: 'zn', contour: [[80, 130.4], [120, 130.4], [120, 140], [80, 140]] },
    { ref: 'zp', nom: 'Parcelle neuve', typeAbri: 'plein_champ', contour: [[160, 100], [180, 100], [180, 110], [160, 110]] },
  ],
  planches: [
    { zone: 'zm1', code: 'M1-1', x: 5, y: 5, longueurM: 8, largeurM: 0.75, orientationDeg: 0 },
    { zone: 'zm3', code: 'M3-1', x: 45, y: 5, longueurM: 8, largeurM: 0.75, orientationDeg: 0 },
    { zone: 'zn1', code: 'N1', x: 90, y: 135, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
    { zone: 'zn1', code: 'N2', x: 110, y: 135, longueurM: 38, largeurM: 0.75, orientationDeg: 90 },
    { zone: 'zp', code: 'PN', x: 170, y: 105, longueurM: 9, largeurM: 1.2, orientationDeg: 0 },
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
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const nombre = (e: Element, attribut: string): number => Number(e.getAttribute(attribut));
const nouveaux = (): HTMLElement[] => tous(T.batiment).filter((e) => ![SERRE, HANGAR, TRI_TUNNEL].includes(e.getAttribute('data-id') ?? ''));
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => banc?.base.lireDirect<Ligne>(sql, p) ?? [];
const compte = (sql: string, p: readonly unknown[] = []): number => Number(lignes(sql, p)[0]?.n ?? -1);
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  expect(f, 'la fiche « Importer un plan » est ouverte').not.toBeNull();
  if (f === null) throw new Error('fiche absente');
  return f;
};
const poserCale = (): HTMLElement => bouton(/^Poser/, fiche());

const HORO = '2026-01-01T08:00:00.000Z';
const id = (n: number): string => `0192f0c1-28b0-7000-8000-${n.toString(16).padStart(12, '0')}`;
const SERIE = id(0xa1);
const OCCUPATION = id(0xa2);
const ASSOLEMENT = id(0xa3);

/** Une série, une occupation et un assolement sur « Manon 1 » et sa planche « M1-1 » : le plan importé n'y touche pas. */
function ecrireSeries(base: BaseMemoire): void {
  base.recevoir(
    `INSERT INTO serie (id, ferme_id, saison_id, parametres, ancre_type, ancre_date, longueur_m, statut, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, ?, '{}', 'semis', '2026-03-01', 30, 'planifiee', ?, ?, NULL)`,
    [SERIE, FERME, SAISON, HORO, HORO],
  );
  base.recevoir(
    `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, ?, ?, 30, '2026-03-01', '2026-07-01', ?, ?, NULL)`,
    [OCCUPATION, FERME, MANON_PLANCHES[0][0], SERIE, HORO, HORO],
  );
  base.recevoir(
    `INSERT INTO assolement (id, ferme_id, saison_id, zone_id, emplacement_id, nature, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, ?, ?, ?, 'culture', ?, ?, NULL)`,
    [ASSOLEMENT, FERME, SAISON, MANON[0], MANON_PLANCHES[0][0], HORO, HORO],
  );
}

async function ouvrir(avant?: (b: BaseMemoire) => void): Promise<Banc> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true, triTunnel: true, saison: true });
  ecrireSeries(base);
  avant?.(base);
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
  await attendre(() => document.querySelector(`[data-testid="${T.batiment}"][data-id="${TRI_TUNNEL}"]`) !== null, 'tri-tunnel affiché');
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

async function ouvrirEtChoisir(o: Objet = planCale()): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
  await choisir(JSON.stringify(o));
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu (aperçu ou erreurs)');
}

async function poser(): Promise<void> {
  await toucher(poserCale());
  await attendre(() => un(TI.fiche) === null, 'fiche fermée');
}

const brouillon = (): number[] => {
  const b = un(TS.brouillon);
  expect(b, 'élément brouillon-serre').not.toBeNull();
  return b === null ? [] : ['data-batiments', 'data-zones', 'data-sous-zones', 'data-emplacements'].map((a) => nombre(b, a));
};
const capEgal = (reel: number, attendu: number): void => {
  expect((((reel - attendu) % 360) + 540) % 360 - 180, `cap ${String(reel)}° pour ${String(attendu)}°`).toBeCloseTo(0, 2);
};

describe('T96 règle 1 : ce qui est déjà dans la ferme n’est plus un refus', () => {
  it('un plan dont 3 zones et 1 bâtiment existent déjà est lu : pas d’erreur, un aperçu, la liste des 4 noms', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    expect(un(TI.erreurs), 'plus de refus').toBeNull();
    expect(un(TI.nom)).not.toBeNull();
    const deja = texte(un(TI.dejaPresents));
    expect(deja).toContain('4 éléments déjà dans la ferme : ils ne seront pas recréés');
    for (const nom of ['Tri-tunnel', 'Manon 1', 'Manon 2', 'Manon 3']) expect(deja, nom).toContain(nom);
    expect(b.placements).toEqual([]);
  });

  it('le compte de l’aperçu ne compte que ce qui sera créé : 1 bâtiment, 3 zones, 3 planches', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    const c = un(TI.compte);
    expect(texte(c)).toBe('1 bâtiment, 3 zones, 3 planches');
    expect([nombre(c ?? document.body, 'data-batiments'), nombre(c ?? document.body, 'data-zones'), nombre(c ?? document.body, 'data-planches')]).toEqual([1, 3, 3]);
  });

  it('un seul élément déjà présent : « 1 élément déjà dans la ferme : il ne sera pas recréé »', async () => {
    await ouvrir();
    const o = planCale();
    el(o, 'batiments', 0).nom = 'Tri-tunnel bis';
    el(o, 'zones', 1).nom = 'Manon 2 bis';
    el(o, 'zones', 2).nom = 'Manon 3 bis';
    await ouvrirEtChoisir(o);
    expect(texte(un(TI.dejaPresents))).toMatch(/^1 élément déjà dans la ferme : il ne sera pas recréé/);
    expect(texte(un(TI.dejaPresents))).toContain('Manon 1');
  });

  it('un bâtiment du plan qui abrite une zone déjà dans la ferme (« Tri-tunnel ») est lui aussi déjà présent : listé, pas créé, pas de bâtiment en double', async () => {
    const b = await ouvrir();
    const o = planCale();
    Object.assign(el(o, 'batiments', 0), { nom: 'Tri-tunnel du plan', zone: 'zt' });
    (o.zones as Objet[]).push({ ref: 'zt', nom: 'Tri-tunnel', typeAbri: 'tunnel', contour: carre(60, 0) });
    await ouvrirEtChoisir(o);
    expect(un(TI.erreurs)).toBeNull();
    const deja = texte(un(TI.dejaPresents));
    expect(deja).toContain('5 éléments déjà dans la ferme : ils ne seront pas recréés');
    expect(deja).toContain('Tri-tunnel du plan');
    expect(texte(un(TI.compte)), 'seule « Serre neuve » est créée').toBe('1 bâtiment, 3 zones, 3 planches');
    await poser();
    expect(nouveaux()).toHaveLength(1);
    expect(brouillon()).toEqual([1, 2, 1, 3]);
    expect(b.placements).toEqual([]);
  });

  it('rien de déjà présent : pas de liste, pas de calage, l’orientation de T95 et « Poser au centre de la vue » comme avant', async () => {
    await ouvrir();
    const o = planCale();
    el(o, 'batiments', 0).nom = 'Tri-tunnel bis';
    for (const [i, nom] of ['Manon 1 bis', 'Manon 2 bis', 'Manon 3 bis'].entries()) el(o, 'zones', i).nom = nom;
    await ouvrirEtChoisir(o);
    expect(un(TI.dejaPresents)).toBeNull();
    expect(un(TI.calage) === null || liste(CI.calage, fiche()).value === '').toBe(true);
    expect(aChamp(CI.orientation, fiche())).toBe(true);
    expect(aBouton(BI.retourner, fiche())).toBe(false);
    expect(aBouton(BI.poser, fiche())).toBe(true);
    expect(texte(un(TI.compte))).toBe('2 bâtiments, 6 zones, 5 planches');
  });
});

describe('T96 règle 2 : le choix du calage', () => {
  it('« Caler sur » propose « Tri-tunnel » (choisi par défaut) puis « Centre de la vue » ; pas de champ d’orientation, « Retourner de 180° » présent', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    const choix = liste(CI.calage, fiche());
    expect([...choix.options].map((o) => o.textContent.trim())).toEqual(['Tri-tunnel', 'Centre de la vue']);
    expect(choix.value).toBe('bt');
    expect(aChamp(CI.orientation, fiche())).toBe(false);
    expect(aBouton(BI.retourner, fiche())).toBe(true);
    expect(un(TI.ecartTaille), 'même taille : pas d’avertissement').toBeNull();
    expect(desactive(poserCale())).toBe(false);
  });

  it('« Centre de la vue » (comportement de T95) reste possible : le champ d’orientation revient, « Retourner » disparaît', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await remplir(liste(CI.calage, fiche()), '');
    expect(aChamp(CI.orientation, fiche())).toBe(true);
    expect(champ(CI.orientation, fiche()).value).toBe('0');
    expect(aBouton(BI.retourner, fiche())).toBe(false);
    expect(aBouton(BI.poser, fiche())).toBe(true);
  });

  it('« Centre de la vue » à 90° : même brouillon que T95 pour ce qui est créé, « Serre neuve » au cap 90 + 90 = 180°, les éléments présents toujours écartés', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await remplir(liste(CI.calage, fiche()), '');
    await remplir(champ(CI.orientation, fiche()), '90');
    await poser();
    expect(brouillon()).toEqual([1, 2, 1, 3]);
    expect(nouveaux()).toHaveLength(1);
    capEgal(nombre(nouveaux()[0] ?? document.body, 'data-orientation'), 180);
    expect(b.placements).toEqual([]);
  });
});

describe('T96 règle 3 : la pose calée', () => {
  it('« Poser » : brouillon de ce qui sera créé seulement (1 bâtiment, 2 zones de premier niveau, 1 sous-zone, 3 planches), rien d’écrit', async () => {
    const b = await ouvrir();
    await ouvrirEtChoisir();
    await poser();
    expect(brouillon()).toEqual([1, 2, 1, 3]);
    expect(b.placements).toEqual([]);
    expect(nouveaux()).toHaveLength(1);
  });

  it('« Serre neuve » se pose à (240 ; 60), cap 0° : 40 m à l’est du centre du Tri-tunnel de la ferme, la ferme étant tournée de −90° par rapport au plan', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    await poser();
    const serre = nouveaux()[0];
    expect(serre?.getAttribute('aria-label') ?? '').toMatch(/^Serre neuve/);
    expect(nombre(serre ?? document.body, 'data-x')).toBeCloseTo(240, 2);
    expect(nombre(serre ?? document.body, 'data-y')).toBeCloseTo(60, 2);
    capEgal(nombre(serre ?? document.body, 'data-orientation'), 0);
    expect(nombre(serre ?? document.body, 'data-longueur')).toBeCloseTo(40, 3);
    expect(nombre(serre ?? document.body, 'data-largeur')).toBeCloseTo(19.2, 3);
  });

  it('« Retourner de 180° » : aria-pressed passe à true ; « Serre neuve » se pose à (160 ; 60), cap 180° ; un second tap annule le retournement', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    const retourner = bouton(BI.retourner, fiche());
    expect(retourner.getAttribute('aria-pressed')).toBe('false');
    await toucher(retourner);
    expect(bouton(BI.retourner, fiche()).getAttribute('aria-pressed')).toBe('true');
    await toucher(bouton(BI.retourner, fiche()));
    expect(bouton(BI.retourner, fiche()).getAttribute('aria-pressed')).toBe('false');
    await toucher(bouton(BI.retourner, fiche()));
    await poser();
    const serre = nouveaux()[0];
    expect(nombre(serre ?? document.body, 'data-x')).toBeCloseTo(160, 2);
    expect(nombre(serre ?? document.body, 'data-y')).toBeCloseTo(60, 2);
    capEgal(nombre(serre ?? document.body, 'data-orientation'), 180);
  });
});

describe('T96 règle 4 : écart de taille du bâtiment de calage', () => {
  it('50 × 28,8 m dans le plan, 40 × 28,8 m dans la ferme : avertissement non bloquant avec les deux tailles', async () => {
    await ouvrir();
    const o = planCale();
    el(o, 'batiments', 0).longueurM = 50;
    await ouvrirEtChoisir(o);
    const a = texte(un(TI.ecartTaille));
    expect(a).toContain('50 × 28,8');
    expect(a).toContain('40 × 28,8');
    expect(un(TI.erreurs)).toBeNull();
    expect(desactive(poserCale())).toBe(false);
  });

  it('un écart de 6 % : rien à dire', async () => {
    await ouvrir();
    const o = planCale();
    el(o, 'batiments', 0).longueurM = 42.5;
    await ouvrirEtChoisir(o);
    expect(un(TI.ecartTaille)).toBeNull();
  });
});

describe('T96 règle 5 : « Enregistrer » n’écrit que le reste, les zones existantes restent intactes', () => {
  const TABLES = ['batiment', 'zone', 'emplacement', 'serie', 'occupation', 'assolement'] as const;
  const photo = (): Record<string, Ligne[]> => Object.fromEntries(TABLES.map((t) => [t, lignes(`SELECT * FROM ${t} ORDER BY id`)]));

  async function importer(): Promise<{ b: Banc; avant: Record<string, Ligne[]> }> {
    const b = await ouvrir();
    const avant = photo();
    await ouvrirEtChoisir();
    await poser();
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre neuve' AND supprime_le IS NULL") === 1, 'plan écrit');
    return { b, avant };
  }

  /** Les lignes d'avant, telles quelles, dans l'état d'après. */
  function intactes(avant: Record<string, Ligne[]>): void {
    for (const t of TABLES) {
      const apres = lignes(`SELECT * FROM ${t} ORDER BY id`);
      for (const l of avant[t] ?? []) expect(apres.find((x) => x.id === l.id), `${t} ${String(l.id)} intacte`).toEqual(l);
    }
  }

  it('un seul porte.placer : 1 bâtiment, 3 zone_creation, 3 emplacement_creation, et aucun changement ne touche une ligne qui existait déjà', async () => {
    const { b, avant } = await importer();
    const appel = (b.placements[0] ?? []) as Appel;
    expect(appel.filter((c) => c.sorte === 'batiment')).toHaveLength(1);
    expect(appel.filter((c) => c.sorte === 'zone_creation')).toHaveLength(3);
    expect(appel.filter((c) => c.sorte === 'emplacement_creation')).toHaveLength(3);
    const existants = new Set(TABLES.flatMap((t) => (avant[t] ?? []).map((l) => String(l.id))));
    expect(appel.filter((c) => existants.has(c.id)), 'aucune écriture sur une ligne existante').toEqual([]);
  });

  it('en base : « Serre neuve » à (240 ; 60), cap 0, avec sa grille et sa zone ; ni second « Tri-tunnel » ni second « Manon »', async () => {
    await importer();
    const zone = lignes("SELECT id FROM zone WHERE nom = 'Serre neuve' AND supprime_le IS NULL");
    expect(zone).toHaveLength(1);
    const serre = lignes("SELECT * FROM batiment WHERE nom = 'Serre neuve' AND supprime_le IS NULL");
    expect(serre).toHaveLength(1);
    expect(serre[0]).toMatchObject({ type: 'serre_chapelle', longueur_m: 40, largeur_m: 19.2, zone_id: zone[0]?.id, nb_chapelles: 2, nb_troncons: 1, largeur_allee_m: 4.4 });
    expect(Number(serre[0]?.centre_x_m)).toBeCloseTo(240, 2);
    expect(Number(serre[0]?.centre_y_m)).toBeCloseTo(60, 2);
    capEgal(Number(serre[0]?.orientation_deg), 0);
    expect(compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Tri-tunnel' AND supprime_le IS NULL")).toBe(1);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom LIKE 'Manon %' AND supprime_le IS NULL")).toBe(3);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code IN ('M1-1', 'M3-1') AND supprime_le IS NULL")).toBe(2);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom IN ('Serre neuve', 'Serre neuve 1', 'Parcelle neuve') AND supprime_le IS NULL")).toBe(3);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code IN ('N1', 'N2', 'PN') AND supprime_le IS NULL")).toBe(3);
  });

  it('la parcelle suit le calage : centre (205 ; 130), 10 m d’est en ouest et 20 m du nord au sud (20 × 10 m tournés de −90°)', async () => {
    await importer();
    const z = lignes("SELECT contour FROM zone WHERE nom = 'Parcelle neuve' AND supprime_le IS NULL")[0];
    expect(z?.contour, 'contour écrit').not.toBeNull();
    const points = JSON.parse(String(z?.contour)) as { x: number; y: number }[];
    expect(points).toHaveLength(4);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(205, 2);
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(130, 2);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20, 2);
  });

  it('les lignes existantes (bâtiments, zones, planches, série, occupation, assolement de Manon 1) sont identiques après « Enregistrer »', async () => {
    const { avant } = await importer();
    for (const t of ['serie', 'occupation', 'assolement']) expect(avant[t], `la ferme d’essai a une ligne dans ${t}`).toHaveLength(1);
    intactes(avant);
  });

  it('« Annuler » après l’enregistrement : un second appel, tout ce qui a été créé a disparu, les lignes existantes sont toujours identiques', async () => {
    const { b, avant } = await importer();
    await attendre(() => un(T.annuler) !== null, '« Annuler » après l’enregistrement');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre neuve' AND supprime_le IS NULL") === 0, 'plan retiré');
    expect(b.placements, 'l’annulation est un second appel').toHaveLength(2);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom IN ('Serre neuve', 'Serre neuve 1', 'Parcelle neuve') AND supprime_le IS NULL")).toBe(0);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code IN ('N1', 'N2', 'PN') AND supprime_le IS NULL")).toBe(0);
    intactes(avant);
    expect(nouveaux()).toHaveLength(0);
  });
});

describe('T96 relecture : un bâtiment écarté avec sa zone', () => {
  const planNord = (): Objet => ({
    format: 'planifications/plan',
    version: 1,
    nom: 'Plan du tunnel 3',
    batiments: [
      { ref: 'bn', nom: 'Neuf', type: 'hangar', x: 100, y: 100, longueurM: 20, largeurM: 10, hauteurM: 4, orientationDeg: 0 },
      { ref: 'b3', nom: 'Tunnel 3', type: 'serre_tunnel', x: 50, y: 50, longueurM: 40, largeurM: 8, hauteurM: 3, orientationDeg: 90, zone: 'z3' },
    ],
    zones: [
      { ref: 'zpn', nom: 'Parcelle Nord', typeAbri: 'plein_champ', contour: carre(0, 0) },
      { ref: 'z3', nom: 'Tunnel 3', parent: 'zpn', typeAbri: 'tunnel', contour: carre(20, 0) },
    ],
    planches: [{ zone: 'z3', code: 'T3-1', x: 50, y: 50, longueurM: 30, largeurM: 0.75, orientationDeg: 90 }],
  });
  const avecParcelleNord = (b: BaseMemoire): void => {
    b.recevoir(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, 'Parcelle Nord', NULL, 'plein_champ', NULL, NULL, ?, ?, NULL)`,
      [id(0xb1), FERME, HORO, HORO],
    );
  };

  it('« Tunnel 3 » (zone sous « Parcelle Nord », déjà dans la ferme) n’est ni créé ni compté, et apparaît estompé : 4 éléments écartés (bâtiment, 2 zones, planche), 1 créé', async () => {
    await ouvrir(avecParcelleNord);
    await ouvrirEtChoisir(planNord());
    expect(un(TI.erreurs)).toBeNull();
    expect(texte(un(TI.dejaPresents))).toContain('Parcelle Nord');
    const c = un(TI.compte);
    expect([nombre(c ?? document.body, 'data-batiments'), nombre(c ?? document.body, 'data-zones'), nombre(c ?? document.body, 'data-planches')]).toEqual([1, 0, 0]);
    const dessin = un(TI.dessin);
    expect(dessin?.querySelectorAll('polygon').length, 'tous les éléments sont dessinés').toBe(5);
    expect(dessin?.querySelectorAll('[data-ecarte="true"]').length, 'les écartés sont estompés').toBe(4);
  });

  it('« Enregistrer » ne crée que « Neuf » : aucun « Tunnel 3 », aucune zone, aucune planche', async () => {
    const b = await ouvrir(avecParcelleNord);
    await ouvrirEtChoisir(planNord());
    await poser();
    expect(nouveaux()).toHaveLength(1);
    expect(nouveaux()[0]?.getAttribute('aria-label') ?? '').toMatch(/^Neuf/);
    await toucher(bouton(B.enregistrer));
    await attendre(() => b.placements.length === 1 && compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Neuf' AND supprime_le IS NULL") === 1, 'plan écrit');
    const appel = (b.placements[0] ?? []) as Appel;
    expect(appel.filter((c) => c.sorte === 'batiment')).toHaveLength(1);
    expect(appel.filter((c) => c.sorte === 'zone_creation' || c.sorte === 'emplacement_creation')).toEqual([]);
    expect(compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Tunnel 3'")).toBe(0);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom = 'Tunnel 3'")).toBe(0);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code = 'T3-1'")).toBe(0);
  });
});

describe('T96 relecture : pas de calage ambigu', () => {
  const deuxTunnels = (b: BaseMemoire): void => {
    for (const [n, x] of [[0xc1, 300], [0xc2, 340]] as const) {
      b.recevoir(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, cree_le, modifie_le, supprime_le)
         VALUES (?, ?, 'Tunnel', 'serre_tunnel', 10, 5, 3, ?, 100, 0, NULL, ?, ?, NULL)`,
        [id(n), FERME, x, HORO, HORO],
      );
    }
  };
  const avecTunnel = (): Objet => {
    const o = planCale();
    (o.batiments as Objet[]).push({ ref: 'bx', nom: 'Tunnel', type: 'hangar', x: 160, y: 60, longueurM: 10, largeurM: 5, hauteurM: 3, orientationDeg: 0 });
    return o;
  };

  it('deux « Tunnel » dans la ferme : jamais proposé ; l’aperçu le dit ; « Tri-tunnel » reste proposé', async () => {
    await ouvrir(deuxTunnels);
    await ouvrirEtChoisir(avecTunnel());
    expect(texte(un(TI.calageAmbigu))).toMatch(/2 bâtiments s['’]appellent Tunnel dans la ferme : renommez-en un pour caler dessus/);
    expect([...liste(CI.calage, fiche()).options].map((o) => o.textContent.trim())).toEqual(['Tri-tunnel', 'Centre de la vue']);
  });

  it('seul calage possible ambigu : l’aperçu revient à « Centre de la vue » (champ d’orientation, pas de « Retourner »)', async () => {
    await ouvrir(deuxTunnels);
    const o = avecTunnel();
    el(o, 'batiments', 0).nom = 'Tri-tunnel bis';
    await ouvrirEtChoisir(o);
    expect(un(TI.calageAmbigu)).not.toBeNull();
    expect(un(TI.calage) === null || liste(CI.calage, fiche()).value === '').toBe(true);
    expect(aChamp(CI.orientation, fiche())).toBe(true);
    expect(aBouton(BI.retourner, fiche())).toBe(false);
  });

  it('aucun doublon : pas de message', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    expect(un(TI.calageAmbigu)).toBeNull();
  });
});

describe('T96 relecture : longueur et largeur inversées, quart de tour automatique', () => {
  const inversee = (): Objet => {
    const o = planCale();
    Object.assign(el(o, 'batiments', 0), { longueurM: 28.8, largeurM: 40 });
    return o;
  };

  it('28,8 × 40 m dans le plan, 40 × 28,8 m dans la ferme : le calage le dit, aucun écart de taille', async () => {
    await ouvrir();
    await ouvrirEtChoisir(inversee());
    expect(texte(un(TI.quartDeTour))).toContain('90°');
    expect(un(TI.ecartTaille)).toBeNull();
    expect(desactive(poserCale())).toBe(false);
  });

  it('pose : r = 0 − 90 + 90 = 0° : « Serre neuve » (40 m au sud du pivot) se pose à (200 ; 20), cap 90°', async () => {
    await ouvrir();
    await ouvrirEtChoisir(inversee());
    await poser();
    const serre = nouveaux()[0];
    expect(nombre(serre ?? document.body, 'data-x')).toBeCloseTo(200, 2);
    expect(nombre(serre ?? document.body, 'data-y')).toBeCloseTo(20, 2);
    capEgal(nombre(serre ?? document.body, 'data-orientation'), 90);
  });

  it('mêmes dimensions : pas de message de quart de tour', async () => {
    await ouvrir();
    await ouvrirEtChoisir();
    expect(un(TI.quartDeTour)).toBeNull();
  });
});
