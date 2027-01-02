// @vitest-environment happy-dom
/**
 * T195, relecture — saisie d'un traitement : une surface incomplète s'enregistre « inconnue » (0, T188), jamais trop
 * petite ; la liste des produits ne bouge pas pendant qu'elle est ouverte ; rien de l'e-phy n'est relu à la frappe.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import type { CatalogueEphy, ProduitEphy } from '@planif/core/ephy';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, dialogueOuEchec, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { EMPLACEMENT, ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { SaisieTraitement } from './traitement/index.ts';

const AUJOURDHUI = '2026-09-30';
const id = (n: number) => `0192f0c1-1955-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ALPHA = id(1);
const BETA = id(2);
const ephy = (amm: string, nom: string, culture: string): ProduitEphy => ({ amm, nom, autresNoms: [], substances: ['x'], bio: false, retire: false, retireLe: null, usages: [{ culture, mode: 'Trt Part.Aer.', cible: 'Thrips', dose: null, dar: 3 }] });
const PRODUITS = [ephy('2060001', 'ALPHA', 'Fraisier'), ephy('2060002', 'BETA', 'Tomate - Aubergine')];
const catalogue = (produits: readonly ProduitEphy[]): CatalogueEphy => ({ format: 1, source: 'E-Phy, Anses', licence: 'Licence Ouverte 2.0', dateBase: '2026-10-14', produits: [...produits] });

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-09-01T08:00:00.000Z';
  for (const [pid, nom, amm] of [[ALPHA, 'Alpha', '2060001'], [BETA, 'Beta', '2060002']] as const) {
    await base.execute(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'x', 3, 0, NULL, ?, ?, NULL)`,
      [pid, FERME, nom, amm, h, h],
    );
  }
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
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

const achat = (produit: string, n: number) =>
  base.execute(
    `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, numero_lot, note, cree_le) VALUES (?, ?, ?, '2026-09-01', 5, 'L', 'achat', NULL, NULL, '2026-09-01T08:00:00.000Z')`,
    [id(0x100 + n), FERME, produit],
  );

/** La tomate prend une planche de plus, dont la largeur n'est pas connue. */
async function plancheSansLargeur(): Promise<void> {
  await base.execute('UPDATE emplacement SET largeur_m = NULL WHERE id = ?', [EMPLACEMENT.t2p05]);
  await base.execute(
    `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, position_m, prevu_du, prevu_au)
     SELECT '0192f0c1-1955-7000-8000-0000000009b1', ferme_id, ?, serie_id, 12, 0, prevu_du, prevu_au FROM occupation WHERE serie_id = ? LIMIT 1`,
    [EMPLACEMENT.t2p05, SERIE.tomate],
  );
}

async function ouvrir(charger: () => Promise<CatalogueEphy> = () => Promise.resolve(catalogue(PRODUITS))): Promise<HTMLElement> {
  act(() => {
    racine.render(createElement(SaisieTraitement, { porte, fermeId: FERME, aujourdhui: AUJOURDHUI, surFermer: () => undefined, chargerCatalogue: charger }));
  });
  const carte = () => document.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await attendre(() => carte() !== null, 'carte tomate');
  await toucher(carte() ?? conteneur);
  await attendre(() => !(bouton('Enregistrer') as HTMLButtonElement).disabled, 'formulaire prêt');
  return dialogueOuEchec('Traitement');
}
async function saisir(d: HTMLElement): Promise<void> {
  await remplir(liste('Produit', d), BETA);
  await remplir(champ('Dose', d), '16');
  await remplir(champ('Unité', d), 'L/ha');
  await remplir(champ('Cible', d), 'thrips');
}
const element = (testid: string): string => texte(document.querySelector(`[data-testid="${testid}"]`));
interface Ecrit { readonly serie: string | null; readonly planches: string[]; readonly surface: number; readonly recolte: string }
const ecrits = (): Ecrit[] =>
  base.lireDirect<{ serie_id: string | null; emplacement_ids: string; detail: string }>("SELECT * FROM evenement WHERE type = 'traitement' ORDER BY id").map((l) => {
    const d = JSON.parse(l.detail) as { surfaceTraiteeM2: number; recolteAutoriseeLe: string };
    return { serie: l.serie_id, planches: (JSON.parse(l.emplacement_ids) as string[]).sort(), surface: d.surfaceTraiteeM2, recolte: d.recolteAutoriseeLe };
  });
const noter = async (d: HTMLElement, combien = 1) => {
  await toucher(bouton('Enregistrer', d));
  await attendre(() => ecrits().length === combien, `traitement écrit (vu : « ${texte(d.querySelector('[role="alert"]'))} »)`);
};

describe('T195, relecture : surface incomplète', () => {
  it('dite avant d’enregistrer, écrite « inconnue » ; planches et délai avant récolte identiques', async () => {
    await achat(BETA, 1);
    await plancheSansLargeur();
    const d = await ouvrir();
    await attendre(() => liste('Produit', d).querySelector('optgroup') !== null, 'stock lu');
    await saisir(d);
    expect(champ('Surface traitée (m²)', d).value).toBe('');
    expect(element('surface-incomplete')).toMatch(/largeur de la planche T2-P05 inconnue/);
    expect(element('surface-incomplete')).toContain('Tapez la surface traitée, sinon le registre dira « surface inconnue » et le stock ne comptera pas ce traitement.');
    expect(element('stock-apres')).toMatch(/non décompté.*surface inconnue/);
    expect(element('stock-apres')).not.toContain('Reste après traitement');
    await noter(d);
    const planches = base.lireDirect<{ emplacement_id: string }>('SELECT DISTINCT emplacement_id FROM occupation WHERE serie_id = ?', [SERIE.tomate]).map((o) => o.emplacement_id).sort();
    expect(planches).toContain(EMPLACEMENT.t2p05);
    expect(ecrits()).toEqual([{ serie: SERIE.tomate, planches, surface: 0, recolte: '2026-10-03' }]);
  });

  it('une surface tapée est prise telle quelle ; effacée, elle redevient inconnue', async () => {
    await achat(BETA, 1);
    await plancheSansLargeur();
    const d = await ouvrir();
    await saisir(d);
    await remplir(champ('Surface traitée (m²)', d), '300');
    expect(document.querySelector('[data-testid="surface-incomplete"]')).toBeNull();
    await attendre(() => element('stock-apres') === 'Reste après traitement : 4,52 L', element('stock-apres'));
    await remplir(champ('Surface traitée (m²)', d), '');
    expect(element('surface-incomplete')).not.toBe('');
    await remplir(champ('Surface traitée (m²)', d), '300');
    await noter(d);
    expect(ecrits()[0]?.surface).toBe(300);
  });

  it('planche sans largeur décochée, ou toutes connues : la surface calculée, comme avant', async () => {
    await plancheSansLargeur();
    const d = await ouvrir();
    await saisir(d);
    await toucher(champ('T2-P05', d));
    expect(Number(champ('Surface traitée (m²)', d).value.replace(',', '.'))).toBeGreaterThan(0);
    await noter(d);
    expect(ecrits()[0]?.surface).toBeGreaterThan(0);
  });

  it('plusieurs cultures : seule celle de la planche sans largeur passe en inconnue', async () => {
    await achat(BETA, 1);
    await plancheSansLargeur();
    const d = await ouvrir();
    await toucher(champ('Fraise Mara des bois', d));
    await saisir(d);
    for (const c of d.querySelectorAll<HTMLInputElement>('input')) {
      if (c.labels?.[0]?.textContent.startsWith('Délai avant récolte') === true) await remplir(c, '3');
    }
    expect(element('stock-apres')).toContain('Reste au plus');
    expect(element('stock-apres')).not.toContain('Reste après traitement');
    await noter(d, 2);
    const surfaces = new Map(ecrits().map((e) => [e.serie, e.surface]));
    expect(surfaces.get(SERIE.tomate)).toBe(0);
    expect([...surfaces].filter(([s]) => s !== SERIE.tomate).every(([, m2]) => m2 > 0)).toBe(true);
  });

  it('ferme sans stock : l’avis ne parle pas de stock', async () => {
    await plancheSansLargeur();
    const d = await ouvrir();
    await saisir(d);
    expect(element('surface-incomplete')).toContain('surface inconnue');
    expect(element('surface-incomplete')).not.toContain('stock');
  });
});

describe('T195, relecture : la liste des produits', () => {
  const ordre = (d: HTMLElement) => [...liste('Produit', d).options].map((o) => o.value).filter((v) => v !== '');

  it('ouverte pendant que l’e-phy arrive : l’ordre ne bouge pas ; il est à jour à l’ouverture suivante', async () => {
    await achat(ALPHA, 1);
    await achat(BETA, 2);
    let livrer: (c: CatalogueEphy) => void = () => undefined;
    const d = await ouvrir(() => new Promise((r) => { livrer = r; }));
    await attendre(() => liste('Produit', d).querySelector('optgroup') !== null, 'stock lu');
    expect(ordre(d)).toEqual([ALPHA, BETA]);
    const s = liste('Produit', d);
    act(() => {
      s.focus();
      s.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    await act(async () => {
      livrer(catalogue(PRODUITS));
      await Promise.resolve();
    });
    await unTour();
    expect(ordre(d)).toEqual([ALPHA, BETA]);
    expect(texte(s)).not.toContain('sans usage');
    act(() => {
      s.blur();
    });
    expect(ordre(d)).toEqual([BETA, ALPHA]);
    expect(texte(s)).toContain('sans usage trouvé pour Tomate');
  });

  it('ouverte pendant que le stock se lit : l’ordre ne bouge pas non plus', async () => {
    await achat(BETA, 1);
    let ouvrirVanne: () => void = () => undefined;
    const vanne = new Promise<void>((r) => { ouvrirVanne = r; });
    const vraie = porte;
    porte = { ...vraie, lire: async <T,>(sql: string, p?: readonly unknown[]) => { if (sql.includes('mouvement_produit_phyto')) await vanne; return vraie.lire<T>(sql, p); } };
    const d = await ouvrir();
    const s = liste('Produit', d);
    act(() => {
      s.focus();
    });
    await act(async () => {
      ouvrirVanne();
      await Promise.resolve();
    });
    for (let k = 0; k < 5; k++) await unTour();
    expect(ordre(d)).toEqual([ALPHA, BETA]);
    act(() => {
      s.blur();
    });
    expect(ordre(d)).toEqual([BETA, ALPHA]);
  });

  it('taper ne relit pas les usages de l’e-phy', async () => {
    await achat(ALPHA, 1);
    await achat(BETA, 2);
    let lectures = 0;
    const espionne = PRODUITS.map((p) => ({ ...p, get usages() { lectures++; return p.usages; } }));
    const d = await ouvrir(() => Promise.resolve(catalogue(espionne)));
    await attendre(() => texte(liste('Produit', d)).includes('sans usage'), 'groupes');
    await remplir(liste('Produit', d), BETA);
    const avant = lectures;
    expect(avant).toBeGreaterThan(0);
    await remplir(champ('Dose', d), '1');
    await remplir(champ('Cible', d), 'thrips');
    await remplir(champ('Surface traitée (m²)', d), '300');
    expect(lectures).toBe(avant);
  });
});
