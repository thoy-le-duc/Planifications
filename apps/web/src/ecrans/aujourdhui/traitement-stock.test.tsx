// @vitest-environment happy-dom
/**
 * Tests d'acceptation T195 — le stock à la saisie d'un traitement (docs/backlog/T195-stock-produits.md,
 * règles 4 à 6). Vrai écran (happy-dom), ferme du jour, sans réseau.
 * Contrat : ../ferme/phyto/test/contrat-stock.ts.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import type { CatalogueEphy, ProduitEphy } from '@planif/core/ephy';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import type { ProprietesSaisieTraitement } from './traitement/index.ts';
import { ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { attendre, bouton, champ, dialogue, dialogueOuEchec, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';

const CHEMIN = './traitement/index.ts';
const AUJOURDHUI = '2026-09-30';
const id = (n: number) => `0192f0c1-1953-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ACCORD = id(1);
const FRAISIOR = id(2);
const MAISON = id(3);
const VERTIMEC = id(4);
const RETIRE = id(5);

const ephy = (amm: string, nom: string, culture: string, retireLe: string | null = null): ProduitEphy => ({
  amm,
  nom,
  autresNoms: [],
  substances: ['x'],
  bio: false,
  retire: retireLe !== null,
  retireLe,
  usages: [{ culture, mode: 'Trt Part.Aer.', cible: 'Thrips', dose: { valeur: 0.2, unite: 'L/ha' }, dar: 3 }],
});
const CATALOGUE: CatalogueEphy = {
  format: 1,
  source: 'E-Phy, Anses',
  licence: 'Licence Ouverte 2.0',
  dateBase: '2026-10-14',
  produits: [ephy('2060100', 'ACCORD', 'Tomate - Aubergine'), ephy('2060098', 'FRAISIOR', 'Fraisier'), ephy('2060104', 'VERTIMEC', 'Tomate - Aubergine'), ephy('2060105', 'RETIRE', 'Tomate - Aubergine', '2026-06-15')],
};

let module: { SaisieTraitement: (p: ProprietesSaisieTraitement & { chargerCatalogue?: () => Promise<CatalogueEphy> }) => unknown };
let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeAll(async () => {
  module = (await import(/* @vite-ignore */ CHEMIN)) as typeof module;
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-01-01T08:00:00.000Z';
  for (const [pid, nom, amm] of [[ACCORD, 'Accord', '2060100'], [FRAISIOR, 'Fraisior', '2060098'], [MAISON, 'Purin maison', '0000000'], [VERTIMEC, 'Vertimec', '2060104']] as const) {
    await base.execute(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'x', 3, 0, NULL, ?, ?, NULL)`,
      [pid, FERME, nom, amm, h, h],
    );
  }
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  vi.stubGlobal('fetch', () => Promise.reject(new Error('hors ligne : aucun appel réseau attendu')));
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
  vi.unstubAllGlobals();
});

let n = 0x100;
async function achat(produit: string, quantite: number): Promise<void> {
  if (!Object.keys(TABLES_LOCALES).includes('mouvement_produit_phyto')) throw new Error('TABLES_LOCALES ne contient pas encore mouvement_produit_phyto (T195)');
  await base.execute(
    `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, numero_lot, note, cree_le) VALUES (?, ?, ?, '2026-09-01', ?, 'L', 'achat', NULL, NULL, '2026-09-01T08:00:00.000Z')`,
    [id(n++), FERME, produit, quantite],
  );
}

const traitements = () => base.lireDirect<{ detail: string }>("SELECT detail FROM evenement WHERE type = 'traitement'");

async function ouvrir(): Promise<HTMLElement> {
  await act(async () => {
    racine.render(createElement(module.SaisieTraitement as never, { porte, fermeId: FERME, aujourdhui: AUJOURDHUI, surFermer: () => undefined, chargerCatalogue: () => Promise.resolve(CATALOGUE) }));
    await Promise.resolve();
  });
  const choixDe = () => dialogue('Traitement')?.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`) ?? null;
  await attendre(() => choixDe() !== null, 'tomate proposée');
  const choix = choixDe();
  if (choix === null) throw new Error('culture absente');
  await toucher(choix);
  await attendre(() => dialogueOuEchec('Traitement').querySelectorAll('select').length > 0, 'formulaire');
  return dialogueOuEchec('Traitement');
}

const options = (d: HTMLElement): HTMLOptionElement[] => [...liste('Produit', d).options].filter((o) => o.value !== '');
const element = (testid: string): string => texte(document.querySelector(`[data-testid="${testid}"]`));

/** Produit choisi, 16 L/ha sur 300 m² : 0,48 L. */
async function saisir(d: HTMLElement, produit: string, unite = 'L/ha'): Promise<void> {
  await remplir(liste('Produit', d), produit);
  await remplir(champ('Dose', d), '16');
  await remplir(champ('Unité', d), unite);
  await remplir(champ('Surface traitée (m²)', d), '300');
}

const voit = async (testid: string, motif: RegExp): Promise<void> => {
  await attendre(() => motif.test(element(testid)), `${testid} ${String(motif)} (vu : « ${element(testid)} »)`);
};

describe('T195 : ferme sans stock', () => {
  it('rien ne change : mêmes produits, aucune mention de stock', async () => {
    const d = await ouvrir();
    expect(options(d).map((o) => o.value).sort()).toEqual([ACCORD, FRAISIOR, MAISON, VERTIMEC].sort());
    expect(options(d).map((o) => o.textContent).join(' ')).not.toMatch(/acheter|stock|reste/i);
    await saisir(d, VERTIMEC);
    expect(document.querySelector('[data-testid="stock-apres"], [data-testid="stock-insuffisant"]')).toBeNull();
  });
});

describe('T195 : le stock à la saisie d’un traitement', () => {
  it('trois groupes : en stock et autorisé ; en stock sans usage pour la tomate, dit ; à acheter', async () => {
    await achat(VERTIMEC, 5);
    await achat(FRAISIOR, 5);
    const d = await ouvrir();
    await attendre(() => options(d)[0]?.value === VERTIMEC, `Vertimec d’abord (vu : ${options(d).map((o) => o.textContent).join(' | ')})`);
    expect(options(d)).toHaveLength(4);
    const de = (v: string) => options(d).find((o) => o.value === v)?.textContent ?? '';
    expect(options(d)[1]?.value).toBe(FRAISIOR);
    // « Dit en toutes lettres » : dans l'option ou dans l'intitulé de son groupe.
    const groupe = options(d)[1]?.parentElement;
    expect(`${groupe instanceof HTMLOptGroupElement ? groupe.label : ''} ${de(FRAISIOR)}`).toMatch(/sans usage/i);
    expect(de(FRAISIOR)).not.toContain('à acheter');
    expect(de(VERTIMEC)).not.toContain('à acheter');
    expect(de(VERTIMEC)).not.toMatch(/sans usage/i);
    expect(de(ACCORD)).toContain('à acheter');
    expect(de(MAISON)).toContain('à acheter');
  });

  it('un stock épuisé repasse « à acheter »', async () => {
    await achat(VERTIMEC, 5);
    await achat(ACCORD, 0.000001);
    await base.execute(
      `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, numero_lot, note, cree_le) VALUES (?, ?, ?, '2026-09-02', -0.000001, 'L', 'perte', NULL, NULL, '2026-09-02T08:00:00.000Z')`,
      [id(n++), FERME, ACCORD],
    );
    const d = await ouvrir();
    await attendre(() => (options(d).find((o) => o.value === ACCORD)?.textContent ?? '').includes('à acheter'), 'Accord à acheter');
    expect(options(d)[0]?.value).toBe(VERTIMEC);
  });

  it('reste après traitement affiché, traitements déjà faits compris ; aucun mouvement écrit', async () => {
    await achat(VERTIMEC, 5);
    const d = await ouvrir();
    await saisir(d, VERTIMEC);
    await voit('stock-apres', /Reste après traitement ?: 4,52 L/);
    expect(document.querySelector('[data-testid="stock-insuffisant"]')).toBeNull();
    await remplir(champ('Cible', d), 'thrips');
    await remplir(champ('Délai avant récolte (jours)', d), '3');
    await toucher(bouton('Enregistrer', d));
    await attendre(() => traitements().length === 1, 'traitement écrit');
    expect(base.lireDirect('SELECT * FROM mouvement_produit_phyto')).toHaveLength(1);
    // Une deuxième saisie part du reste à jour.
    act(() => {
      racine.unmount();
    });
    racine = createRoot(conteneur);
    const d2 = await ouvrir();
    await saisir(d2, VERTIMEC);
    await voit('stock-apres', /4,04 L/);
  });

  it('pas assez en stock : dit, jamais bloquant', async () => {
    await achat(VERTIMEC, 0.2);
    const d = await ouvrir();
    await saisir(d, VERTIMEC);
    await voit('stock-insuffisant', /pas assez en stock/i);
    await remplir(champ('Cible', d), 'thrips');
    await remplir(champ('Délai avant récolte (jours)', d), '3');
    await toucher(bouton('Enregistrer', d));
    await attendre(() => traitements().length === 1, 'traitement écrit malgré le manque');
  });

  it('dose par hectolitre : non décompté, et c’est dit', async () => {
    await achat(VERTIMEC, 5);
    const d = await ouvrir();
    await saisir(d, VERTIMEC, 'L/hL');
    await voit('stock-apres', /non décompté|pas décompté/i);
    expect(element('stock-apres')).not.toMatch(/4,52/);
  });

  const ajouterRetire = async (): Promise<void> => {
    const h = '2026-01-01T08:00:00.000Z';
    await base.execute(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Retiré', '2060105', 'x', 3, 0, NULL, ?, ?, NULL)`,
      [RETIRE, FERME, h, h],
    );
  };

  it.each([
    ['avec du stock', true],
    ['sans aucun stock dans la ferme', false],
  ])('produit dont l’autorisation est retirée (%s) : signalé avec sa date', async (_cas, avecStock) => {
    await ajouterRetire();
    if (avecStock) await achat(RETIRE, 5);
    const d = await ouvrir();
    await remplir(liste('Produit', d), RETIRE);
    await voit('avertissement-retrait', /retiré le 15\/06\/2026/);
  });
});
