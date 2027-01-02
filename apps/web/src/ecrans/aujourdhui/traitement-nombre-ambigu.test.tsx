// @vitest-environment happy-dom
/**
 * T195, contre-relecture — dose et surface d'un traitement : « 1.200 » peut valoir 1200 ou 1,2. Refusé avec les deux
 * écritures, comme la bouillie et le stock ; « 0.125 » et « 1 200 » n'ont qu'une lecture.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, dialogueOuEchec, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { ecrireFermeDuJour, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { SaisieTraitement } from './traitement/index.ts';

const AUJOURDHUI = '2026-09-30';
const PRODUIT = '0192f0c1-1957-7000-8000-000000000001';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  const h = '2026-09-01T08:00:00.000Z';
  await base.execute(
    `INSERT INTO produit_phyto (id, ferme_id, nom_commercial, numero_amm, substance_active, delai_avant_recolte_jours, utilisable_en_bio, dose_maximale, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Alpha', '', 'x', 3, 0, NULL, ?, ?, NULL)`,
    [PRODUIT, FERME, h, h],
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

async function ouvrir(dose: string, surface: string): Promise<HTMLElement> {
  act(() => {
    racine.render(createElement(SaisieTraitement, { porte, fermeId: FERME, aujourdhui: AUJOURDHUI, surFermer: () => undefined }));
  });
  const carte = () => document.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${SERIE.tomate}"]`);
  await attendre(() => carte() !== null, 'carte tomate');
  await toucher(carte() ?? conteneur);
  await attendre(() => !(bouton('Enregistrer') as HTMLButtonElement).disabled, 'formulaire prêt');
  const d = dialogueOuEchec('Traitement');
  await remplir(liste('Produit', d), PRODUIT);
  await remplir(champ('Dose', d), dose);
  await remplir(champ('Unité', d), 'L/ha');
  await remplir(champ('Surface traitée (m²)', d), surface);
  await remplir(champ('Cible', d), 'thrips');
  return d;
}
const ecrits = () =>
  base.lireDirect<{ detail: string }>("SELECT detail FROM evenement WHERE type = 'traitement'").map((l) => {
    const d = JSON.parse(l.detail) as { dose: { valeur: number }; surfaceTraiteeM2: number };
    return { dose: d.dose.valeur, surface: d.surfaceTraiteeM2 };
  });

it.each([
  ['la dose', '1.200', '300'],
  ['la surface', '2', '1.200'],
])('%s « 1.200 » : dit sous le champ, refusé à l’enregistrement, rien d’écrit', async (quoi, dose, surface) => {
  const d = await ouvrir(dose, surface);
  const phrase = '« 1.200 » est ambigu. Écrivez 1200 ou 1,2.';
  const c = champ(quoi === 'la dose' ? 'Dose' : 'Surface traitée (m²)', d);
  expect(texte(document.getElementById(c.getAttribute('aria-describedby') ?? ''))).toBe(phrase);
  await toucher(bouton('Enregistrer', d));
  await unTour();
  expect(texte(d.querySelector('[role="alert"]'))).toContain(phrase);
  expect(ecrits()).toEqual([]);
  await remplir(c, '1200');
  await toucher(bouton('Enregistrer', d));
  await attendre(() => ecrits().length === 1, 'écrit');
});

it.each([
  ['1 200', 1200],
  ['1\u202f200', 1200],
  ['0,75', 0.75],
  ['0.75', 0.75],
  ['0.125', 0.125],
  ['1,200', 1.2],
  ['1.25', 1.25],
])('« %s » : accepté, en dose comme en surface', async (saisie, valeur) => {
  const d = await ouvrir(saisie, saisie);
  expect(texte(d)).not.toContain('ambigu');
  await toucher(bouton('Enregistrer', d));
  await attendre(() => ecrits().length === 1, texte(d.querySelector('[role="alert"]')));
  expect(ecrits()).toEqual([{ dose: valeur, surface: valeur }]);
});
