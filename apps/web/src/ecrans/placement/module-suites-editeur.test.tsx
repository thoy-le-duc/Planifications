// @vitest-environment happy-dom
/**
 * Tests d'acceptation T112c — à l'écran, un module occupé ne perd pas sa grille sans que le maraîcher le sache (docs/backlog/T112c-module-suites.md,
 * critère « refus clair ou proposition »), rendu pour de vrai (happy-dom), base mémoire, vraie porte.
 *
 * L'éditeur n'a pas de champ « nombre de chapelles » pour une serre déjà enregistrée : les gestes qui peuvent laisser des zones filles hors grille sont
 * ceux du panneau d'une serre choisie, la liste « Zone abritée » (« Aucune », ou une autre zone) et « Retirer ce bâtiment ». Contrat :
 *   - « Zone abritée » → « Aucune » (ou une autre zone) sur un module dont une zone fille est sur des chapelles : un message visible (role="alert"
 *     ou "status"), en français, qui dit « chapelle » et nomme la zone (ici « Asperges 1 »), dès le choix ou au plus tard au tap sur « Enregistrer » ;
 *     rien n'est écrit en base (ni le bâtiment, ni les zones). Le message peut aussi proposer de replacer ou de retirer les zones d'abord.
 *   - « Retirer ce bâtiment » sur ce module : la serre est GARDÉE (elle abrite une zone qui contient des zones retenues), comme pour T97, et la
 *     confirmation le dit ; ni le bâtiment ni les chapelles des zones ne changent.
 *   - Sans zone fille placée sur des chapelles, « Zone abritée » → « Aucune » s'enregistre comme avant (T28s).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_RETRAIT as BR, TESTID_RETRAIT as TR } from './test/contrat-retrait.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-20T08:00:00.000Z');
const HORO = "'2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL";

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Ligne = Readonly<Record<string, string | number | null>>;
const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4${n.toString(16).padStart(5, '0')}`;
const Z_MODULE = uuid(0x700);
const B_MODULE = uuid(0x701);
const Z_ASPERGES = uuid(0x702);
const Z_PIVOINES = uuid(0x703);
const PLANCHE_ASPERGES = uuid(0x704);
const Z_AUTRE = uuid(0x705);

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
const messages = (): string[] => [...document.querySelectorAll('[role="alert"], [role="status"]')].map((el) => texte(el));

/** Le module « Grande serre » (13 chapelles × 1, 40 × 124,8 m) : « Asperges 1 » sur les chapelles 4 à 7 avec une planche, « Pivoines » sur 1 à 2. */
function semer(b: BaseMemoire, options: { fillesPlacees: boolean }): void {
  const r = (sql: string, p: readonly unknown[]): void => {
    b.recevoir(sql, p);
  };
  const zone = (id: string, nom: string, parente: string | null, debut: number | null, fin: number | null): void => {
    r(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, chapelle_debut, chapelle_fin, troncon, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, 'serre', NULL, NULL, NULL, ?, ?, NULL, ${HORO})`,
      [id, FERME, nom, parente, debut, fin],
    );
  };
  zone(Z_MODULE, 'Grande serre', null, null, null);
  zone(Z_ASPERGES, 'Asperges 1', Z_MODULE, options.fillesPlacees ? 4 : null, options.fillesPlacees ? 7 : null);
  zone(Z_PIVOINES, 'Pivoines', Z_MODULE, options.fillesPlacees ? 1 : null, options.fillesPlacees ? 2 : null);
  zone(Z_AUTRE, 'Autre zone', null, null, null);
  r(
    `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, 'Grande serre', 'serre_chapelle', 40, 124.8, 6, 300, 100, 0, ?, 13, 1, NULL, ${HORO})`,
    [B_MODULE, FERME, Z_MODULE],
  );
  r(
    `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, ?, 'A1-1', 'planche', 38, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ${HORO})`,
    [PLANCHE_ASPERGES, FERME, Z_ASPERGES],
  );
}

async function ouvrir(options: { fillesPlacees: boolean }): Promise<void> {
  const b = creerBaseMemoire(SCHEMA_LOCAL);
  base = b;
  await ecrireFermePlacement(b, { origine: true });
  semer(b, options);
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

async function selectionnerLeModule(): Promise<void> {
  const el = document.querySelector<HTMLElement>(`[data-testid="${T.batiment}"][data-id="${B_MODULE}"]`);
  if (el === null) throw new Error('le module est absent du plan');
  await act(async () => {
    el.focus();
    el.dispatchEvent(new FocusEvent('focus'));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
const panneau = (): HTMLElement => {
  const p = un(T.panneau);
  if (p === null) throw new Error('panneau-placement absent');
  return p;
};
const modulePareil = (): void => {
  expect(lignes('SELECT zone_id, nb_chapelles, nb_troncons, supprime_le FROM batiment WHERE id = ?', [B_MODULE])[0]).toEqual({ zone_id: Z_MODULE, nb_chapelles: 13, nb_troncons: 1, supprime_le: null });
  expect(lignes('SELECT chapelle_debut, chapelle_fin, supprime_le FROM zone WHERE id = ?', [Z_ASPERGES])[0]).toEqual({ chapelle_debut: 4, chapelle_fin: 7, supprime_le: null });
};

describe('T112c : détacher un module occupé de sa zone', () => {
  it.each([
    ['« Aucune »', ''],
    ['une autre zone', Z_AUTRE],
  ])('« Zone abritée » → %s : un message dit « chapelle » et nomme « Asperges 1 », et rien n’est écrit', async (_nom, valeur) => {
    await ouvrir({ fillesPlacees: true });
    await selectionnerLeModule();
    await remplir(liste('Zone abritée', panneau()), valeur);
    // Le refus ou la proposition est visible dès le choix, ou au plus tard au tap sur « Enregistrer » (jamais de silence).
    if (!messages().some((t) => /chapelle/i.test(t))) {
      const e = bouton('Enregistrer');
      if (!desactive(e)) await toucher(e);
      await unTour();
    }
    await attendre(() => messages().some((t) => /chapelle/i.test(t) && t.includes('Asperges 1')), 'message « chapelle » qui nomme « Asperges 1 »');
    modulePareil();
  });

  it('même geste sur un module dont les zones filles n’ont pas de chapelles : s’enregistre comme avant (T28s), sans message de refus', async () => {
    await ouvrir({ fillesPlacees: false });
    await selectionnerLeModule();
    await remplir(liste('Zone abritée', panneau()), '');
    expect(messages().some((t) => /chapelle/i.test(t))).toBe(false);
    await toucher(bouton('Enregistrer'));
    await attendre(() => placements.length === 1, 'un enregistrement');
    await attendre(() => lignes('SELECT zone_id FROM batiment WHERE id = ?', [B_MODULE])[0]?.zone_id === null, 'serre détachée');
  });
});

describe('T112c : retirer le module (comportement de T97, figé)', () => {
  it('« Retirer ce bâtiment » sur un module aux zones libres : la serre et TOUTES ses zones filles partent ensemble, aucune zone ne reste sur des chapelles sans serre', async () => {
    await ouvrir({ fillesPlacees: true });
    await selectionnerLeModule();
    await toucher(bouton(BR.retirerBatiment));
    await attendre(() => un(TR.confirmation) !== null, 'confirmation');
    expect(texte(un(TR.confirmation))).toMatch(/1 bâtiment, 3 zones/);
    await toucher(bouton(BR.retirer));
    await attendre(() => placements.length === 1, 'un seul lot');
    await attendre(() => lignes('SELECT supprime_le FROM batiment WHERE id = ?', [B_MODULE])[0]?.supprime_le !== null, 'serre retirée');
    const vivantes = lignes('SELECT id FROM zone WHERE zone_parente_id = ? AND supprime_le IS NULL AND chapelle_debut IS NOT NULL', [Z_MODULE]);
    expect(vivantes, 'aucune zone fille restée sur des chapelles').toEqual([]);
  });
});
