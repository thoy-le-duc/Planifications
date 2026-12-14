// @vitest-environment happy-dom
/**
 * Tests d'acceptation T97 — retirer un bâtiment, vider le plan, dans l'éditeur (docs/backlog/T97-retirer-plan.md, règles 1 à 6), rendu pour de vrai
 * (happy-dom), base mémoire, vraie porte. Contrat de l'écran : ./test/contrat-retrait.ts ; calcul : packages/core/src/placement/retrait.test.ts.
 *
 * Ferme de test : celle du placement avec `origine`, `triTunnel` et `saison` : bâtiment « Tri-tunnel » (zone « Tri-tunnel », sous-zones « Manon 1 » à
 * « Manon 3 », planches M1-1, M1-2, M2-1…M2-4, M3-1, T-1), « Hangar », « Serre M1 », zones « Tunnel 1 » et « Plein champ » (planche PC-01). S'y ajoutent :
 *   - un lieu de rangement sur « Tri-tunnel » (sans outil), un chemin, un point du plan ;
 *   - 2 séries (prévue s1, en cours s2) sur M1-1 et M1-2 : « Manon 1 » est retenue (2 séries) ; une série TERMINÉE sur M3-1 : ne retient pas ;
 *   - une plantation en place sur M2-1 : « Manon 2 » est retenue (1 plantation) ;
 *   - un assolement d'une saison qui finit en 2099 sur « Plein champ » : retenue (1 assolement) ; un assolement d'une saison finie en 2020 sur « Tunnel 1 » : non ;
 *   - une récolte (évènement) sur la série s1.
 * « Tri-tunnel » (zone) est gardée parce qu'elle contient « Manon 1 » et « Manon 2 ».
 *
 * RELECTURE CRITIQUE : l'historique de culture retient quelle que soit sa date : la série terminée de M3-1 retient « Manon 3 » (« historique : 1 série »),
 * l'assolement de la saison finie de 2020 retient « Tunnel 1 » (« historique : 1 assolement ») ; un bâtiment dont la zone abritée est gardée est gardé aussi.
 * Une serre « Serre B » (zone « Serre B », sous-zones « B1 » et « B2 », 3 planches libres, un lieu vide) est la seule qui se retire entière.
 *
 * Retirer « Serre B » : 1 bâtiment, 3 zones, 3 planches, 1 lieu, rien de gardé.
 * Retirer « Tri-tunnel » : sa zone est gardée (elle contient Manon 1 à 3, retenues) donc la serre aussi ; seules M2-2, M2-3, M2-4 et T-1 partent (4 planches).
 * Vider le plan : 3 bâtiments (Hangar, Serre M1, Serre B), 3 zones (Serre B, B1, B2), 8 planches (PC-01, M2-2 à M2-4, T-1, B1-1, B1-2, B2-1), 1 chemin,
 * 1 point, 1 lieu (celui de « Serre B » ; celui de « Tri-tunnel » reste avec elle).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { aBouton, attendre, bouton, champ, desactive, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_RETRAIT as BR, TESTID_RETRAIT as TR } from './test/contrat-retrait.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, HANGAR, MANON_PLANCHES, SAISON, TRI_TUNNEL, UTILISATEUR, ZONE_CHAMP, ZONE_TRI, ZONE_TUNNEL } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-10-30T08:00:00.000Z');
const HORO = '2026-01-01T08:00:00.000Z';

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Ligne = Readonly<Record<string, string | number | null>>;
const id = (n: number): string => `0192f0c1-28b0-7000-8000-${n.toString(16).padStart(12, '0')}`;
const S2099 = id(0x41);
const S2020 = id(0x42);
const SERIES = [id(0xa1), id(0xa2), id(0xa3)] as const;
const PLANTATION = id(0xa8);
const CHEMIN_PLAN = id(0xb1);
const POINT_PLAN = id(0xb2);
const LIEU = id(0xb3);
const M3_1 = MANON_PLANCHES[2][0];
const BATIMENT_B = id(0x86);

/** L'historique de culture, plus le reste que le retrait ne touche pas. */
const HISTORIQUE = ['serie', 'occupation', 'plantation', 'assolement', 'evenement', 'saison'] as const;
const PLAN = ['batiment', 'zone', 'emplacement', 'chemin', 'point_plan', 'lieu_rangement'] as const;

function semer(b: BaseMemoire): void {
  const r = (sql: string, p: readonly unknown[]): void => {
    b.recevoir(sql, p);
  };
  for (const [sid, fin] of [[S2099, '2099-12-31'], [S2020, '2020-12-31']] as const) {
    r(`INSERT INTO saison (id, ferme_id, nom, debut, fin, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, '2019-01-01', ?, ?, ?, NULL)`, [sid, FERME, `Saison ${fin}`, fin, HORO, HORO]);
  }
  const serie = (sid: string, statut: string): void => {
    r(`INSERT INTO serie (id, ferme_id, saison_id, parametres, ancre_type, ancre_date, longueur_m, statut, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, '{}', 'semis', '2026-03-01', 30, ?, ?, ?, NULL)`, [sid, FERME, SAISON, statut, HORO, HORO]);
  };
  serie(SERIES[0], 'prevue');
  serie(SERIES[1], 'en_cours');
  serie(SERIES[2], 'terminee');
  r(`INSERT INTO plantation (id, ferme_id, date_plantation, date_arrachage, cree_le, modifie_le, supprime_le) VALUES (?, ?, '2025-04-01', NULL, ?, ?, NULL)`, [PLANTATION, FERME, HORO, HORO]);
  const occupation = (n: number, emplacement: string, serieId: string | null, plantationId: string | null): void => {
    r(`INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, plantation_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, 30, '2026-03-01', '2026-07-01', ?, ?, NULL)`, [id(n), FERME, emplacement, serieId, plantationId, HORO, HORO]);
  };
  occupation(0xa4, MANON_PLANCHES[0][0], SERIES[0], null);
  occupation(0xa5, MANON_PLANCHES[0][1], SERIES[1], null);
  occupation(0xa6, M3_1, SERIES[2], null);
  occupation(0xa7, MANON_PLANCHES[1][0], null, PLANTATION);
  r(`INSERT INTO assolement (id, ferme_id, saison_id, zone_id, nature, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'culture', ?, ?, NULL)`, [id(0xa9), FERME, S2099, ZONE_CHAMP, HORO, HORO]);
  r(`INSERT INTO assolement (id, ferme_id, saison_id, zone_id, nature, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'culture', ?, ?, NULL)`, [id(0xaa), FERME, S2020, ZONE_TUNNEL, HORO, HORO]);
  r(`INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, cree_le) VALUES (?, ?, 'recolte', '2026-06-01', ?, ?, 'saisie', ?, ?)`, [id(0xab), FERME, HORO, UTILISATEUR, SERIES[0], HORO]);
  r(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Allée', '[{"x":0,"y":0},{"x":20,"y":0}]', 2, ?, ?, NULL)`, [CHEMIN_PLAN, FERME, HORO, HORO]);
  r(`INSERT INTO point_plan (id, ferme_id, nom, sorte, x_m, y_m, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Robinet', 'repere', 5, 5, ?, ?, NULL)`, [POINT_PLAN, FERME, HORO, HORO]);
  r(`INSERT INTO lieu_rangement (id, ferme_id, batiment_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, NULL)`, [LIEU, FERME, TRI_TUNNEL, HORO, HORO]);
  // « Serre B » : une serre sans rien de retenu, qui se retire entière.
  const zone = (zid: string, nom: string, parent: string | null): void => {
    r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'serre', NULL, NULL, ?, ?, NULL)`, [zid, FERME, nom, parent, HORO, HORO]);
  };
  zone(id(0x80), 'Serre B', null);
  zone(id(0x81), 'B1', id(0x80));
  zone(id(0x82), 'B2', id(0x80));
  for (const [n, zid, code] of [[0x83, id(0x81), 'B1-1'], [0x84, id(0x81), 'B1-2'], [0x85, id(0x82), 'B2-1']] as const) {
    r(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, 'planche', 20, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
      [id(n), FERME, zid, code, HORO, HORO],
    );
  }
  r(
    `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Serre B', 'serre_tunnel', 40, 10, 4, 300, 100, 0, ?, ?, ?, NULL)`,
    [BATIMENT_B, FERME, id(0x80), HORO, HORO],
  );
  r(`INSERT INTO lieu_rangement (id, ferme_id, batiment_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, NULL)`, [id(0x87), FERME, BATIMENT_B, HORO, HORO]);
}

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
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => banc?.base.lireDirect<Ligne>(sql, p) ?? [];
const compte = (sql: string, p: readonly unknown[] = []): number => Number(lignes(sql, p)[0]?.n ?? -1);
const nombre = (e: Element, a: string): number => Number(e.getAttribute(a));

interface Options {
  readonly role?: 'equipier';
  readonly verrouille?: boolean;
  readonly avant?: (b: BaseMemoire) => void;
}
async function ouvrir(o: Options = {}): Promise<Banc> {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true, triTunnel: true, saison: true, ...(o.role === undefined ? {} : { role: o.role }) });
  semer(base);
  o.avant?.(base);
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
  if (o.verrouille !== true) await deverrouiller();
  await attendre(() => document.querySelector(`[data-testid="${T.batiment}"][data-id="${TRI_TUNNEL}"]`) !== null, 'tri-tunnel affiché');
  return b;
}

async function choisirTriTunnel(batiment: string = TRI_TUNNEL): Promise<void> {
  const el = document.querySelector<HTMLElement>(`[data-testid="${T.batiment}"][data-id="${batiment}"]`);
  await act(async () => {
    el?.focus();
    el?.dispatchEvent(new FocusEvent('focus'));
    el?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
async function ouvrirConfirmationBatiment(batiment: string = BATIMENT_B): Promise<void> {
  await choisirTriTunnel(batiment);
  await toucher(bouton(BR.retirerBatiment, un(T.panneau) ?? document.body));
  await attendre(() => un(TR.confirmation) !== null, 'confirmation du retrait');
}
/** « Vider le plan » : un bouton à part (`vider-plan`), au style de danger, dans le panneau de l'éditeur ; plus dans le menu « Ajouter ». */
function trouverViderPlan(): HTMLElement {
  const b = un(TR.vider);
  expect(b, 'le bouton « Vider le plan » (vider-plan)').not.toBeNull();
  if (b === null) throw new Error('bouton absent');
  return b;
}
async function ouvrirConfirmationPlan(): Promise<void> {
  await toucher(trouverViderPlan());
  await attendre(() => un(TR.confirmation) !== null, 'confirmation du retrait');
}
const confirmation = (): HTMLElement => {
  const c = un(TR.confirmation);
  expect(c, 'la confirmation est ouverte').not.toBeNull();
  if (c === null) throw new Error('confirmation absente');
  return c;
};
const gardes = (): string[] => tous(TR.garde).map((g) => texte(g)).sort();

/** Les lignes d'une table, sans `modifie_le` (l'annulation le met à jour). */
const sansModif = (l: Ligne): Ligne => Object.fromEntries(Object.entries(l).filter(([c]) => c !== 'modifie_le'));
const photo = (tables: readonly string[]): Record<string, Ligne[]> => Object.fromEntries(tables.map((t) => [t, lignes(`SELECT * FROM ${t} ORDER BY id`)]));
const vivants = (t: string): number => compte(`SELECT count(*) AS n FROM ${t} WHERE ferme_id = ? AND supprime_le IS NULL`, [FERME]);

describe('T97 : les deux gestes, pour le gérant en mode édition seulement', () => {
  it('gérant, plan déverrouillé : « Vider le plan » est proposé ; « Retirer ce bâtiment » dans le panneau du bâtiment choisi', async () => {
    await ouvrir();
    expect(trouverViderPlan().textContent).toContain('Vider le plan');
    await choisirTriTunnel();
    expect(aBouton(BR.retirerBatiment, un(T.panneau) ?? document.body)).toBe(true);
  });

  it('plan verrouillé : ni l’un ni l’autre', async () => {
    await ouvrir({ verrouille: true });
    expect(un(TR.vider)).toBeNull();
    await choisirTriTunnel();
    expect(aBouton(BR.retirerBatiment)).toBe(false);
  });

  it('équipier : ni l’un ni l’autre', async () => {
    await ouvrir({ role: 'equipier', verrouille: true });
    expect(un(TR.vider)).toBeNull();
    await choisirTriTunnel();
    expect(aBouton(BR.retirerBatiment)).toBe(false);
  });

  it('aucun bâtiment choisi : pas de « Retirer ce bâtiment »', async () => {
    await ouvrir();
    expect(aBouton(BR.retirerBatiment)).toBe(false);
  });
});

describe('T97 règle 4 : la confirmation', () => {
  const COMPTES = ['data-batiments', 'data-zones', 'data-planches', 'data-chemins', 'data-points', 'data-lieux'];

  it('« Retirer ce bâtiment » sur « Serre B » : dialogue « Retirer », comptes (1 bâtiment, 3 zones, 3 planches, 1 lieu), rien de gardé ; rien d’écrit', async () => {
    const b = await ouvrir();
    await ouvrirConfirmationBatiment();
    expect(confirmation().getAttribute('role')).toBe('dialog');
    const c = un(TR.comptes);
    expect(texte(c)).toContain('1 bâtiment');
    expect(texte(c)).toContain('3 zones');
    expect(texte(c)).toContain('3 planches');
    expect(COMPTES.map((a) => nombre(c ?? document.body, a))).toEqual([1, 3, 3, 0, 0, 1]);
    expect(gardes()).toEqual([]);
    expect(aBouton(BR.retirer, confirmation())).toBe(true);
    expect(aBouton(BR.garderTout, confirmation())).toBe(true);
    expect(b.placements).toEqual([]);
  });

  it('« Retirer ce bâtiment » sur « Tri-tunnel » : la serre et sa zone sont gardées (elle contient des zones retenues), seules 4 planches partent', async () => {
    const b = await ouvrir();
    await ouvrirConfirmationBatiment(TRI_TUNNEL);
    const c = un(TR.comptes);
    expect(COMPTES.map((a) => nombre(c ?? document.body, a))).toEqual([0, 0, 4, 0, 0, 0]);
    expect(gardes()).toEqual(
      [
        'Gardé : Manon 1 (2 séries)',
        'Gardé : Manon 2 (1 plantation)',
        'Gardé : Manon 3 (historique : 1 série)',
        'Gardé : Tri-tunnel (abrite Tri-tunnel)',
        'Gardé : Tri-tunnel (contient Manon 1, Manon 2, Manon 3)',
      ].sort(),
    );
    expect(b.placements).toEqual([]);
  });

  it('« Vider le plan » : 3 bâtiments, 3 zones, 8 planches, 1 chemin, 1 point, 1 lieu ; gardés avec leur raison, historique compris', async () => {
    const b = await ouvrir();
    await ouvrirConfirmationPlan();
    const c = un(TR.comptes);
    expect(COMPTES.map((a) => nombre(c ?? document.body, a))).toEqual([3, 3, 8, 1, 1, 1]);
    expect(gardes()).toEqual(
      [
        'Gardé : Manon 1 (2 séries)',
        'Gardé : Manon 2 (1 plantation)',
        'Gardé : Manon 3 (historique : 1 série)',
        'Gardé : Plein champ (1 assolement)',
        'Gardé : Tri-tunnel (abrite Tri-tunnel)',
        'Gardé : Tri-tunnel (contient Manon 1, Manon 2, Manon 3)',
        'Gardé : Tunnel 1 (historique : 1 assolement)',
      ].sort(),
    );
    expect(b.placements).toEqual([]);
  });

  it('« Garder tout » : la confirmation se ferme, rien n’est écrit, le plan est intact', async () => {
    const b = await ouvrir();
    const avant = photo([...PLAN, ...HISTORIQUE]);
    await ouvrirConfirmationPlan();
    await toucher(bouton(BR.garderTout, confirmation()));
    expect(un(TR.confirmation)).toBeNull();
    expect(b.placements).toEqual([]);
    expect(photo([...PLAN, ...HISTORIQUE])).toEqual(avant);
  });
});

describe('T97 règle 5 : « Retirer » écrit un seul lot, « Annuler l’enregistrement » rétablit tout', () => {
  async function retirerLeBatiment(): Promise<{ b: Banc; avant: Record<string, Ligne[]> }> {
    const b = await ouvrir();
    const avant = photo([...PLAN, ...HISTORIQUE]);
    await ouvrirConfirmationBatiment();
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre B' AND supprime_le IS NULL") === 0, 'bâtiment retiré');
    return { b, avant };
  }

  it('un seul porte.placer ; en base : « Serre B », son lieu, ses 3 zones et ses 3 planches ont supprime_le, rien n’est effacé (aucun DELETE) ; « Tri-tunnel » et ses Manon n’ont pas bougé', async () => {
    const { b, avant } = await retirerLeBatiment();
    expect(b.placements).toHaveLength(1);
    expect(un(TR.confirmation)).toBeNull();
    const retire = (t: string): number => compte(`SELECT count(*) AS n FROM ${t} WHERE ferme_id = ? AND supprime_le IS NOT NULL`, [FERME]);
    expect([retire('batiment'), retire('zone'), retire('emplacement'), retire('lieu_rangement'), retire('chemin'), retire('point_plan')]).toEqual([1, 3, 3, 1, 0, 0]);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom IN ('Serre B', 'B1', 'B2') AND supprime_le IS NOT NULL")).toBe(3);
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom IN ('Tri-tunnel', 'Manon 1', 'Manon 2', 'Manon 3') AND supprime_le IS NULL")).toBe(4);
    expect(compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Tri-tunnel' AND supprime_le IS NULL")).toBe(1);
    for (const t of PLAN) expect(lignes(`SELECT id FROM ${t}`).length, `aucune ligne de ${t} effacée`).toBe((avant[t] ?? []).length);
  });

  it('l’historique de culture (séries, occupations, plantations, assolements, récoltes, saisons) est identique après le retrait', async () => {
    const { avant } = await retirerLeBatiment();
    for (const t of HISTORIQUE) expect(photo([t])[t], t).toEqual(avant[t]);
    expect(avant.serie).toHaveLength(3);
    expect(avant.evenement).toHaveLength(1);
  });

  it('« Annuler l’enregistrement » : un second appel, tout est rétabli (supprime_le remis à null), l’historique est toujours identique', async () => {
    const { b, avant } = await retirerLeBatiment();
    await attendre(() => un(T.annuler) !== null, '« Annuler l’enregistrement »');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre B' AND supprime_le IS NULL") === 1, 'bâtiment rétabli');
    expect(b.placements).toHaveLength(2);
    for (const t of HISTORIQUE) expect(photo([t])[t], t).toEqual(avant[t]);
    for (const t of PLAN) expect(photo([t])[t]?.map(sansModif), t).toEqual(avant[t]?.map(sansModif));
  });

  it('« Vider le plan » : un seul lot ; l’origine du plan, les saisons et l’historique ne bougent pas ; les zones retenues restent', async () => {
    const b = await ouvrir();
    const avant = photo([...PLAN, ...HISTORIQUE, 'ferme']);
    await ouvrirConfirmationPlan();
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 1, 'plan vidé');
    expect(b.placements).toHaveLength(1);
    expect([vivants('batiment'), vivants('chemin'), vivants('point_plan'), vivants('lieu_rangement')]).toEqual([1, 0, 0, 1]);
    expect(lignes('SELECT nom FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL', [FERME]).map((x) => x.nom)).toEqual(['Tri-tunnel']);
    expect(lignes('SELECT nom FROM zone WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY nom', [FERME]).map((z) => z.nom)).toEqual(['Manon 1', 'Manon 2', 'Manon 3', 'Plein champ', 'Tri-tunnel', 'Tunnel 1']);
    expect(lignes('SELECT code FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY code', [FERME]).map((p) => p.code)).toEqual(['M1-1', 'M1-2', 'M2-1', 'M3-1']);
    for (const t of [...HISTORIQUE, 'ferme']) expect(photo([t])[t], t).toEqual(avant[t]);
  });

  it('« Vider le plan » puis « Annuler l’enregistrement » : tout est rétabli, l’historique identique', async () => {
    const b = await ouvrir();
    const avant = photo([...PLAN, ...HISTORIQUE]);
    await ouvrirConfirmationPlan();
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 1, 'plan vidé');
    await attendre(() => un(T.annuler) !== null, '« Annuler l’enregistrement »');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => vivants('batiment') === 4, 'plan rétabli');
    expect(b.placements).toHaveLength(2);
    for (const t of HISTORIQUE) expect(photo([t])[t], t).toEqual(avant[t]);
    for (const t of PLAN) expect(photo([t])[t]?.map(sansModif), t).toEqual(avant[t]?.map(sansModif));
  });
});

describe('T97 règle 5 : au-delà de 500 écritures', () => {
  /** 500 planches de plus dans « Tunnel 1 » : « Vider le plan » ferait plus de 500 écritures. */
  const beaucoup = (b: BaseMemoire): void => {
    for (let i = 0; i < 500; i++) {
      b.recevoir(
        `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
         VALUES (?, ?, ?, ?, 'planche', 10, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
        [id(0x1000 + i), FERME, ZONE_TUNNEL, `X${String(i)}`, HORO, HORO],
      );
    }
  };

  it('« Vider le plan » : refusé avant d’écrire, avec le message ; « Retirer » n’est pas possible, rien n’est écrit', async () => {
    const b = await ouvrir({ avant: beaucoup });
    await ouvrirConfirmationPlan();
    expect(texte(un(TR.refus))).toContain('Trop d’éléments pour un seul retrait : retirez d’abord quelques serres une par une');
    expect(un(TR.refus)?.getAttribute('role')).toBe('alert');
    expect(!aBouton(BR.retirer, confirmation()) || desactive(bouton(BR.retirer, confirmation()))).toBe(true);
    expect(aBouton(BR.garderTout, confirmation())).toBe(true);
    expect(b.placements).toEqual([]);
    expect(vivants('batiment')).toBe(4);
  });

  it('« Retirer ce bâtiment » reste permis : une serre est loin des 500 écritures', async () => {
    await ouvrir({ avant: beaucoup });
    await ouvrirConfirmationBatiment(BATIMENT_B);
    expect(un(TR.refus)).toBeNull();
    expect(desactive(bouton(BR.retirer, confirmation()))).toBe(false);
  });
});

describe('T97 règle 6 : la ferme ouverte seulement', () => {
  /** Une autre ferme (jamais ouverte) : bâtiment, zone, planche, chemin. */
  const autreFerme = (b: BaseMemoire): void => {
    const f = id(0xf0);
    b.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, cree_le, modifie_le, supprime_le) VALUES (?, 'Autre ferme', 'Europe/Paris', ?, ?, NULL)`, [f, HORO, HORO]);
    b.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Zone voisine', NULL, 'tunnel', NULL, NULL, ?, ?, NULL)`, [id(0xf1), f, HORO, HORO]);
    b.recevoir(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Bâtiment voisin', 'hangar', 10, 5, 3, 0, 0, 0, NULL, ?, ?, NULL)`,
      [id(0xf2), f, HORO, HORO],
    );
    b.recevoir(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Allée voisine', '[{"x":0,"y":0},{"x":9,"y":0}]', 2, ?, ?, NULL)`, [id(0xf3), f, HORO, HORO]);
  };

  it('« Vider le plan » ne touche à rien de l’autre ferme', async () => {
    const b = await ouvrir({ avant: autreFerme });
    await ouvrirConfirmationPlan();
    expect(texte(un(TR.comptes))).toContain('3 bâtiments');
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 1, 'plan vidé');
    for (const [t, n] of [['batiment', 1], ['zone', 1], ['chemin', 1]] as const) {
      expect(compte(`SELECT count(*) AS n FROM ${t} WHERE ferme_id = ? AND supprime_le IS NULL`, [id(0xf0)]), `${t} de l’autre ferme`).toBe(n);
    }
    const toutes = b.placements.flat() as readonly { readonly id?: string }[];
    expect(toutes.filter((c) => [id(0xf1), id(0xf2), id(0xf3)].includes(c.id ?? ''))).toEqual([]);
  });
});

describe('T97 : un lieu de rangement qui contient des outils est retenu, avec son bâtiment', () => {
  /** Le « Hangar » range 3 outils sur la place « mur nord » : il ne se retire pas. */
  const rangement = (b: BaseMemoire): void => {
    const lieu = id(0xd1);
    b.recevoir(`INSERT INTO lieu_rangement (id, ferme_id, batiment_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, NULL)`, [lieu, FERME, HANGAR, HORO, HORO]);
    b.recevoir(`INSERT INTO place_rangement (id, ferme_id, lieu_rangement_id, nom, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, 'mur nord', ?, ?, NULL)`, [id(0xd2), FERME, lieu, HORO, HORO]);
    for (const n of [0xd3, 0xd4, 0xd5]) {
      b.recevoir(`INSERT INTO outil (id, ferme_id, nom, lieu_rangement_id, place_rangement_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`, [id(n), FERME, `Outil ${n.toString(16)}`, lieu, id(0xd2), HORO, HORO]);
    }
  };

  it('« Retirer ce bâtiment » sur le Hangar : « Gardé : Hangar, mur nord (3 outils rangés) » et « Gardé : Hangar (rangement de 3 outils) »', async () => {
    const b = await ouvrir({ avant: rangement });
    await choisirTriTunnel(HANGAR);
    await toucher(bouton(BR.retirerBatiment, un(T.panneau) ?? document.body));
    await attendre(() => un(TR.confirmation) !== null, 'confirmation du retrait');
    expect(gardes()).toEqual(expect.arrayContaining(['Gardé : Hangar, mur nord (3 outils rangés)', 'Gardé : Hangar (rangement de 3 outils)']));
    expect(b.placements).toEqual([]);
  });

  it('« Vider le plan » : le Hangar et son lieu sont gardés (2 bâtiments retirés au lieu de 3), les outils et la place ne bougent pas', async () => {
    const b = await ouvrir({ avant: rangement });
    const avant = photo(['outil', 'place_rangement']);
    await ouvrirConfirmationPlan();
    expect(gardes()).toEqual(expect.arrayContaining(['Gardé : Hangar, mur nord (3 outils rangés)', 'Gardé : Hangar (rangement de 3 outils)']));
    const c = un(TR.comptes);
    expect(['data-batiments', 'data-lieux'].map((a) => nombre(c ?? document.body, a))).toEqual([2, 1]);
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 2, 'plan vidé');
    expect(lignes('SELECT nom FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY nom', [FERME]).map((x) => x.nom)).toEqual(['Hangar', 'Tri-tunnel']);
    expect(compte('SELECT count(*) AS n FROM lieu_rangement WHERE batiment_id = ? AND supprime_le IS NULL', [HANGAR])).toBe(1);
    expect(photo(['outil', 'place_rangement'])).toEqual(avant);
  });

  it('un lieu posé sur un point du plan (« Robinet ») qui range 2 outils retient son point : « Gardé : Robinet (rangement de 2 outils) », le point n’est pas retiré', async () => {
    const b = await ouvrir({
      avant: (base) => {
        const lieu = id(0xd6);
        base.recevoir(`INSERT INTO lieu_rangement (id, ferme_id, point_plan_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, NULL)`, [lieu, FERME, POINT_PLAN, HORO, HORO]);
        base.recevoir(`INSERT INTO place_rangement (id, ferme_id, lieu_rangement_id, nom, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, 'étagère', ?, ?, NULL)`, [id(0xd7), FERME, lieu, HORO, HORO]);
        for (const n of [0xd8, 0xd9]) {
          base.recevoir(`INSERT INTO outil (id, ferme_id, nom, lieu_rangement_id, place_rangement_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`, [id(n), FERME, `Outil ${n.toString(16)}`, lieu, id(0xd7), HORO, HORO]);
        }
      },
    });
    await ouvrirConfirmationPlan();
    expect(gardes()).toEqual(expect.arrayContaining(['Gardé : Robinet (rangement de 2 outils)', 'Gardé : Robinet, étagère (2 outils rangés)']));
    expect(nombre(un(TR.comptes) ?? document.body, 'data-points')).toBe(0);
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 1, 'plan vidé');
    expect(vivants('point_plan')).toBe(1);
  });

  it('des gouttières (fraises hors-sol) : « Vider le plan » retire la libre, garde celle qu’une série occupe, et l’annulation rétablit la libre', async () => {
    const G_LIBRE = id(0xe1);
    const G_OCCUPEE = id(0xe2);
    const b = await ouvrir({
      avant: (base) => {
        for (const [g, code] of [[G_LIBRE, 'G1'], [G_OCCUPEE, 'G2']] as const) {
          base.recevoir(
            `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, nombre_pains, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
             VALUES (?, ?, ?, ?, 'gouttiere', 12, NULL, 48, 96, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
            [g, FERME, ZONE_TUNNEL, code, HORO, HORO],
          );
        }
        base.recevoir(
          `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 12, '2026-03-01', '2099-07-01', ?, ?, NULL)`,
          [id(0xe3), FERME, G_OCCUPEE, SERIES[0], HORO, HORO],
        );
      },
    });
    const avant = photo(HISTORIQUE);
    await ouvrirConfirmationPlan();
    expect(gardes()).toContain('Gardé : Tunnel 1 (1 série, 1 assolement)');
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && vivants('batiment') === 1, 'plan vidé');
    expect(lignes("SELECT code FROM emplacement WHERE sorte = 'gouttiere' AND supprime_le IS NULL").map((g) => g.code)).toEqual(['G2']);
    expect(lignes("SELECT nombre_places AS p, nombre_pains AS n FROM emplacement WHERE id = ?", [G_LIBRE])[0]).toEqual({ p: 48, n: 96 });
    await attendre(() => un(T.annuler) !== null, '« Annuler l’enregistrement »');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => vivants('batiment') === 4, 'plan rétabli');
    expect(lignes("SELECT code FROM emplacement WHERE sorte = 'gouttiere' AND supprime_le IS NULL ORDER BY code").map((g) => g.code)).toEqual(['G1', 'G2']);
    for (const t of HISTORIQUE) expect(photo([t])[t], t).toEqual(avant[t]);
  });
});

describe('T97 relecture : « Vider le plan » est un bouton à part', () => {
  it('`vider-plan` : visible sans ouvrir « Ajouter », au style de danger, et le menu « Ajouter » ne le contient plus', async () => {
    await ouvrir();
    const b = trouverViderPlan();
    expect(b.className).toMatch(/danger/);
    await toucher(bouton('Ajouter'));
    expect(aBouton(BR.viderPlan), 'un seul bouton « Vider le plan »').toBe(true);
    expect(document.querySelectorAll(`[data-testid="${TR.vider}"]`)).toHaveLength(1);
  });
});

describe('T97 relecture : une sous-zone abritée par un autre bâtiment', () => {
  /** « Manon 4 », sous-zone de « Tri-tunnel » (une planche libre « M4-1 »), abritée par le bâtiment « Tunnel Manon 4 ». */
  const manon4 = (b: BaseMemoire): void => {
    b.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Manon 4', ?, 'tunnel', NULL, NULL, ?, ?, NULL)`, [id(0xc0), FERME, ZONE_TRI, HORO, HORO]);
    b.recevoir(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, 'M4-1', 'planche', 38, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
      [id(0xc1), FERME, id(0xc0), HORO, HORO],
    );
    b.recevoir(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Tunnel Manon 4', 'serre_tunnel', 40, 9.6, 4, 300, 140, 0, ?, ?, ?, NULL)`,
      [id(0xc2), FERME, id(0xc0), HORO, HORO],
    );
  };

  it('« Retirer ce bâtiment » sur « Tri-tunnel » réussit : « Manon 4 » est gardée (« abritée par Tunnel Manon 4 ») avec sa planche et son bâtiment ; la porte accepte le lot', async () => {
    const b = await ouvrir({ avant: manon4 });
    await ouvrirConfirmationBatiment(TRI_TUNNEL);
    expect(gardes()).toContain('Gardé : Manon 4 (abritée par Tunnel Manon 4)');
    expect(gardes()).toContain('Gardé : Tri-tunnel (contient Manon 1, Manon 2, Manon 3, Manon 4)');
    expect(un(TR.refus)).toBeNull();
    await toucher(bouton(BR.retirer, confirmation()));
    await attendre(() => b.placements.length === 1 && compte("SELECT count(*) AS n FROM emplacement WHERE code IN ('M2-2', 'M2-3', 'M2-4', 'T-1') AND supprime_le IS NULL") === 0, 'lot écrit');
    expect(compte("SELECT count(*) AS n FROM zone WHERE nom = 'Manon 4' AND supprime_le IS NULL")).toBe(1);
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code = 'M4-1' AND supprime_le IS NULL")).toBe(1);
    expect(compte("SELECT count(*) AS n FROM batiment WHERE nom IN ('Tunnel Manon 4', 'Tri-tunnel') AND supprime_le IS NULL")).toBe(2);
  });
});

describe('T97 relecture : le retrait est refusé tant que l’éditeur a un état non enregistré', () => {
  const MESSAGE = /enregistr|abandonn|termin|annul/i;
  const messageAffiche = (): boolean => [...document.querySelectorAll('[role="alert"], [role="status"]')].some((e) => MESSAGE.test(texte(e)));

  it('un changement non enregistré (un bâtiment déplacé) : « Vider le plan » et « Retirer ce bâtiment » n’ouvrent pas la confirmation et disent pourquoi', async () => {
    const b = await ouvrir();
    await choisirTriTunnel(BATIMENT_B);
    await remplir(champ('x (m)', un(T.panneau) ?? document.body), '123');
    await toucher(bouton(BR.retirerBatiment, un(T.panneau) ?? document.body));
    expect(un(TR.confirmation)).toBeNull();
    expect(messageAffiche()).toBe(true);
    await toucher(trouverViderPlan());
    expect(un(TR.confirmation)).toBeNull();
    expect(b.placements).toEqual([]);
  });

  it('un tracé en cours (« Tracer un chemin ») : « Vider le plan » est refusé', async () => {
    await ouvrir();
    await toucher(bouton('Tracer un chemin'));
    await toucher(trouverViderPlan());
    expect(un(TR.confirmation)).toBeNull();
    expect(messageAffiche()).toBe(true);
  });

  it('sans rien de non enregistré, la confirmation s’ouvre', async () => {
    await ouvrir();
    await ouvrirConfirmationPlan();
    expect(un(TR.confirmation)).not.toBeNull();
  });
});

describe('T97 relecture : le jour des règles de rétention est celui de la ferme, lu au moment du geste', () => {
  /** « Zone fin » porte un assolement d'une saison qui finit le 2026-12-14 : actif ce jour-là, de l'historique le lendemain (jour de la ferme, Europe/Paris). */
  const zoneFin = (b: BaseMemoire): void => {
    b.recevoir(`INSERT INTO saison (id, ferme_id, nom, debut, fin, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Saison courte', '2026-06-01', '2026-12-14', ?, ?, NULL)`, [id(0xd0), FERME, HORO, HORO]);
    b.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Zone fin', NULL, 'plein_champ', NULL, NULL, ?, ?, NULL)`, [id(0xd1), FERME, HORO, HORO]);
    b.recevoir(`INSERT INTO assolement (id, ferme_id, saison_id, zone_id, nature, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'culture', ?, ?, NULL)`, [id(0xd2), FERME, id(0xd0), id(0xd1), HORO, HORO]);
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('éditeur ouvert le 1er décembre, geste le 14 à 23 h 30 UTC (il est déjà le 15 à Paris) : « historique : 1 assolement », pas « 1 assolement »', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    await ouvrir({ avant: zoneFin });
    vi.setSystemTime(new Date('2026-12-14T23:30:00Z'));
    await ouvrirConfirmationPlan();
    expect(gardes()).toContain('Gardé : Zone fin (historique : 1 assolement)');
  });

  it('même éditeur, geste le 14 à 10 h UTC (le 14 à Paris) : « 1 assolement » (actif)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
    await ouvrir({ avant: zoneFin });
    vi.setSystemTime(new Date('2026-12-14T10:00:00Z'));
    await ouvrirConfirmationPlan();
    expect(gardes()).toContain('Gardé : Zone fin (1 assolement)');
  });
});
