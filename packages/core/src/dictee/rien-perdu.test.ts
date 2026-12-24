/**
 * T142 (relecture, bloquant) — rien de ce qui est dit ne disparaît sans être signalé. « à droite », « le
 * reste » et l'année valent aussi pour une culture annuelle, une récolte, un travail ; ou bloquent. Une
 * espèce mal comprise (« asperches ») garde son groupe (`groupe`) et son année (`annee`) pour l'écran.
 */
import { describe, expect, it } from 'vitest';
import { repartir, verifierProposition, type ActionModele, type ActionProposee } from './index.ts';

const planche = (zoneId: string, i: number, plus: object = {}) => ({ id: `${zoneId}${String(i)}`, zoneId, code: `P${String(i)}`, surPlan: { x: 1.5 * i, y: 0, capDeg: 0 }, ...plus });
const FERME = {
  zones: [{ id: 's', nom: 'Serre' }, { id: 'a', nom: 'Asperges' }, { id: 'm', nom: 'Mixte' }],
  emplacements: [
    ...[1, 2, 3, 4, 5, 6].map((i) => planche('s', i)),
    ...[1, 2, 3, 4, 5, 6].map((i) => planche('a', i, { rang: true })),
    planche('m', 1),
    planche('m', 2, { rang: true }),
  ],
  especes: [
    { id: 'asperge', nom: 'Asperge', perenne: true },
    { id: 'tomate', nom: 'Tomate', perenne: false },
    { id: 'salade', nom: 'Salade', perenne: false },
  ],
  varietes: [],
  itineraires: [],
};
function dire(...actions: readonly ActionModele[]): readonly ActionProposee[] {
  const r = verifierProposition({ actions }, FERME, { aujourdhui: '2026-12-24', ici: null });
  if (!r.ok) throw new Error(r.erreur);
  return r.actions;
}
const vu = (l: readonly ActionProposee[]) => l.map((a) => [a.emplacementIds, a.problemes]);
const droite = { zone: 'Serre', cote: 'droite', nombre: 3 } as const;
const passe = { temps: 'passe' } as const;

describe('T142 : espèce mal comprise', () => {
  it('« asperches, les 3 à droite en 2019, le reste en 2022 » : groupes et années gardés, planches comptées', () => {
    const l = dire({ type: 'planter', espece: 'asperches', zone: 'Asperges', cote: 'droite', nombre: 3, annee: 2019, ...passe }, { type: 'planter', espece: 'asperches', zone: 'Asperges', reste: true, annee: 2022, ...passe });
    expect(l.map((a) => a.emplacementIds)).toEqual([['a4', 'a5', 'a6'], ['a1', 'a2', 'a3']]);
    expect(l.map((a) => a.annee)).toEqual([2019, 2022]);
    expect(l.map((a) => a.groupe)).toEqual([
      { zoneId: 'a', planches: { sorte: 'cote', cote: 'droite', nombre: 3 } },
      { zoneId: 'a', planches: { sorte: 'reste' } },
    ]);
    // Un téléphone d'avant n'a que `problemes` : la date y reste à préciser.
    for (const a of l) expect(a.problemes).toEqual(['espece_inconnue', 'date_incomprise']);
    for (const a of l) expect(a.date).toBe('2026-12-24');
    for (const a of l) expect(a.plantation).toBeUndefined();
  });
});

describe('T142 : une culture annuelle, une récolte, un travail', () => {
  it('« tomates, les 3 à droite, salades sur le reste » : le même choix de planches', () => {
    expect(vu(dire({ type: 'planter', espece: 'tomate', ...droite, ...passe }, { type: 'planter', espece: 'salade', zone: 'Serre', reste: true, ...passe }))).toEqual([[['s4', 's5', 's6'], []], [['s1', 's2', 's3'], []]]);
  });
  it('« récolté les 3 à droite, désherbé le reste » : le reste n’est pas toute la zone', () => {
    const l = dire({ type: 'recolter', espece: 'tomate', ...droite, quantite: 12, unite: 'kg', ...passe }, { type: 'fait', zone: 'Serre', reste: true, tache: 'désherbage', ...passe });
    expect(vu(l)).toEqual([[['s4', 's5', 's6'], []], [['s1', 's2', 's3'], []]]);
  });
  it('« récolté et désherbé les 3 à droite » : deux gestes sur les mêmes planches ne se gênent pas', () => {
    expect(vu(dire({ type: 'recolter', espece: 'tomate', ...droite, quantite: 12, ...passe }, { type: 'fait', ...droite, tache: 'désherbage', ...passe }))).toEqual([[['s4', 's5', 's6'], []], [['s4', 's5', 's6'], []]]);
  });
  it('« le reste » sans rien d’autre de dit dans la zone : la planche est demandée', () => {
    for (const type of ['recolter', 'planter', 'semer', 'fait'] as const) {
      const [a] = dire({ type, espece: 'tomate', zone: 'Serre', reste: true, quantite: 3, ...passe });
      expect([a?.emplacementIds, a?.problemes], type).toEqual([[], ['planche_ambigue']]);
    }
  });
  it('trop peu de planches, nombre sans côté, zone où des rangs se mêlent aux planches : rien de retenu, signalé', () => {
    expect(vu(dire({ type: 'planter', espece: 'tomate', ...droite, nombre: 9, ...passe }))).toEqual([[[], ['trop_peu_de_planches']]]);
    expect(vu(dire({ type: 'planter', espece: 'tomate', zone: 'Serre', cote: 'droite', ...passe }))).toEqual([[[], ['planche_ambigue']]]);
    expect(vu(dire({ type: 'planter', espece: 'tomate', zone: 'Mixte', cote: 'droite', nombre: 1, ...passe }))).toEqual([[[], ['planche_ambigue']]]);
  });
  it('un « nombre » qui redit la quantité récoltée n’est pas un nombre de planches', () => {
    expect(vu(dire({ type: 'recolter', espece: 'tomate', zone: 'Serre', planches: ['1'], quantite: 12, nombre: 12, unite: 'kg', ...passe }))).toEqual([[['s1'], []]]);
  });
});

describe('T142 : une année dite', () => {
  it('seule, pour une annuelle ou une récolte : le jour est demandé, l’année rendue', () => {
    for (const type of ['planter', 'recolter', 'semer', 'fait'] as const) {
      const [a] = dire({ type, espece: 'tomate', zone: 'Serre', planches: ['1'], annee: 2025, quantite: 3, ...passe });
      expect([a?.problemes, a?.annee], type).toEqual([['date_incomprise'], 2025]);
    }
  });
  it('avec un jour : ensemble ; contredite : signalée', () => {
    const date = (a: Partial<ActionModele>, espece = 'tomate') => {
      const [x] = dire({ type: 'planter', espece, zone: 'Serre', planches: ['1'], annee: 2025, ...passe, ...a });
      return [x?.date, x?.problemes];
    };
    expect(date({ quand: 'le 12 mars' })).toEqual(['2025-03-12', []]);
    expect(date({ decalageJours: -1 })).toEqual(['2026-12-23', ['date_discordante']]);
    expect(date({ quand: '12 mars 2024' })[1]).toEqual(['date_discordante']);
    expect(date({ decalageJours: -1 }, 'asperge')[1]).toEqual(['date_discordante']);
    expect(date({ quand: 'en 2024' }, 'asperge')[1]).toEqual(['date_discordante']);
  });
});

it('T142 : `repartir` recompte à l’écran comme le serveur, selon la culture choisie', () => {
  const g = (sorte: 'perenne' | 'planter') => repartir([{ zoneId: 'a', groupe: { sorte: 'cote', cote: 'droite', nombre: 3 }, sorte }], FERME.emplacements)[0];
  expect(g('perenne')?.emplacementIds).toEqual(['a4', 'a5', 'a6']);
  expect(g('planter')).toMatchObject({ emplacementIds: [], probleme: 'planche_ambigue' });
});
