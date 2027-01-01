// @vitest-environment happy-dom
/**
 * Tests d'acceptation T196 — l'encart « À verser » de la saisie d'un traitement. Vrai écran, ferme du
 * jour, base mémoire, sans réseau. Le volume de bouillie et la cuve se retiennent sur le téléphone,
 * par ferme ; ils ne sont pas écrits au registre.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { cleBouillie } from '../../donnees/cles-par-ferme.ts';
import { effacerFerme } from '../../donnees/fermes-quittees.ts';
import { attendre, bouton, champ, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { SaisieTraitement } from './traitement/index.ts';

const AUJOURDHUI = '2026-09-30';
const PRODUIT = '0192f0c1-5252-7000-8000-000000007961';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-01-01T08:00:00.000Z';
  await base.execute(
    `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le)
     VALUES (?, ?, 'Soufre test', '', 'soufre', 5, 1, ?, ?, ?, NULL)`,
    [PRODUIT, FERME, JSON.stringify({ valeur: 20, unite: 'L/ha' }), h, h],
  );
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
});

const demonter = () => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
};
afterEach(() => {
  demonter();
  base.fermer();
});

const encart = (): HTMLElement | null => document.querySelector<HTMLElement>('section[aria-label="À verser"]');
const lu = (): string => texte(encart());

async function ouvrir(): Promise<void> {
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  act(() => {
    racine.render(createElement(SaisieTraitement, { porte, fermeId: FERME, aujourdhui: AUJOURDHUI, surFermer: () => undefined }));
  });
  const carte = () => document.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await attendre(() => carte() !== null, 'carte tomate');
  const trouvee = carte();
  if (trouvee === null) throw new Error('carte tomate absente');
  await toucher(trouvee);
  await attendre(() => !(bouton('Enregistrer') as HTMLButtonElement).disabled, 'formulaire prêt');
  await remplir(liste('Produit'), PRODUIT);
}

async function saisir(dose: string, surface: string): Promise<void> {
  await remplir(champ('Dose'), dose);
  await remplir(champ('Surface traitée (m²)'), surface);
}

describe('T196 écran : « À verser »', () => {
  it('sans volume ni cuve : la quantité de produit, une invitation à les saisir, aucun chiffre inventé', async () => {
    await ouvrir();
    await saisir('16', '300');
    expect(lu()).toContain('480 mL');
    expect(lu()).toContain('Saisissez votre volume de bouillie');
    expect(lu()).toContain('L’étiquette fait foi.');
    expect(lu()).toContain('Récolte permise à partir du 05/10');
    expect(champ('Volume de bouillie (L/ha)').value).toBe('');
    expect(champ('Cuve (L)').value).toBe('');
  });

  it('500 L/ha, cuve de 10 L : 15 L, 320 mL pour 10 L puis 160 mL pour 5 L', async () => {
    await ouvrir();
    await saisir('16', '300');
    await remplir(champ('Volume de bouillie (L/ha)'), '500');
    await remplir(champ('Cuve (L)'), '10');
    expect(lu()).toContain('480 mL');
    expect(lu()).toContain('15 L');
    expect(lu()).toContain('2 cuves');
    expect(lu()).toContain('320 mL pour 10 L');
    expect(lu()).toContain('160 mL pour 5 L');
  });

  it('volume et cuve retenus sur le téléphone, par ferme ; pas au registre ; effacés avec la ferme', async () => {
    await ouvrir();
    await saisir('16', '300');
    await remplir(champ('Volume de bouillie (L/ha)'), '500');
    await remplir(champ('Cuve (L)'), '10');
    await remplir(champ('Cible'), 'oïdium');
    await toucher(bouton('Enregistrer'));
    await attendre(() => base.lireDirect("SELECT 1 FROM evenement WHERE type = 'traitement'").length === 1, 'traitement écrit');
    const detail = base.lireDirect<{ detail: string }>("SELECT detail FROM evenement WHERE type = 'traitement'")[0]?.detail ?? '';
    expect(Object.keys(JSON.parse(detail) as object).some((k) => /bouillie|volume|cuve/i.test(k))).toBe(false);
    demonter();
    await ouvrir();
    await saisir('16', '300');
    expect(champ('Volume de bouillie (L/ha)').value).toBe('500');
    expect(champ('Cuve (L)').value).toBe('10');
    effacerFerme(localStorage, UTILISATEUR, FERME);
    expect(localStorage.getItem(cleBouillie(FERME))).toBeNull();
  });

  it('unité non calculable ou surface inconnue : pas de chiffre, et c’est dit', async () => {
    await ouvrir();
    await saisir('16', '300');
    await remplir(champ('Unité'), 'L/q');
    expect(lu()).toContain('Pas de calcul pour l’unité « L/q »');
    expect(lu()).not.toContain('mL');
    await remplir(champ('Unité'), 'L/ha');
    await remplir(champ('Surface traitée (m²)'), '');
    expect(lu()).toContain('Surface inconnue');
    expect(lu()).not.toContain('mL');
  });

  it('dose maximale dépassée dans une autre unité : averti avec les deux chiffres, sans bloquer', async () => {
    await ouvrir();
    await saisir('25000', '300');
    await remplir(champ('Unité'), 'mL/ha');
    const avis = texte(document.querySelector('[data-testid="avertissement-dose"]'));
    expect(avis).toContain('20 L/ha');
    expect(avis).toContain('25000 mL/ha');
    expect((bouton('Enregistrer') as HTMLButtonElement).disabled).toBe(false);
  });
});
