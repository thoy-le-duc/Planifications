/**
 * T143 — « qu'est-ce qu'il y a à faire ? » et l'écran Aujourd'hui disent les mêmes travaux : `tachesDeLaPeriode`
 * (cœur, voix et MCP) contre `calculerJournee`, sur la grande ferme.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { DateCalendaire, Id } from '@planif/core';
import { periodeDite, tachesDeLaPeriode } from '@planif/core/outils';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { calculerJournee, lireJournee, type LignesJournee } from '../aujourdhui/calculs.ts';
import { ecrireGrandeFerme } from '../aujourdhui/test/grande-ferme.ts';
import { repondre } from './repondre.ts';

const JOUR = '2026-06-10' as DateCalendaire;
let porte: PorteDonnees;
let fermeId: string;
let lignes: LignesJournee;

beforeAll(async () => {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  const g = await ecrireGrandeFerme(base, JOUR);
  fermeId = g.fermeId;
  porte = creerPorte(base, { utilisateurId: g.utilisateurId as Id<'Utilisateur'>, fermeId: fermeId as Id<'Ferme'> });
  lignes = await lireJournee(porte, fermeId, JOUR, new Date(`${JOUR}T08:00:00Z`));
}, 120_000);

describe('T143 : mêmes travaux qu’Aujourd’hui', () => {
  it('la semaine en cours : les mêmes tâches, dans le même ordre', () => {
    const semaine = periodeDite('cette semaine', JOUR);
    if (semaine === null) throw new Error('semaine illisible');
    const dites = tachesDeLaPeriode(lignes, semaine, JOUR);
    const ecran = calculerJournee(lignes, JOUR).taches.map((t) => t.tache);
    expect(ecran.length).toBeGreaterThan(100);
    expect(dites).toEqual(ecran);
  });

  it('chaque question sur toute la grande ferme : une phrase courte, un détail borné', async () => {
    const contexte = { aujourdhui: JOUR, synchro: { aJour: true, le: null } };
    const questions = [
      { outil: 'place_libre', args: {} },
      { outil: 'ce_qu_il_y_a', args: { culture: 'Espèce 05' } },
      { outil: 'recolte_possible', args: { culture: 'Espèce 05' } },
      { outil: 'total_recolte', args: { quand: 'cette semaine' } },
      { outil: 'a_faire', args: { zone: 'Zone 3' } },
    ];
    for (const q of questions) {
      const r = await repondre(porte, fermeId, q, contexte);
      expect(r.compris, r.phrase).toBe(true);
      expect(r.phrase.length, r.phrase).toBeLessThanOrEqual(140);
      expect(r.detail.length).toBeLessThanOrEqual(20);
    }
  });
});
