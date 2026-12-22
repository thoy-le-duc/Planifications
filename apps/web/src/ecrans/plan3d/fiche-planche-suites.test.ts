/**
 * Tests de la relecture de T119 — cultures qui se chevauchent, « Prévu seul », première semaine
 * libre. Ferme du plan, saison 2027 : batavia (30 m) sur T2-P02 du 5 avril (S14) au 7 juin (S23) ;
 * fraises sans fin sur T2-P03.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_FRAISE, OCCUPATION_LAITUE, SAISON } from '../serie/test/ferme-serie.ts';
import { ajouterChevauchement, OCCUPATION_SECONDE } from './test/chevauchement.ts';
import type { ModuleFichePlanche, ModulePlaceLibre } from './test/contrat-planche.ts';

const CHEMIN = './fiche-planche.ts';
let m: ModuleFichePlanche & ModulePlaceLibre;
let b: Banc;
let plan: Plan;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleFichePlanche & ModulePlaceLibre;
  b = await creerBanc();
  await ajouterChevauchement(b);
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
});
afterAll(() => {
  b.base.fermer();
});

const semaine = (lundi: string): number => plan.semaines.findIndex((s) => s.lundi === lundi);

describe('T119 : cultures qui se chevauchent', () => {
  it('une culture qui démarre avant la fin de l’actuelle apparaît (demi-planche)', () => {
    const f = m.contenuFiche(plan, EMPLACEMENT.t2p02, semaine('2027-04-12'), OCCUPATION_LAITUE);
    expect(f?.actuelle?.occupationId).toBe(OCCUPATION_LAITUE);
    expect([...(f?.aussi ?? []), ...(f?.suivante ? [f.suivante] : [])].map((c) => c.occupationId)).toContain(OCCUPATION_SECONDE);
  });

  it('« Prévu seul » (la scène ne montre rien) : une culture en place n’est pas dite libre', () => {
    const f = m.contenuFiche(plan, EMPLACEMENT.t2p02, semaine('2027-04-12'), null);
    expect(f?.actuelle?.occupationId).toBe(OCCUPATION_LAITUE);
  });
});

describe('T119 : la première semaine libre', () => {
  const creneau = (plancheId: string, lundi: string, quantites: [string, number][], capacite = 30) => m.premierCreneau(plan, plancheId, semaine(lundi), new Map(quantites), capacite);

  it('planche vide : la semaine affichée, en entier', () => {
    expect(creneau(EMPLACEMENT.t2p01, '2027-04-12', [])).toEqual({ semaine: semaine('2027-04-12'), libre: 30 });
  });

  it('planche pleine : la première semaine après le départ de la culture', () => {
    expect(creneau(EMPLACEMENT.t2p02, '2027-04-12', [[OCCUPATION_LAITUE, 30], [OCCUPATION_SECONDE, 0]])).toEqual({ semaine: semaine('2027-06-07'), libre: 30 });
  });

  it('demi-planche : libre maintenant pour ce qui reste', () => {
    expect(creneau(EMPLACEMENT.t2p02, '2027-04-12', [[OCCUPATION_LAITUE, 15], [OCCUPATION_SECONDE, 15]])).toEqual({ semaine: semaine('2027-04-12'), libre: 15 });
  });

  it('jamais libre dans la saison : aucune semaine inventée ; longueur inconnue : toute la planche', () => {
    expect(creneau(EMPLACEMENT.t2p03, '2027-04-12', [[OCCUPATION_FRAISE, 30]])).toBeNull();
    expect(creneau(EMPLACEMENT.t2p03, '2027-04-12', [])).toBeNull();
  });
});
