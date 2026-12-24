/**
 * T142 — les pérennes de la bibliothèque commune (asperge, kiwi, pivoine) face à celles qu'une ferme a
 * déjà : une seule à l'écran, une dictée jamais ambiguë, l'espèce de la ferme gagne. Kiwi : délais 0 / 0
 * (Q17, hors rotation), donc jamais d'alerte.
 */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import { verifierProposition } from '../dictee/index.ts';
import type { Id, Occupation } from '../domaine/index.ts';
import { alertesRotation } from '../planification/rotation.ts';
import { especesSansDoublon } from './index.ts';

const bib = (nom: string, perenne = true) => ({ id: `bib-${nom}`, nom, perenne, deLaFerme: false });
const ferme = (nom: string, perenne = true) => ({ id: `ferme-${nom}`, nom, perenne, deLaFerme: true });
const COMMUNES = [bib('asperge'), bib('kiwi'), bib('pivoine'), bib('tomate', false)];

describe('T142 : la bibliothèque s’efface devant la ferme', () => {
  it.each(['Asperge', 'Asperges', 'asperge', 'ASPERGES'])('« %s » de la ferme : l’asperge commune disparaît', (nom) => {
    expect(especesSansDoublon([ferme(nom), ...COMMUNES]).map((e) => e.id)).toEqual([`ferme-${nom}`, 'bib-kiwi', 'bib-pivoine', 'bib-tomate']);
  });
  it('importée « non pérenne » par erreur : pérenne quand même, sans toucher aux autres', () => {
    expect(especesSansDoublon([ferme('Kiwi', false), ferme('Courge', false), ...COMMUNES]).slice(0, 2)).toEqual([ferme('Kiwi', true), ferme('Courge', false)]);
  });
  it('une annuelle garde son homonyme de la bibliothèque (il porte les itinéraires)', () => {
    expect(especesSansDoublon([ferme('Tomate', false), ...COMMUNES]).map((e) => e.id)).toContain('bib-tomate');
  });
  it('une ferme neuve voit les trois', () => {
    expect(especesSansDoublon(COMMUNES)).toEqual(COMMUNES);
  });
  it.each(['asperge', 'asperges', 'Asperges'])('dictée « %s » : l’espèce de la ferme, sans problème', (dite) => {
    const r = verifierProposition(
      { actions: [{ type: 'planter', espece: dite, zone: 'Champ', annee: 2019 }] },
      { zones: [{ id: 'z', nom: 'Champ' }], emplacements: [{ id: 'r1', zoneId: 'z', code: 'R1', rang: true, surPlan: null }], especes: especesSansDoublon([ferme('Asperges'), ...COMMUNES]), varietes: [], itineraires: [] },
      { aujourdhui: '2026-12-24', ici: null },
    );
    expect(r.ok && r.actions.map((a) => [a.especeId, a.emplacementIds, a.problemes])).toEqual([['ferme-Asperges', ['r1'], []]]);
  });
});

describe('T142 : délais 0 / 0', () => {
  const alertes = (min: number, conseille: number, anneePrevue: number) => {
    const famille = 'fam' as Id<'Famille'>;
    const kiwi = 'kiwi' as Id<'Espece'>;
    const e = { id: 'r1' as Id<'Emplacement'>, zoneId: 'z' as Id<'Zone'>, remplace: [], sorte: 'planche' as const };
    const occupation: Occupation = {
      id: 'o' as Id<'Occupation'>,
      fermeId: 'f' as Id<'Ferme'>,
      supprimeLe: null,
      emplacementId: e.id,
      occupant: { sorte: 'plantation', plantationId: 'p' as Id<'Plantation'> },
      place: { unite: 'longueur', longueurM: 30 },
      positionM: null,
      prevuDu: '2005-01-01' as DateCalendaire,
      prevuAu: '9999-12-31' as DateCalendaire,
      reel: { du: '2005-01-01' as DateCalendaire, au: null },
    };
    return alertesRotation(
      { espece: { id: kiwi, familleId: famille, delaisRetour: null }, famille: { id: famille, delaiRetourMinimalAns: min, delaiRetourConseilleAns: conseille } },
      e,
      anneePrevue,
      { occupations: [{ occupation, especeId: kiwi, familleId: famille }], assolements: [], saisons: [] },
      { zones: [{ id: 'z' as Id<'Zone'>, zoneParenteId: null }], emplacements: [e] },
    );
  };
  it('kiwi sur kiwi, la même année comprise : aucune alerte', () => {
    for (const annee of [2005, 2006, 2026, 2100]) expect(alertes(0, 0, annee), String(annee)).toEqual([]);
  });
  it('témoin : avec les délais de l’asperge, l’alerte est là', () => {
    expect(alertes(8, 10, 2026)[0]?.niveau).toBe('rouge');
  });
});
