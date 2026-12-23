/**
 * Tests d'acceptation T128 — la couverture dans la fiche du bâtiment (panneau de l'éditeur), le plan préparé et le regroupement.
 * Contrat : core/src/placement/couverture.test.ts.
 *
 *   Panneau d'un bâtiment (data-testid `panneau-placement`) : liste « Couverture », première option '' « Comme aujourd’hui » (nulle),
 *   puis les couvertures du type. Équipier ou téléphone en lecture : liste désactivée ou absente. « Enregistrer » écrit, « Annuler » défait.
 */
// @vitest-environment happy-dom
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
import { ecrireFermePlacement, FERME, HANGAR, SERRE, UTILISATEUR } from './test/ferme-placement.ts';
import { changementsDuModule, lireFermePourRegrouper } from './regrouper-module.tsx';
import { regrouperEnModule } from '@planif/core/placement';
import { construirePlan, lireDonneesPlan } from '../plan/calculs.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-23T08:00:00.000Z');
const LISTE = 'Couverture';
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
const element = (testid: string, ident: string): Element | null => document.querySelector(`[data-testid="${testid}"][data-id="${ident}"]`);
function lire<R>(sql: string, p: readonly unknown[]): R[] {
  if (base === null) throw new Error('base fermée');
  return base.lireDirect<R>(sql, p);
}
const couverture = (ident: string): unknown => lire<{ couverture: unknown }>('SELECT couverture FROM batiment WHERE id = ?', [ident])[0]?.couverture ?? null;
/** Avant le ticket la colonne manque : les tests qui la lisent échouent. */
function couvrir(b: BaseMemoire, ident: string, v: string): void {
  try {
    b.recevoir('UPDATE batiment SET couverture = ? WHERE id = ?', [v, ident]);
  } catch {
    /* colonne absente */
  }
}
function porteDe(b: BaseMemoire): PorteDonnees {
  const reelle = creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  return {
    ...reelle,
    placer: (c) => {
      placements.push(structuredClone(c));
      return reelle.placer(c);
    },
  };
}

async function ouvrir(o: { ordinateur?: boolean; equipier?: boolean; couvertures?: readonly (readonly [string, string])[] } = {}): Promise<void> {
  const b = creerBaseMemoire(SCHEMA_LOCAL);
  base = b;
  await ecrireFermePlacement(b, { origine: true });
  if (o.equipier === true) b.recevoir(`UPDATE membre SET role = 'equipier' WHERE ferme_id = ? AND utilisateur_id = ?`, [FERME, UTILISATEUR]);
  for (const [ident, v] of o.couvertures ?? []) couvrir(b, ident, v);
  const proprietes: ProprietesEditeurPlacement = { porte: porteDe(b), fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: o.ordinateur ?? true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  await attendre(() => element(T.batiment, HANGAR) !== null && element(T.batiment, SERRE) !== null, 'les bâtiments');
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
const DE_SERRE: [string, string][] = [['', 'Comme aujourd’hui'], ['bache', 'Bâche'], ['verre', 'Verre'], ['verre_solaire', 'Verre et panneaux solaires']];
const DE_BATI: [string, string][] = [['', 'Comme aujourd’hui'], ['tuile', 'Tuiles'], ['tole_rouge', 'Tôle rouge'], ['tole_grise', 'Tôle grise'], ['solaire', 'Panneaux solaires']];

async function annuler(): Promise<void> {
  await attendre(() => un(T.annuler) !== null, '« Annuler »');
  const a = un(T.annuler);
  if (a !== null) await toucher(a);
}
async function choisir(ident: string): Promise<HTMLSelectElement> {
  await frapper(element(T.batiment, ident));
  return liste(LISTE, un(T.panneau) ?? document);
}
async function importer(plan: unknown): Promise<void> {
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche « Importer un plan »');
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([JSON.stringify(plan)], 'plan.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
  await attendre(() => un(TI.nom) !== null || un(TI.erreurs) !== null, 'plan lu');
}

describe('T128 : la couverture dans la fiche du bâtiment', () => {
  it('serre : ses choix en mots simples ; choisie, enregistrée, puis annulée', async () => {
    await ouvrir();
    const s = await choisir(SERRE);
    expect(options(s)).toEqual(DE_SERRE);
    expect(s.value).toBe('');
    await remplir(s, 'verre_solaire');
    expect(placements).toEqual([]);
    await toucher(bouton(B.enregistrer));
    await attendre(() => couverture(SERRE) === 'verre_solaire', 'en base');
    expect(couverture(HANGAR)).toBeNull();
    await annuler();
    await attendre(() => couverture(SERRE) === null, 'retour à nul');
  });

  it('hangar : ses choix ; la valeur en base est montrée, et « Comme aujourd’hui » la retire', async () => {
    await ouvrir({ couvertures: [[HANGAR, 'solaire']] });
    const s = await choisir(HANGAR);
    expect(options(s)).toEqual(DE_BATI);
    expect(s.value).toBe('solaire');
    await remplir(s, '');
    await toucher(bouton(B.enregistrer));
    await attendre(() => placements.length === 1 && couverture(HANGAR) === null, 'retirée');
    await annuler();
    await attendre(() => couverture(HANGAR) === 'solaire', 'rétablie');
  });

  it('un équipier (lecture seule) : impossible à changer', async () => {
    await ouvrir({ ordinateur: false, equipier: true, couvertures: [[SERRE, 'verre']] });
    await frapper(element(T.batiment, SERRE));
    const listes = [...document.querySelectorAll('select')].filter((s) => [...s.options].some((o) => o.value === 'verre_solaire'));
    expect(listes.every((s) => s.disabled)).toBe(true);
    expect(placements).toEqual([]);
  });

  it('le gérant, sur son téléphone : la liste se change (T28k)', async () => {
    await ouvrir({ ordinateur: false, couvertures: [[SERRE, 'verre']] });
    await frapper(element(T.batiment, SERRE));
    const listes = [...document.querySelectorAll('select')].filter((s) => [...s.options].some((o) => o.value === 'verre_solaire'));
    expect(listes.length).toBeGreaterThan(0);
    expect(listes.some((s) => !s.disabled)).toBe(true);
  });
});

describe('T128 : un plan préparé donne la couverture', () => {
  const batiment = (ref: string, nom: string, type: string, x: number, couvertureLue: string) => ({ ref, nom, type, x, y: 100, longueurM: 20, largeurM: 9.6, hauteurM: 5, orientationDeg: 0, couverture: couvertureLue });
  it('écrite avec chaque bâtiment ; « Annuler » les retire', async () => {
    await ouvrir();
    await importer({ format: 'planifications/plan', version: 1, nom: 'Plan d’essai', zones: [], planches: [], batiments: [batiment('a', 'Verrière', 'serre_chapelle', 0, 'verre_solaire'), batiment('b', 'Atelier', 'hangar', 40, 'tole_rouge')] });
    expect(un(TI.erreurs)).toBeNull();
    await toucher(bouton(/^Poser/, un(TI.fiche) ?? document));
    await attendre(() => un(TI.fiche) === null, 'fiche fermée');
    await toucher(bouton(B.enregistrer));
    const importes = (): Record<string, unknown>[] => lire(`SELECT * FROM batiment WHERE ferme_id = ? AND nom IN ('Verrière', 'Atelier') AND supprime_le IS NULL ORDER BY nom`, [FERME]);
    await attendre(() => importes().length === 2, 'deux bâtiments écrits');
    expect(importes().map((b) => [b.nom, b.couverture])).toEqual([['Atelier', 'tole_rouge'], ['Verrière', 'verre_solaire']]);
    await annuler();
    await attendre(() => importes().length === 0, 'import annulé');
  });
});

describe('T128 : regrouper à l’écran, et le plan qui la lit', () => {
  const uuid = (n: number): string => `0192f0c1-1280-7000-8000-${n.toString(16).padStart(12, '0')}`;
  function deuxSerres(couvertures: readonly (string | null)[]): BaseMemoire {
    const b = creerBaseMemoire(SCHEMA_LOCAL);
    base = b;
    const r = (sql: string, p: readonly unknown[]): void => {
      b.recevoir(sql, p);
    };
    r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'F', 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [FERME]);
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [UTILISATEUR, FERME]);
    couvertures.forEach((c, i) => {
      r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, supprime_le) VALUES (?, ?, ?, NULL, 'serre', NULL)`, [uuid(0x100 + i), FERME, `Zone ${String(i)}`]);
      r(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, supprime_le)
         VALUES (?, ?, ?, 'serre_chapelle', 40, 19.2, 6, ?, 0, 0, ?, 2, 1, NULL, NULL)`,
        [uuid(0x200 + i), FERME, `Serre ${String(i)}`, 19.2 * i, uuid(0x100 + i)],
      );
      if (c !== null) couvrir(b, uuid(0x200 + i), c);
    });
    return b;
  }
  const vivantes = (): unknown => lire('SELECT id, couverture FROM batiment WHERE supprime_le IS NULL ORDER BY id', []);

  it.each<[string, readonly (string | null)[], string | null]>([
    ['la même partout : gardée', ['verre_solaire', 'verre_solaire'], 'verre_solaire'],
    ['différentes : vide', ['verre', 'verre_solaire'], null],
    ['une seule renseignée : vide', ['verre', null], null],
  ])('%s ; annuler rend les serres d’avant', async (_nom, couvertures, attendue) => {
    const b = deuxSerres(couvertures);
    const porte = porteDe(b);
    const avant = vivantes();
    const lue = await lireFermePourRegrouper(porte, FERME);
    const r = regrouperEnModule({ batiments: lue.serres, zones: lue.zones }, lue.serres.map((s) => s.id), { nom: 'M', batimentId: uuid(0x300), zoneId: uuid(0x301) });
    if (!r.ok) throw new Error(r.refus);
    const annulation = await porte.placer(changementsDuModule(lue, r, MAINTENANT.toISOString()));
    expect(lire('SELECT couverture FROM batiment WHERE supprime_le IS NULL', [])).toEqual([{ couverture: attendue }]);
    await porte.placer(annulation);
    expect(vivantes()).toEqual(avant);
  });

  it('le plan (donc la 3D) reçoit la couverture ; absente, aucune clé ; rien de la ferme voisine', async () => {
    const b = deuxSerres(['verre_solaire', null]);
    b.recevoir(`INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, supprime_le) VALUES (?, ?, 'Voisin', 'hangar', 20, 10, 5, 0, 0, 0, NULL)`, [uuid(0x900), uuid(0x999)]);
    const plan = construirePlan(await lireDonneesPlan(porteDe(b), FERME), { saison: { id: 's', nom: '2026', debut: '2026-01-01', fin: '2026-12-31' }, aujourdhui: '2026-12-23' });
    const lus = (plan.batiments ?? []) as unknown as Record<string, unknown>[];
    expect(lus.map((x) => [x.nom, x.couverture])).toEqual([['Serre 0', 'verre_solaire'], ['Serre 1', undefined]]);
    expect('couverture' in (lus[1] ?? {})).toBe(false);
  });
});
