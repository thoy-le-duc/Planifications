/**
 * Tests d'acceptation T119 (règle 2) — ce que la fiche dit d'une planche libre, occupée, puis
 * occupée plus tard. Ferme du plan de T12, saison 2027 : la batavia est sur T2-P02 du 5 avril au
 * 7 juin (S14 à S23), les fraises sur T2-P03 depuis 2024, T2-P01 reste libre.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import type { ModuleFichePlanche } from './test/contrat-planche.ts';

const CHEMIN = './fiche-planche.ts';
let m: ModuleFichePlanche;
let b: Banc;
let plan: Plan;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleFichePlanche;
  b = await creerBanc();
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
});
afterAll(() => {
  b.base.fermer();
});

const semaine = (lundi: string): number => plan.semaines.findIndex((s) => s.lundi === lundi);

describe('T119 : la fiche d’une planche', () => {
  it('libre, et rien de prévu', () => {
    const f = m.contenuFiche(plan, EMPLACEMENT.t2p01, semaine('2027-03-08'), null);
    expect(f?.code).toBe('T2-P01');
    expect(f?.zone).toBe('Tunnel 2');
    expect(f?.actuelle).toBeNull();
    expect(f?.suivante).toBeNull();
  });

  it('occupée plus tard : libre jusqu’à la mise en place, puis la culture suivante', () => {
    const f = m.contenuFiche(plan, EMPLACEMENT.t2p02, semaine('2027-03-08'), null);
    expect(f?.actuelle).toBeNull();
    expect(f?.suivante).toMatchObject({ libelle: 'Batavia Grenobloise', du: '2027-04-05', serieId: SERIE_LAITUE, etat: 'prevu' });
  });

  it('occupée : la culture en place, puis plus rien', () => {
    const f = m.contenuFiche(plan, EMPLACEMENT.t2p02, semaine('2027-04-12'), OCCUPATION_LAITUE);
    expect(f?.actuelle).toMatchObject({ libelle: 'Batavia Grenobloise', du: '2027-04-05', au: '2027-06-07' });
    expect(f?.suivante).toBeNull();
    expect(f?.aussi).toEqual([]);
  });

  it('planche inconnue : rien', () => {
    expect(m.contenuFiche(plan, 'inconnue', 0, null)).toBeNull();
  });
});
