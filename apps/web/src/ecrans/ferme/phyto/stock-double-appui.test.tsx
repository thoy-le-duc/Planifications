// @vitest-environment happy-dom
/**
 * T195, contre-relecture — le double appui (gants) : l'historique ouvert ne bouge pas, et un appui au même endroit
 * juste après un geste est ignoré (700 ms, comme T148) ; ailleurs, il compte. Un comptage reçu pendant la saisie.
 * Un vrai appui se distingue ici d'un `click()` de test par `detail` et sa position. Aujourd'hui = 2026-09-30.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import { ecrireFermeDuJour, FERME, UTILISATEUR } from '../../aujourdhui/test/ferme-du-jour.ts';
import { aBouton, attendre, bouton, champ, dialogue, dialogueOuEchec, liste, remplir, texte, toucher, unTour } from '../../itineraires/test/outils.ts';
import { EcranProduitsPhyto } from './index.ts';

const AUJOURDHUI = '2026-09-30';
const id = (n: number) => `0192f0c1-1956-7000-8000-${n.toString(16).padStart(12, '0')}`;
const SOUFRE = id(0x10);
const CUIVRE = id(0x11);
const NOM = 'Soufre mouillable';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;
let horloge = '2026-09-30T08:00:00.000Z';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  horloge = '2026-09-30T08:00:00.000Z';
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-01-01T08:00:00.000Z';
  for (const [pid, nom] of [[SOUFRE, NOM], [CUIVRE, 'Cuivre']] as const) {
    await base.execute(
      `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, '8800001', 'x', 3, 1, NULL, ?, ?, NULL)`,
      [pid, FERME, nom, h, h],
    );
  }
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(async () => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
  // L'appui gardé d'un test ne doit pas gêner le suivant.
  await pause(750);
});

const pause = (ms: number) => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

const SQL = `INSERT INTO mouvement_produit_phyto (id, ferme_id, produit_phyto_id, date, quantite, unite, motif, mouvement_annule_id, numero_lot, note, cree_le) VALUES (?, ?, ?, ?, ?, 'L', ?, ?, NULL, NULL, ?)`;
let n = 0x100;
const ligne = (quantite: number, motif: string, creeLe: string, annule: string | null = null) => {
  const mid = id(n++);
  return { mid, valeurs: [mid, FERME, SOUFRE, creeLe.slice(0, 10), quantite, motif, annule, creeLe] };
};
async function mouvement(quantite: number, motif = 'achat', creeLe = '2026-09-01T08:00:00.000Z'): Promise<string> {
  const l = ligne(quantite, motif, creeLe);
  await base.execute(SQL, l.valeurs);
  return l.mid;
}
/** Par la synchro, pendant que l'écran est ouvert. */
async function recu(quantite: number, motif: string, creeLe: string, annule: string | null = null): Promise<void> {
  await act(async () => {
    base.recevoir(SQL, ligne(quantite, motif, creeLe, annule).valeurs);
    await Promise.resolve();
  });
  for (let k = 0; k < 5; k++) await unTour();
}
/** Quatre achats, du plus récent au plus ancien dans l'historique : 5, 2, 3, 1 L. */
async function quatreAchats(): Promise<string[]> {
  const ids: string[] = [];
  for (const [k, q] of [1, 3, 2, 5].entries()) ids.unshift(await mouvement(q, 'achat', `2026-09-0${String(k + 1)}T08:00:00.000Z`));
  return ids;
}

const mouvements = () => base.lireDirect<{ motif: string; mouvement_annule_id: string | null }>('SELECT * FROM mouvement_produit_phyto ORDER BY cree_le, id');
const annules = () => mouvements().flatMap((m) => m.mouvement_annule_id ?? []);
const reste = (): string => texte(document.querySelector('[data-testid="stock-produit"]'));

async function ouvrir(): Promise<void> {
  await act(async () => {
    racine.render(createElement(EcranProduitsPhyto, { porte, fermeId: FERME, aujourdhui: () => AUJOURDHUI, maintenant: () => new Date(horloge), surFermer: () => undefined }));
    await Promise.resolve();
  });
  await attendre(() => aBouton(/^Modifier /) || aBouton(/^Rétablir /), 'produits affichés');
}
/** Un appui du doigt, à cet endroit de l'écran. */
async function appuyer(b: HTMLElement, x: number, y: number): Promise<void> {
  await act(async () => {
    b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
    await Promise.resolve();
  });
  await unTour();
}
async function historique(): Promise<HTMLElement> {
  await toucher(bouton(`Historique ${NOM}`));
  return dialogueOuEchec(`Historique ${NOM}`);
}
/** Les lignes de la liste, dans l'ordre : leur mouvement. */
const lignes = (d: HTMLElement) => [...d.querySelectorAll<HTMLElement>('li[data-testid="mouvement-produit"]')].map((l) => l.dataset.mouvement);

describe('T195 : l’historique ouvert ne bouge pas', () => {
  it('annuler deux mouvements : les lignes gardent leur place, barrées ; « Annulation » n’a sa ligne qu’à la réouverture', async () => {
    const ids = await quatreAchats();
    await ouvrir();
    const d = await historique();
    expect(lignes(d)).toEqual(ids);
    for (const i of [0, 1]) {
      await toucher(bouton(/^Annuler/, d.querySelector(`[data-mouvement="${ids[i] ?? ''}"]`) ?? d));
      await attendre(() => annules().length === i + 1, 'annulé');
      await attendre(() => d.querySelectorAll('li[data-annule="oui"]').length === i + 1, 'barré');
      expect(lignes(d)).toEqual(ids);
    }
    // Même horloge pour les deux : leur ordre en base ne dit rien.
    expect(annules().sort()).toEqual([ids[0], ids[1]].sort());
    await attendre(() => reste().includes('Reste 4 L'), reste());
    await toucher(bouton('Fermer', d));
    const rouvert = await historique();
    expect(lignes(rouvert)).toHaveLength(6);
    expect(texte(rouvert.querySelector('li'))).toContain('Annulation');
  });

  it('une saisie reçue pendant ce temps ne décale rien : elle est dite, et visible à la réouverture ; annulée ailleurs, la ligne se barre sur place', async () => {
    const ids = await quatreAchats();
    await ouvrir();
    const d = await historique();
    await recu(7, 'achat', '2026-09-20T08:00:00.000Z');
    expect(lignes(d)).toEqual(ids);
    expect(texte(d)).toContain('1 saisie reçue depuis : rouvrez l’historique pour la voir.');
    await recu(0, 'annulation', '2026-09-20T09:00:00.000Z', ids[2] ?? '');
    expect(lignes(d)).toEqual(ids);
    expect(d.querySelector(`li[data-mouvement="${ids[2] ?? ''}"]`)?.getAttribute('data-annule')).toBe('oui');
    await toucher(bouton('Fermer', d));
    expect(lignes(await historique())).toHaveLength(6);
  });

  it('deux mouvements annulés coup sur coup, sans attendre : les deux le sont', async () => {
    const ids = await quatreAchats();
    await ouvrir();
    const d = await historique();
    const [a, b] = [0, 1].map((i) => bouton(/^Annuler/, d.querySelector(`[data-mouvement="${ids[i] ?? ''}"]`) ?? d));
    await act(async () => {
      a?.click();
      await Promise.resolve();
      b?.click();
      await Promise.resolve();
    });
    await attendre(() => annules().length === 2, 'les deux annulés');
    expect([...annules()].sort()).toEqual([ids[0], ids[1]].sort());
  });
});

describe('T195 : un double appui ne touche pas ce qui a pris la place', () => {
  it('« Enregistrer » un achat : le second appui n’ouvre pas « Modifier » ; ailleurs, ou plus tard, il compte', async () => {
    await mouvement(1);
    await ouvrir();
    const acheter = async () => {
      await toucher(bouton(`Acheter ${NOM}`));
      const d = dialogueOuEchec(`Acheter ${NOM}`);
      await remplir(champ('Quantité', d), '5');
      await remplir(liste('Unité', d), 'L');
      const avant = mouvements().length;
      await appuyer(bouton('Enregistrer', d), 200, 600);
      await attendre(() => mouvements().length === avant + 1 && dialogue(`Acheter ${NOM}`) === undefined, 'enregistré');
    };
    await acheter();
    await appuyer(bouton(`Modifier ${NOM}`), 212, 618);
    expect(dialogue('Modifier le produit')).toBeUndefined();
    await pause(750);
    await appuyer(bouton(`Modifier ${NOM}`), 212, 618);
    await toucher(bouton('Fermer', dialogueOuEchec('Modifier le produit')));
    // « Enregistrer » est au même endroit que l'appui d'avant.
    await pause(750);
    await acheter();
    await appuyer(bouton(`Modifier ${NOM}`), 200, 300);
    expect(dialogue('Modifier le produit')).toBeDefined();
  });

  it('« Historique » : le second appui n’annule pas le mouvement venu sous le doigt', async () => {
    await quatreAchats();
    await ouvrir();
    await appuyer(bouton(`Historique ${NOM}`), 300, 500);
    const d = dialogueOuEchec(`Historique ${NOM}`);
    await appuyer(bouton(/^Annuler/, d), 305, 490);
    await unTour();
    expect(annules()).toEqual([]);
  });

  it('« Archiver le produit » : le second appui ne confirme pas ; après l’avoir lu, oui', async () => {
    await mouvement(5);
    await ouvrir();
    const archive = () => base.lireDirect('SELECT id FROM produit_phyto WHERE id = ? AND supprime_le IS NOT NULL', [SOUFRE]).length === 1;
    await toucher(bouton(`Modifier ${NOM}`));
    const d = dialogueOuEchec('Modifier le produit');
    await appuyer(bouton('Archiver le produit', d), 180, 700);
    expect(texte(d.querySelector('[role="alert"]'))).toContain('Encore en stock : 5 L');
    await appuyer(bouton('Archiver quand même', d), 184, 706);
    for (let k = 0; k < 5; k++) await unTour();
    expect(archive()).toBe(false);
    await pause(750);
    await appuyer(bouton('Archiver quand même', d), 184, 706);
    await attendre(archive, 'archivé');
  });

  it('« Modifier » : le second appui n’archive pas un produit sans stock', async () => {
    await ouvrir();
    await appuyer(bouton(`Modifier ${NOM}`), 180, 700);
    await appuyer(bouton('Archiver le produit', dialogueOuEchec('Modifier le produit')), 180, 700);
    for (let k = 0; k < 5; k++) await unTour();
    expect(aBouton(`Rétablir ${NOM}`)).toBe(false);
  });

  it('« Rétablir » : le second appui ne rétablit pas le produit archivé suivant', async () => {
    await base.execute("UPDATE produit_phyto SET supprime_le = '2026-09-01T08:00:00.000Z' WHERE ferme_id = ?", [FERME]);
    await ouvrir();
    await appuyer(bouton('Rétablir Cuivre'), 300, 400);
    await attendre(() => aBouton('Modifier Cuivre'), 'rétabli');
    await appuyer(bouton(`Rétablir ${NOM}`), 300, 400);
    for (let k = 0; k < 5; k++) await unTour();
    expect(aBouton(`Rétablir ${NOM}`)).toBe(true);
  });
});

describe('T195 : un comptage reçu pendant la saisie', () => {
  it('fait après l’ouverture et déjà reçu : l’achat vient après, pas « déjà compris »', async () => {
    await mouvement(4, 'achat');
    await ouvrir();
    await toucher(bouton(`Acheter ${NOM}`));
    const d = dialogueOuEchec(`Acheter ${NOM}`);
    await remplir(champ('Quantité', d), '5');
    horloge = '2026-09-30T08:10:00.000Z';
    await recu(3, 'inventaire', '2026-09-30T08:05:00.000Z');
    await attendre(() => reste().includes('Reste 3 L'), reste());
    await unTour();
    expect(texte(d)).not.toContain('déjà compris');
    await toucher(bouton('Enregistrer', d));
    await attendre(() => reste().includes('Reste 8 L'), reste());
  });
});
