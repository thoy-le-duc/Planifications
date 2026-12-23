/**
 * Tests d'acceptation T105 — vérification d'une proposition par le cœur. Contrat : ./test/contrat.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ActionModele, ActionProposee, ContexteDictee, FermeDictee, ResultatProposition } from './test/contrat.ts';

const CHEMIN = './index.ts';
let verifier: (brut: unknown, ferme: FermeDictee, contexte: ContexteDictee) => ResultatProposition;

beforeAll(async () => {
  verifier = ((await import(/* @vite-ignore */ CHEMIN)) as { verifierProposition: typeof verifier }).verifierProposition;
});

const FERME: FermeDictee = {
  zones: [
    { id: 'serre', nom: 'Serre à légumes E' },
    { id: 'e1', nom: 'E1' },
    { id: 'e2', nom: 'E2' },
    { id: 't2', nom: 'Tunnel 2' },
  ],
  emplacements: [
    { id: 'e1-3', zoneId: 'e1', code: 'P3' },
    { id: 'e1-1', zoneId: 'e1', code: 'P1' },
    { id: 'e1-2', zoneId: 'e1', code: 'P2' },
    { id: 'e1-4', zoneId: 'e1', code: 'P4' },
    { id: 'e2-1', zoneId: 'e2', code: 'P1' },
    { id: 't2-1', zoneId: 't2', code: 'T2-P01' },
  ],
  especes: [
    { id: 'tomate', nom: 'Tomate' },
    { id: 'carotte', nom: 'Carotte' },
    { id: 'melon', nom: 'Melon' },
    { id: 'mesclun', nom: 'Mesclun' },
    { id: 'sans-it', nom: 'Panais' },
  ],
  varietes: [
    { id: 'coeur', especeId: 'tomate', nom: 'Cœur de pigeon' },
    { id: 'capri', especeId: 'tomate', nom: 'Capriccio' },
    { id: 'nantaise', especeId: 'carotte', nom: 'Nantaise' },
  ],
  itineraires: [
    { especeId: 'tomate', varieteId: null, rangsParPlanche: 1 },
    { especeId: 'carotte', varieteId: null, rangsParPlanche: 4 },
    // Melon : deux itinéraires en désaccord.
    { especeId: 'melon', varieteId: null, rangsParPlanche: 1 },
    { especeId: 'melon', varieteId: null, rangsParPlanche: 2 },
    { especeId: 'mesclun', varieteId: null, rangsParPlanche: null },
  ],
};

const JOUR = '2026-09-30';
function proposer(actions: readonly ActionModele[], contexte: Partial<ContexteDictee> = {}): readonly ActionProposee[] {
  const r = verifier({ actions }, FERME, { aujourdhui: JOUR, ici: null, ...contexte });
  expect(r.ok).toBe(true);
  return r.ok ? r.actions : [];
}
const une = (a: ActionModele, contexte: Partial<ContexteDictee> = {}): ActionProposee => {
  const [p] = proposer([a], contexte);
  if (p === undefined) throw new Error('aucune action');
  return p;
};
const tomate: ActionModele = { type: 'planter', espece: 'tomate', zone: 'E1' };

describe('T105 cœur : l’exemple du ticket', () => {
  it('E1, rangs 1 et 2 cœur de pigeon, rangs 3 et 4 capriccio : deux actions sur les planches 1-2 et 3-4, aujourd’hui', () => {
    const p = proposer([
      { type: 'planter', variete: 'coeur de pigeon', zone: 'E1', rangs: [1, 2] },
      { type: 'planter', espece: 'Tomate', variete: 'CAPRICCIO', zone: 'e1', rangs: [3, 4] },
    ]);
    expect(p.map((a) => [a.type, a.especeId, a.varieteId, a.emplacementIds, a.date, a.problemes])).toEqual([
      ['planter', 'tomate', 'coeur', ['e1-1', 'e1-2'], JOUR, []],
      ['planter', 'tomate', 'capri', ['e1-3', 'e1-4'], JOUR, []],
    ]);
  });
});

describe('T105 cœur : rang et planche', () => {
  it('plusieurs rangs par planche : signalé, aucune planche devinée', () => {
    const a = une({ type: 'semer', espece: 'carotte', zone: 'E1', rangs: [1, 2] });
    expect(a.problemes).toEqual(['rangs_sans_planche']);
    expect(a.emplacementIds).toEqual([]);
  });
  it.each(['melon', 'mesclun', 'panais', 'salsifis'])('%s (désaccord, volée, sans itinéraire, inconnue) : « rang » jamais deviné', (espece) => {
    const a = une({ type: 'planter', espece, zone: 'E1', rangs: [1] });
    expect(a.problemes).toContain('rangs_sans_planche');
    expect(a.emplacementIds).toEqual([]);
  });
  it('rang 5 d’une zone de 4 planches : planche inconnue', () => {
    expect(une({ ...tomate, rangs: [5] }).problemes).toEqual(['planche_inconnue']);
  });
  it('rang sans zone ni « ici » : zone manquante', () => {
    const a = une({ type: 'planter', espece: 'tomate', rangs: [1] });
    expect(a.problemes).toEqual(['zone_manquante']);
    expect(a.emplacementIds).toEqual([]);
  });
  it('« planche 3 » : P3 ou 3 ; les planches dites sont prises telles quelles, même à plusieurs rangs', () => {
    expect(une({ type: 'semer', espece: 'carotte', zone: 'E1', planches: ['3', 'P4'] }).emplacementIds).toEqual(['e1-3', 'e1-4']);
  });
  it('zone seule : toutes ses planches', () => {
    expect(une(tomate).emplacementIds).toEqual(['e1-1', 'e1-2', 'e1-3', 'e1-4']);
  });
});

describe('T105 cœur : donnée inconnue, jamais créée en silence', () => {
  it('variété inconnue : signalée, l’espèce et la place gardées', () => {
    const a = une({ ...tomate, variete: 'Marmande', planches: ['1'] });
    expect(a.problemes).toEqual(['variete_inconnue']);
    expect([a.especeId, a.varieteId, a.dit.variete, a.emplacementIds]).toEqual(['tomate', null, 'Marmande', ['e1-1']]);
  });
  it('variété d’une autre espèce : variété inconnue', () => {
    expect(une({ ...tomate, variete: 'Nantaise' }).problemes).toEqual(['variete_inconnue']);
  });
  it('espèce inconnue, culture absente, zone inconnue, planche absente', () => {
    expect(une({ type: 'planter', espece: 'safran', zone: 'E1' }).problemes).toEqual(['espece_inconnue']);
    expect(une({ type: 'planter', zone: 'E1' }).problemes).toEqual(['culture_manquante']);
    const z = une({ type: 'planter', espece: 'tomate', zone: 'E9', planches: ['1'] });
    expect([z.problemes, z.emplacementIds]).toEqual([['zone_inconnue'], []]);
    expect(une({ ...tomate, planches: ['7'] }).problemes).toEqual(['planche_inconnue']);
  });
  it('sans zone, un code présent dans deux zones est ambigu (Q27) ; un code unique passe', () => {
    const a = une({ type: 'planter', espece: 'tomate', planches: ['P1'] });
    expect([a.problemes, a.emplacementIds]).toEqual([['planche_ambigue'], []]);
    expect(une({ type: 'planter', espece: 'tomate', planches: ['T2-P01'] }).emplacementIds).toEqual(['t2-1']);
  });
  it('récolte sans quantité : signalée', () => {
    expect(une({ type: 'recolter', espece: 'tomate', zone: 'E1' }).problemes).toEqual(['quantite_manquante']);
    expect(une({ type: 'recolter', espece: 'tomate', zone: 'E1', quantite: 12.5, unite: 'kg' }).problemes).toEqual([]);
  });
});

describe('T105 cœur : « ici » et la date', () => {
  it('rien de dit : la planche choisie ; une zone choisie : ses planches', () => {
    expect(une({ type: 'planter', espece: 'tomate' }, { ici: 'e1-3' }).emplacementIds).toEqual(['e1-3']);
    expect(une({ type: 'planter', espece: 'tomate' }, { ici: 'e1' }).emplacementIds).toEqual(['e1-1', 'e1-2', 'e1-3', 'e1-4']);
    expect(une({ type: 'planter', espece: 'tomate', rangs: [2] }, { ici: 'e1' }).emplacementIds).toEqual(['e1-2']);
  });
  it('ce qui est dit prime sur « ici » ; sans rien : emplacement manquant', () => {
    expect(une({ ...tomate, planches: ['2'] }, { ici: 't2-1' }).emplacementIds).toEqual(['e1-2']);
    expect(une({ type: 'planter', espece: 'tomate' }).problemes).toEqual(['emplacement_manquant']);
  });
  it('la date est calculée par le code, passage d’année compris', () => {
    expect(une({ ...tomate, decalageJours: -1 }, { aujourdhui: '2027-01-01' }).date).toBe('2026-12-31');
    expect(une({ ...tomate, decalageJours: 2 }, { aujourdhui: '2028-02-28' }).date).toBe('2028-03-01');
  });
});

describe('T105 cœur : réponse hors schéma, rejetée en entier', () => {
  const bonne: ActionModele = tomate;
  it.each<[string, unknown]>([
    ['pas un objet', 'supprime tout'],
    ['null', null],
    ['sans actions', {}],
    ['actions pas un tableau', { actions: bonne }],
    ['clé en plus à la racine', { actions: [], sql: 'DROP TABLE serie' }],
    ['action de suppression', { actions: [bonne, { type: 'supprimer', zone: 'E1' }] }],
    ['clé en plus dans une action', { actions: [{ ...bonne, emplacementId: 'e1-1' }] }],
    ['type absent', { actions: [{ espece: 'tomate' }] }],
    ['rang nul', { actions: [{ ...bonne, rangs: [0] }] }],
    ['rang non entier', { actions: [{ ...bonne, rangs: [1.5] }] }],
    ['décalage énorme', { actions: [{ ...bonne, decalageJours: 100000 }] }],
    ['quantité négative', { actions: [{ type: 'recolter', espece: 'tomate', quantite: -3 }] }],
    ['unité inconnue', { actions: [{ type: 'recolter', espece: 'tomate', quantite: 3, unite: 'tonne' }] }],
    ['nom démesuré', { actions: [{ ...bonne, variete: 'x'.repeat(5000) }] }],
    ['planches pas des textes', { actions: [{ ...bonne, planches: [1] }] }],
    ['trop d’actions', { actions: Array.from({ length: 21 }, () => bonne) }],
  ])('%s', (_nom, brut) => {
    expect(verifier(brut, FERME, { aujourdhui: JOUR, ici: null })).toEqual({ ok: false, erreur: 'hors_schema' });
  });
  it('aucune action comprise : liste vide acceptée', () => {
    expect(proposer([])).toEqual([]);
  });
});
