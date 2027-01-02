// @vitest-environment happy-dom
/** T198 — « 1.200 » tapé en corrigeant une ligne dictée : 1200 ou 1,2 ? Jamais deviné : dit, et rien ne se valide avant. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { champ, remplir, texte } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { bancSaisies, dicter, ecrits, problemes } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});

const PHRASE = '« 1.200 » est ambigu. Écrivez 1200 ou 1,2.';

it.each([
  ['Dose', 'dose_manquante', (d: Record<string, unknown>) => (d.dose as { valeur: number }).valeur],
  ['Surface traitée (m²)', 'surface_manquante', (d: Record<string, unknown>) => d.surfaceTraiteeM2],
] as const)('traitement, %s', async (nom, probleme, lire) => {
  await dicter(b, 'traité les tomates de E1, Success 4, 2 kilos hectare, mildiou', { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'Success 4', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' });
  await remplir(champ(nom, b.ligne()), '1.200');
  expect(problemes(b)).toEqual([probleme]);
  expect(texte(b.ligne())).toContain(PHRASE);
  expect([b.bloque(), b.evenements()]).toEqual([true, []]);
  await remplir(champ(nom, b.ligne()), '1 200');
  expect(texte(b.ligne())).not.toContain('ambigu');
  await b.noter();
  expect(lire(ecrits(b)[0]?.detail as Record<string, unknown>)).toBe(1200);
});

it('fertirrigation, volume d’eau ; « 0.125 » est lu', async () => {
  await dicter(b, 'fertirrigation fraise floraison, vanne 13, 30 minutes', { type: 'irriguer', vanne: '13', duree: 30, recette: 'fraise floraison' });
  await remplir(champ('Volume (m³)', b.ligne()), '1.200');
  expect(problemes(b)).toEqual(['volume_manquant']);
  expect(texte(b.ligne())).toContain(PHRASE);
  expect([b.bloque(), b.evenements()]).toEqual([true, []]);
  await remplir(champ('Volume (m³)', b.ligne()), '0.125');
  await b.noter();
  expect((ecrits(b)[0]?.detail as { volumeM3: number }).volumeM3).toBe(0.125);
});

it('engrais solide, quantité', async () => {
  await dicter(b, 'mis du compost en E1, planches 1 et 2', { type: 'fertiliser', zone: 'E1', planches: ['1', '2'], produit: 'compost', dose: null, doseUnite: null });
  await remplir(champ('Unité', b.ligne()), 'kg');
  await remplir(champ('Quantité', b.ligne()), '1.200');
  expect(problemes(b)).toEqual(['dose_manquante']);
  expect(texte(b.ligne())).toContain(PHRASE);
  expect([b.bloque(), b.evenements()]).toEqual([true, []]);
  await remplir(champ('Quantité', b.ligne()), '1 200');
  await b.noter();
  expect((ecrits(b)[0]?.detail as { quantite: unknown }).quantite).toEqual({ valeur: 1200, unite: 'kg' });
});
