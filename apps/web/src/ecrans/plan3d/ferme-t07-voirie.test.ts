/** T133 (relecture) : la grande ferme de mesure (T07 placée) a une vraie route, des chemins, un passage et des véhicules : ce que mesurent les e2e. */
import { expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { placerJeuT07 } from '../../../../../packages/sync/src/test/placement-t07.ts';
import { chargerPlan } from '../plan/calculs.ts';
import { SAISON_2026 } from '../plan/test/petite-ferme.ts';
import { genererCirculation } from './circulation.ts';
import { versScene } from './scene.ts';

it('T07 placée : route, chemins raccordés, passage, magasin ; voitures de passage, voiture du magasin et tracteurs', async () => {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  try {
    const jeu = await remplirJeuT07(base);
    await placerJeuT07(base, jeu.principale.fermeId);
    const porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
    const scene = versScene(await chargerPlan(porte, jeu.principale.fermeId, { saison: SAISON_2026, aujourdhui: '2026-06-10' }), 0);
    expect(new Set((scene.chemins ?? []).map((c) => c.nature ?? 'chemin'))).toEqual(new Set(['route', 'chemin', 'piste']));
    expect(scene.batiments.some((b) => b.type === 'magasin')).toBe(true);
    const { vehicules } = genererCirculation(scene, jeu.principale.fermeId);
    expect(vehicules.some((v) => v.versMagasin)).toBe(true);
    expect(vehicules.filter((v) => v.sorte === 'voiture' && !v.versMagasin).length).toBeGreaterThanOrEqual(2);
    expect(vehicules.filter((v) => v.sorte === 'tracteur').length).toBeGreaterThanOrEqual(2);
  } finally {
    base.fermer();
  }
});
