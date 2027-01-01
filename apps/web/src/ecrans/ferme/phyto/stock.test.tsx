// @vitest-environment happy-dom
/**
 * Tests d'acceptation T195 — le stock dans Ferme > Produits phyto (docs/backlog/T195-stock-produits.md).
 * Vrai écran (happy-dom), porte sur la ferme du jour (aujourd'hui = 2026-09-30), sans réseau.
 * Contrat : ./test/contrat-stock.ts.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as coeur from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type BaseLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import type { ModulePhyto } from './test/contrat.ts';
import { ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from '../../aujourdhui/test/ferme-du-jour.ts';
import { aBouton, attendre, bouton, champ, dialogue, dialogueOuEchec, liste, remplir, texte, toucher } from '../../itineraires/test/outils.ts';

const CHEMIN = './index.ts';
const AUJOURDHUI = '2026-09-30';
const id = (n: number) => `0192f0c1-1952-7000-8000-${n.toString(16).padStart(12, '0')}`;
const BOUILLIE = id(0x10);
const SOUFRE = id(0x11);
const AUTRE_FERME = id(0x20);
const HORO = '2026-01-01T08:00:00.000Z';

let m: ModulePhyto;
let base: BaseMemoire;
let porte: PorteDonnees;
let transactions = 0;
let conteneur: HTMLDivElement;
let racine: Root;

beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModulePhyto;
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  for (const [pid, nom, amm] of [[BOUILLIE, 'Bouillie bordelaise', '9300417'], [SOUFRE, 'Soufre mouillable', '8800001']] as const) {
    await base.execute(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'x', 3, 1, NULL, ?, ?, NULL)`,
      [pid, FERME, nom, amm, HORO, HORO],
    );
  }
  const compteuse: BaseLocale = {
    getAll: (s, p) => base.getAll(s, p),
    execute: (s, p) => base.execute(s, p),
    writeTransaction: (fn) => {
      transactions++;
      return base.writeTransaction(fn);
    },
    onChange: (g, o) => base.onChange(g, o),
  };
  porte = creerPorte(compteuse, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  vi.stubGlobal('fetch', () => Promise.reject(new Error('hors ligne : aucun appel réseau attendu')));
  transactions = 0;
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
  vi.unstubAllGlobals();
});

interface Mouvement {
  readonly id: string;
  readonly ferme_id: string;
  readonly produit_phyto_id: string;
  readonly date: string;
  readonly quantite: number;
  readonly unite: string;
  readonly motif: string;
  readonly numero_lot: string | null;
  readonly mouvement_annule_id: string | null;
  readonly cree_le: string;
}

function exigerTable(): void {
  if (!Object.keys(TABLES_LOCALES).includes('mouvement_produit_phyto')) throw new Error('TABLES_LOCALES ne contient pas encore mouvement_produit_phyto (T195)');
}
const mouvements = (): Mouvement[] => {
  exigerTable();
  return base.lireDirect<Mouvement>('SELECT * FROM mouvement_produit_phyto ORDER BY cree_le, id');
};

let n = 0x100;
async function mouvement(quantite: number, motif = 'achat', date = '2026-09-01', fermeId = FERME, produit = BOUILLIE): Promise<string> {
  exigerTable();
  const mid = id(n++);
  await base.execute(
    `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, numero_lot, note, cree_le) VALUES (?, ?, ?, ?, ?, 'L', ?, NULL, NULL, ?)`,
    [mid, fermeId, produit, date, quantite, motif, `${date}T08:00:00.000Z`],
  );
  return mid;
}

const SQL_EVENEMENT = `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, emplacement_ids, photos, remplace_sorte, remplace_evenement_id, detail, cree_le)
  VALUES (?, ?, 'traitement', '2026-09-20', ?, ?, 'tap', ?, '[]', '[]', ?, ?, ?, ?)`;
const detail = (unite: string) => JSON.stringify({ produitPhytoId: BOUILLIE, dose: { valeur: 16, unite }, surfaceTraiteeM2: 300, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-09-23' });
const valeurs = (eid: string, unite: string, annule: string | null): unknown[] => {
  const h = annule === null ? '2026-09-20T07:00:00.000Z' : '2026-09-21T07:00:00.000Z';
  return [eid, FERME, h, UTILISATEUR, SERIE.tomate, annule === null ? null : 'annulation', annule, detail(unite), h];
};
async function traitement(unite = 'L/ha'): Promise<string> {
  const eid = id(n++);
  await base.execute(SQL_EVENEMENT, valeurs(eid, unite, null));
  return eid;
}

async function ouvrir(): Promise<void> {
  await act(async () => {
    racine.render(createElement(m.EcranProduitsPhyto, { porte, fermeId: FERME, aujourdhui: () => AUJOURDHUI, maintenant: () => new Date('2026-09-30T08:00:00.000Z'), surFermer: () => undefined }));
    await Promise.resolve();
  });
  await attendre(() => document.querySelectorAll('[data-testid="produit-phyto"]').length === 2, 'produits affichés');
}

const stockDe = (produit = BOUILLIE): string => texte(document.querySelector(`[data-testid="stock-produit"][data-produit="${produit}"]`));
const voitReste = async (attendu: string, produit = BOUILLIE): Promise<void> => {
  await attendre(() => stockDe(produit).includes(`Reste ${attendu}`), `« Reste ${attendu} » (vu : « ${stockDe(produit)} »)`);
};
const lignesHistorique = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid="mouvement-produit"]')];

function valide(l: Mouvement | undefined): void {
  const v = (coeur as unknown as Record<string, unknown>).validerMouvementProduitPhyto as ((x: unknown) => { ok: boolean }) | undefined;
  if (v === undefined) throw new Error('@planif/core n’exporte pas encore validerMouvementProduitPhyto (T195)');
  expect(l).toBeDefined();
  expect(v({ ...l }).ok).toBe(true);
}

describe('T195 : stock de produits dans la ferme', () => {
  it('ferme qui ne tient pas de stock : seul « Suivre mon stock » s’ajoute ; il ouvre les gestes sans rien écrire', async () => {
    await ouvrir();
    await attendre(() => aBouton('Suivre mon stock'), 'bouton « Suivre mon stock »');
    expect(document.querySelectorAll('[data-testid="stock-produit"]')).toHaveLength(0);
    expect(aBouton(/^(Acheter|Compter|Historique) /)).toBe(false);
    await toucher(bouton('Suivre mon stock'));
    await attendre(() => aBouton('Acheter Bouillie bordelaise') && aBouton('Compter Bouillie bordelaise'), 'gestes de stock');
    expect(transactions).toBe(0);
  });

  it('acheter : une transaction, ligne acceptée par le serveur, « Reste 5 L »', async () => {
    await ouvrir();
    await toucher(bouton('Suivre mon stock'));
    await toucher(bouton('Acheter Bouillie bordelaise'));
    const d = dialogueOuEchec('Acheter Bouillie bordelaise');
    expect(champ('Date', d).value).toBe(AUJOURDHUI);
    await remplir(champ('Quantité', d), '5');
    await remplir(liste('Unité', d), 'L');
    await remplir(champ('N° de lot', d), 'A12');
    transactions = 0;
    await toucher(bouton('Enregistrer', d));
    await voitReste('5 L');
    expect(transactions).toBe(1);
    const [l] = mouvements();
    valide(l);
    expect(l).toMatchObject({ ferme_id: FERME, produit_phyto_id: BOUILLIE, date: AUJOURDHUI, quantite: 5, unite: 'L', motif: 'achat', numero_lot: 'A12' });
    expect(mouvements()).toHaveLength(1);
    expect(aBouton('Suivre mon stock')).toBe(false);
    expect(stockDe(SOUFRE)).toBe('');
    expect(aBouton('Acheter Soufre mouillable')).toBe(true);
  });

  it.each(['', '0', '-2', 'cinq'])('acheter « %s » : refusé, rien d’écrit', async (saisie) => {
    await ouvrir();
    await toucher(bouton('Suivre mon stock'));
    await toucher(bouton('Acheter Bouillie bordelaise'));
    const d = dialogueOuEchec('Acheter Bouillie bordelaise');
    await remplir(champ('Quantité', d), saisie);
    await remplir(liste('Unité', d), 'L');
    transactions = 0;
    await toucher(bouton('Enregistrer', d));
    await attendre(() => d.querySelector('[role="alert"]') !== null, 'message');
    expect(transactions).toBe(0);
    expect(mouvements()).toHaveLength(0);
  });

  it('reste = achat − traitement (4,52 L) ; le traitement annulé ailleurs, le stock remonte', async () => {
    await mouvement(5);
    const t = await traitement();
    await ouvrir();
    await voitReste('4,52 L');
    await act(async () => {
      base.recevoir(SQL_EVENEMENT, valeurs(id(0x900), 'L/ha', t));
      await Promise.resolve();
    });
    await voitReste('5 L');
  });

  it('compter : garde la quantité comptée, le reste repart d’elle', async () => {
    await mouvement(5);
    await traitement();
    await ouvrir();
    await voitReste('4,52 L');
    await toucher(bouton('Compter Bouillie bordelaise'));
    const d = dialogueOuEchec('Compter Bouillie bordelaise');
    await remplir(champ('Quantité comptée', d), '4');
    transactions = 0;
    await toucher(bouton('Enregistrer', d));
    await voitReste('4 L');
    expect(transactions).toBe(1);
    expect(mouvements()).toHaveLength(2);
    const ecrit = mouvements().find((x) => x.motif === 'inventaire');
    valide(ecrit);
    expect(ecrit).toMatchObject({ quantite: 4, unite: 'L', date: AUJOURDHUI, cree_le: '2026-09-30T08:00:00.000Z', mouvement_annule_id: null });
  });

  it('compter zéro : permis, « Reste 0 L »', async () => {
    await mouvement(5);
    await ouvrir();
    await voitReste('5 L');
    await toucher(bouton('Compter Bouillie bordelaise'));
    const d = dialogueOuEchec('Compter Bouillie bordelaise');
    await remplir(champ('Quantité comptée', d), '0');
    await toucher(bouton('Enregistrer', d));
    await voitReste('0 L');
    valide(mouvements().find((x) => x.motif === 'inventaire'));
  });

  it('historique et annulation : un tap écrit une annulation désignée, les deux restent, pas d’annulation d’annulation', async () => {
    const achat = await mouvement(5);
    await mouvement(2, 'achat', '2026-09-10');
    await ouvrir();
    await voitReste('7 L');
    await toucher(bouton('Historique Bouillie bordelaise'));
    await attendre(() => lignesHistorique().length === 2, 'deux mouvements');
    const ligne = lignesHistorique().find((l) => l.dataset.mouvement === achat);
    expect(texte(ligne)).toContain('01/09');
    expect(texte(ligne)).toContain('5 L');
    if (ligne === undefined) throw new Error('ligne absente');
    transactions = 0;
    await toucher(bouton(/^Annuler/, ligne));
    await attendre(() => lignesHistorique().length === 3, 'les trois mouvements');
    expect(transactions).toBe(1);
    const ecrite = mouvements().find((x) => x.motif === 'annulation');
    valide(ecrite);
    expect(ecrite).toMatchObject({ produit_phyto_id: BOUILLIE, unite: 'L', quantite: 0, mouvement_annule_id: achat });
    expect(mouvements()).toHaveLength(3);
    await voitReste('2 L');
    for (const l of lignesHistorique().filter((x) => x.dataset.mouvement === achat || x.dataset.mouvement === ecrite?.id)) {
      expect(aBouton(/^Annuler/, l), texte(l)).toBe(false);
    }
    expect(base.ecritures.filter((s) => /^\s*(UPDATE|DELETE|REPLACE)\b/i.test(s) && s.includes('mouvement_produit_phyto'))).toEqual([]);
  });

  it('unité fixée par le premier mouvement : l’autre n’est pas écrite à la saisie', async () => {
    await mouvement(5);
    await ouvrir();
    await voitReste('5 L');
    await toucher(bouton('Acheter Bouillie bordelaise'));
    const d = dialogueOuEchec('Acheter Bouillie bordelaise');
    await remplir(champ('Quantité', d), '2');
    const unite = d.querySelector('select');
    const kilos = unite !== null && !unite.disabled && [...unite.options].some((o) => o.value === 'kg' && !o.disabled);
    if (kilos) await remplir(unite, 'kg');
    await toucher(bouton('Enregistrer', d));
    if (kilos) await attendre(() => d.querySelector('[role="alert"]') !== null, 'refus de l’autre unité');
    else await voitReste('7 L');
    expect(mouvements().map((x) => x.unite)).not.toContain('kg');
  });

  it('reste négatif dit tel quel ; traitements non calculables comptés à part', async () => {
    await mouvement(0.2);
    await traitement();
    await traitement('L/hL');
    await traitement('kg/ha');
    await ouvrir();
    await attendre(() => /Reste [-−]0,28 L/.test(stockDe()), `reste négatif (vu : « ${stockDe()} »)`);
    await attendre(() => texte(document.querySelector(`[data-testid="stock-non-comptes"][data-produit="${BOUILLIE}"]`)).includes('2 traitements non comptés'), 'non comptés');
  });

  it('les mouvements d’une autre ferme du téléphone ne se voient pas', async () => {
    await mouvement(50, 'achat', '2026-09-01', AUTRE_FERME);
    await ouvrir();
    await attendre(() => aBouton('Suivre mon stock'), 'la ferme ouverte ne tient pas de stock');
    expect(document.querySelectorAll('[data-testid="stock-produit"]')).toHaveLength(0);
    expect(dialogue('Produits phyto')).toBeDefined();
    expect(texte(dialogue('Produits phyto'))).not.toContain('50 L');
  });
});
