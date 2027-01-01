// @vitest-environment happy-dom
/**
 * T195, relecture — ce que l'écran dit du stock : un mouvement d'avant le comptage, la quantité lue, la date du
 * comptage, la perte, l'annulation, un produit archivé qui a encore du stock. Aujourd'hui = 2026-09-30, sans réseau.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import { ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from '../../aujourdhui/test/ferme-du-jour.ts';
import { aBouton, attendre, bouton, champ, dialogueOuEchec, liste, remplir, texte, toucher, unTour } from '../../itineraires/test/outils.ts';
import { EcranProduitsPhyto } from './index.ts';
import { dateCourte } from './retrait.ts';

const AUJOURDHUI = '2026-09-30';
const id = (n: number) => `0192f0c1-1954-7000-8000-${n.toString(16).padStart(12, '0')}`;
const SOUFRE = id(0x10);
const NOM = 'Soufre mouillable';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-01-01T08:00:00.000Z';
  await base.execute(
    `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, '8800001', 'x', 3, 1, NULL, ?, ?, NULL)`,
    [SOUFRE, FERME, NOM, h, h],
  );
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

let n = 0x100;
async function mouvement(quantite: number, motif: string, date: string, heure = '08:00', unite = 'L'): Promise<string> {
  const mid = id(n++);
  await base.execute(
    `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, mouvement_annule_id, numero_lot, note, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
    [mid, FERME, SOUFRE, date, quantite, unite, motif, `${date}T${heure}:00.000Z`],
  );
  return mid;
}
/** 16 L/ha sur 300 m² : 0,48 L. */
async function traitement(date: string): Promise<void> {
  await base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, emplacement_ids, photos, remplace_sorte, remplace_evenement_id, detail, cree_le) VALUES (?, ?, 'traitement', ?, ?, ?, 'tap', ?, '[]', '[]', NULL, NULL, ?, ?)`,
    [id(n++), FERME, date, `${date}T07:00:00.000Z`, UTILISATEUR, SERIE.tomate, JSON.stringify({ produitPhytoId: SOUFRE, dose: { valeur: 16, unite: 'L/ha' }, surfaceTraiteeM2: 300, cible: 'x', operateur: '', recolteAutoriseeLe: date }), `${date}T07:00:00.000Z`],
  );
}

const mouvements = () => base.lireDirect<{ id: string; motif: string; quantite: number; unite: string; date: string }>('SELECT * FROM mouvement_produit_phyto ORDER BY cree_le, id');
const reste = (): string => texte(document.querySelector('[data-testid="stock-produit"]'));
const voitReste = (attendu: string) => attendre(() => reste().includes(`Reste ${attendu}`), `« Reste ${attendu} » (vu : « ${reste()} »)`);

async function ouvrir(): Promise<void> {
  await act(async () => {
    racine.render(createElement(EcranProduitsPhyto, { porte, fermeId: FERME, aujourdhui: () => AUJOURDHUI, maintenant: () => new Date('2026-09-30T08:00:00.000Z'), surFermer: () => undefined }));
    await Promise.resolve();
  });
  await attendre(() => aBouton(/^Modifier /) || aBouton(/^Rétablir /), 'produits affichés');
}
async function dialogueDe(geste: string): Promise<HTMLElement> {
  if (aBouton('Suivre mon stock')) await toucher(bouton('Suivre mon stock'));
  await attendre(() => aBouton(`${geste} ${NOM}`), geste);
  await toucher(bouton(`${geste} ${NOM}`));
  return dialogueOuEchec(`${geste} ${NOM}`);
}
const enregistrer = (d: HTMLElement) => toucher(bouton('Enregistrer', d));
const AVIS = 'Avant le comptage du 20/09 : déjà compris, le reste ne changera pas.';

describe('T195, relecture : avant le dernier comptage', () => {
  it('un achat daté d’avant : dit avant d’enregistrer, le reste ne change pas, l’historique le garde « avant le comptage »', async () => {
    await mouvement(4, 'inventaire', '2026-09-20');
    await ouvrir();
    await voitReste('4 L');
    const d = await dialogueDe('Acheter');
    await remplir(champ('Quantité', d), '5');
    expect(texte(d)).not.toContain('Avant le comptage');
    await remplir(champ('Date', d), '2026-09-10');
    expect(texte(d)).toContain(AVIS);
    await remplir(champ('Date', d), '2026-09-21');
    expect(texte(d)).not.toContain('Avant le comptage');
    await remplir(champ('Date', d), '2026-09-10');
    await enregistrer(d);
    await attendre(() => mouvements().length === 2, 'achat écrit');
    await voitReste('4 L');
    await toucher(bouton(`Historique ${NOM}`));
    const lignes = [...document.querySelectorAll('[data-testid="mouvement-produit"]')].map(texte);
    expect(lignes.find((l) => l.startsWith('Achat'))).toContain('avant le comptage');
    expect(lignes.find((l) => l.startsWith('Compté'))).not.toContain('avant le comptage');
  });

  it('achat du même jour saisi avant le comptage : « avant le comptage » ; saisi après : compté', async () => {
    const avant = await mouvement(5, 'achat', '2026-09-20', '07:00');
    await mouvement(4, 'inventaire', '2026-09-20', '08:00');
    const apres = await mouvement(1, 'achat', '2026-09-20', '09:00');
    await ouvrir();
    await voitReste('5 L');
    await toucher(bouton(`Historique ${NOM}`));
    const ligne = (i: string) => texte(document.querySelector(`[data-mouvement="${i}"]`));
    expect(ligne(avant)).toContain('avant le comptage');
    expect(ligne(apres)).not.toContain('avant le comptage');
  });

  it('même jour qu’un comptage noté plus tard par un autre téléphone : dit aussi', async () => {
    await mouvement(4, 'inventaire', AUJOURDHUI, '23:00');
    await ouvrir();
    const d = await dialogueDe('Acheter');
    expect(texte(d)).toContain('Avant le comptage du 30/09');
  });

  it('sans comptage, un achat daté d’avant le premier s’ajoute : rien à dire', async () => {
    await mouvement(4, 'achat', '2026-09-20');
    await ouvrir();
    const d = await dialogueDe('Acheter');
    await remplir(champ('Quantité', d), '5');
    await remplir(champ('Date', d), '2026-09-10');
    expect(texte(d)).not.toContain('Avant le');
    await enregistrer(d);
    await voitReste('9 L');
    await toucher(bouton(`Historique ${NOM}`));
    expect(texte(dialogueOuEchec(`Historique ${NOM}`))).not.toContain('avant le comptage');
  });
});

describe('T195, relecture : la quantité lue', () => {
  it('« 1.000 » : refusé, avec les deux écritures possibles, rien d’écrit', async () => {
    await ouvrir();
    const d = await dialogueDe('Acheter');
    await remplir(liste('Unité', d), 'L');
    await remplir(champ('Quantité', d), '1.000');
    expect(texte(d)).toContain('Écrivez 1000 ou 1');
    await enregistrer(d);
    await attendre(() => d.querySelector('[role="alert"]') !== null, 'refus');
    expect(mouvements()).toHaveLength(0);
  });

  it.each(['1 000', '1\u00a0000', '1\u202f000', '1000'])('« %s » : mille, redit avant d’enregistrer', async (saisie) => {
    await ouvrir();
    const d = await dialogueDe('Acheter');
    await remplir(liste('Unité', d), 'L');
    await remplir(champ('Quantité', d), saisie);
    expect(texte(d.querySelector('[data-testid="quantite-lue"]'))).toContain('1 000 L');
    await enregistrer(d);
    await attendre(() => mouvements().length === 1, 'écrit');
    expect(mouvements()[0]).toMatchObject({ quantite: 1000, unite: 'L' });
  });

  it.each([
    ['500', 'mL', 0.5, 'L', '500 mL, soit 0,5 L'],
    ['2,3', 'mL', 0.0023, 'L', '2,3 mL, soit 0,0023 L'],
    ['250', 'g', 0.25, 'kg', '250 g, soit 0,25 kg'],
  ])('« %s %s » : écrit dans l’unité du stock', async (saisie, unite, quantite, uniteEcrite, dit) => {
    await ouvrir();
    const d = await dialogueDe('Acheter');
    await remplir(champ('Quantité', d), saisie);
    await remplir(liste('Unité', d), unite);
    expect(texte(d.querySelector('[data-testid="quantite-lue"]'))).toContain(dit);
    await enregistrer(d);
    await attendre(() => mouvements().length === 1, 'écrit');
    expect(mouvements()[0]).toMatchObject({ quantite, unite: uniteEcrite });
  });

  it('un stock en litres se note en L ou en mL, jamais en kilos', async () => {
    await mouvement(4, 'achat', '2026-09-20');
    await ouvrir();
    const d = await dialogueDe('Compter');
    expect([...liste('Unité', d).options].map((o) => o.value)).toEqual(['L', 'mL']);
    expect(liste('Unité', d).value).toBe('L');
  });
});

describe('T195, relecture : compter, perdre, annuler', () => {
  it('compter : date du jour par défaut, passé permis, futur refusé ; « compté le JJ/MM » à côté du reste', async () => {
    await mouvement(5, 'achat', '2026-09-01');
    await traitement('2026-09-28');
    await ouvrir();
    await voitReste('4,52 L');
    expect(reste()).not.toContain('compté');
    const d = await dialogueDe('Compter');
    expect(champ('Date', d).value).toBe(AUJOURDHUI);
    expect(champ('Date', d).max).toBe(AUJOURDHUI);
    await remplir(champ('Quantité comptée', d), '4');
    await remplir(champ('Date', d), '2026-10-01');
    await enregistrer(d);
    await attendre(() => d.querySelector('[role="alert"]') !== null, 'futur refusé');
    expect(mouvements()).toHaveLength(1);
    await remplir(champ('Date', d), '2026-09-25');
    await enregistrer(d);
    await voitReste('3,52 L');
    expect(reste()).toContain('compté le 25/09');
    expect(mouvements().find((m) => m.motif === 'inventaire')).toMatchObject({ date: '2026-09-25', quantite: 4 });
  });

  it('perdu, périmé : depuis l’historique, une perte négative', async () => {
    await mouvement(5, 'achat', '2026-09-01');
    await ouvrir();
    await voitReste('5 L');
    await toucher(bouton(`Historique ${NOM}`));
    await toucher(bouton(/^Perdu, périmé/));
    const d = dialogueOuEchec(`Perdu, périmé : ${NOM}`);
    await remplir(champ('Quantité', d), '0');
    await enregistrer(d);
    await attendre(() => d.querySelector('[role="alert"]') !== null, 'zéro refusé');
    await remplir(champ('Quantité', d), '500');
    await remplir(liste('Unité', d), 'mL');
    await enregistrer(d);
    await voitReste('4,5 L');
    expect(mouvements().find((m) => m.motif === 'perte')).toMatchObject({ quantite: -0.5, unite: 'L', date: AUJOURDHUI });
  });

  it('après « Annuler » : le focus reste sur la ligne, le nouveau reste est annoncé, jamais un chiffre provisoire', async () => {
    await mouvement(5, 'achat', '2026-09-01');
    await traitement('2026-09-10');
    const compte = await mouvement(4, 'inventaire', '2026-09-20');
    await ouvrir();
    await voitReste('4 L');
    await toucher(bouton(`Historique ${NOM}`));
    const d = dialogueOuEchec(`Historique ${NOM}`);
    const vus = new Set<string>();
    const releve = new MutationObserver(() => vus.add(reste()));
    releve.observe(document.body, { subtree: true, childList: true, characterData: true });
    const annuler = bouton(/^Annuler compté/, d);
    annuler.focus();
    await toucher(annuler);
    const annonce = () => texte(d.querySelector('[data-testid="annonce-annulation"]'));
    await attendre(() => annonce().includes('Reste 4,52 L'), `annonce (vu : « ${annonce()} »)`);
    await unTour();
    releve.disconnect();
    expect(d.querySelector('[data-testid="annonce-annulation"]')?.getAttribute('role')).toBe('status');
    expect(document.activeElement?.getAttribute('data-mouvement')).toBe(compte);
    expect([...vus].filter((r) => r.includes('5 L'))).toEqual([]);
  });
});

it('« JJ/MM », avec l’année à partir d’un an', () => {
  expect(['2026-12-29', '2026-01-02', '2026-01-01'].map((d) => dateCourte(d, '2027-01-01'))).toEqual(['29/12', '02/01', '01/01/2026']);
});

describe('T195, relecture : produit archivé avec du stock', () => {
  it('dit avant d’archiver ; ensuite visible « archivés, encore en stock »', async () => {
    await mouvement(5, 'achat', '2026-09-01');
    await ouvrir();
    await voitReste('5 L');
    await toucher(bouton(`Modifier ${NOM}`));
    const d = dialogueOuEchec('Modifier le produit');
    await toucher(bouton('Archiver le produit', d));
    await attendre(() => texte(d.querySelector('[role="alert"]')).includes('5 L'), 'reste dit');
    expect(base.lireDirect('SELECT id FROM produit_phyto WHERE id = ? AND supprime_le IS NOT NULL', [SOUFRE])).toHaveLength(0);
    await toucher(bouton('Archiver quand même', d));
    const ligne = () => texte(document.querySelector('[data-testid="archives-en-stock"]'));
    await attendre(() => ligne() !== '', 'ligne des archivés');
    expect(ligne()).toMatch(/archivés, encore en stock/i);
    expect(ligne()).toContain(`${NOM} : 5 L`);
  });

  it('sans stock, ou vide : un seul tap, aucune ligne', async () => {
    await mouvement(0, 'inventaire', '2026-09-01');
    await ouvrir();
    await voitReste('0 L');
    await toucher(bouton(`Modifier ${NOM}`));
    await toucher(bouton('Archiver le produit'));
    await attendre(() => aBouton(`Rétablir ${NOM}`), 'archivé');
    expect(document.querySelector('[data-testid="archives-en-stock"]')).toBeNull();
  });
});
