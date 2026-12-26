/** T182 — récolter une pérenne : ce que le serveur tire des mots du modèle, et les quantités récoltées lues dans la phrase. */
import { describe, expect, it } from 'vitest';
import { nombreDeRangsDit, recoltesDites, verifierProposition, type ActionModele, type EmplacementDictee, type FermeDictee } from './index.ts';

const rang = (id: string, zoneId: string, x: number, espece: string | null): EmplacementDictee => ({ id, zoneId, code: id, rang: true, surPlan: { x, y: 0, capDeg: 0 }, occupee: espece !== null, especesEnPlace: espece === null ? [] : [espece] });
const FERME: FermeDictee = {
  zones: [{ id: 'champ', nom: 'Asperges' }, { id: 'tunnel', nom: 'Tunnel 2' }, { id: 'serre', nom: 'Serre 1' }],
  emplacements: [
    ...[1, 2, 3, 4].map((n) => rang(`A-0${String(n)}`, 'champ', n, 'asperge')),
    ...[5, 6].map((n) => rang(`A-0${String(n)}`, 'champ', n, null)),
    { id: 'T2-P01', zoneId: 'tunnel', code: 'T2-P01' },
    { id: 'T2-P03', zoneId: 'tunnel', code: 'T2-P03', occupee: true, especesEnPlace: ['fraise'] },
    { id: 'G-01', zoneId: 'serre', code: 'G-01', occupee: true, especesEnPlace: ['fraise'] },
  ],
  especes: [{ id: 'asperge', nom: 'Asperge', perenne: true }, { id: 'fraise', nom: 'Fraise', perenne: true }, { id: 'tomate', nom: 'Tomate' }],
  varietes: [],
  itineraires: [],
};
function verifier(...actions: Partial<ActionModele>[]) {
  const r = verifierProposition({ actions: actions.map((a) => ({ type: 'recolter', espece: 'asperges', quantite: 5, unite: 'kg', temps: 'passe', ...a })) }, FERME, { aujourdhui: '2026-09-30', ici: null });
  if (!r.ok) throw new Error('hors schéma');
  return r.actions.map((a) => [a.emplacementIds, a.problemes]);
}

describe('T182 : les planches d’une récolte de pérenne', () => {
  it.each<[string, Partial<ActionModele>, readonly string[], readonly string[]]>([
    ['aucun lieu : le téléphone cherchera', {}, [], ['emplacement_manquant']],
    ['rang nommé, une seule zone la porte', { rangs: [2] }, ['A-02'], []],
    ['rang qui ne porte rien : rendu, l’écran le dira', { rangs: [5] }, ['A-05'], []],
    ['rang qui n’existe pas', { rangs: [9] }, [], ['planche_inconnue']],
    ['les 2 de droite, parmi ceux plantés', { cote: 'droite', nombre: 2 }, ['A-03', 'A-04'], []],
    ['le reste, sans rien d’autre', { reste: true }, [], ['planche_ambigue']],
    ['fraises, rang 1 : deux zones', { espece: 'fraises', rangs: [1] }, [], ['zone_manquante']],
    ['fraises, planche 1 : la planche 1 du tunnel ou la gouttière 1', { espece: 'fraises', planches: ['1'] }, [], ['planche_ambigue']],
    ['fraises, planche 3, sans les rangs d’asperges', { espece: 'fraises', planches: ['3'] }, ['T2-P03'], []],
    ['« rang 1 » d’une planche sans pérenne ne dit pas la planche', { espece: 'fraises', zone: 'Tunnel 2', rangs: [1] }, [], ['rangs_sans_planche']],
    ['une série : aucun rang', { espece: 'tomates', zone: 'Asperges' }, [], ['emplacement_manquant']],
  ])('%s', (_nom, action, ids, problemes) => {
    expect(verifier(action)).toEqual([[ids, problemes]]);
  });

  it('« récolté les 2 de droite, arraché le reste » : le reste sans ce qui est récolté ; et récolter puis arracher les mêmes', () => {
    expect(verifier({ cote: 'droite', nombre: 2 }, { type: 'arracher', quantite: null, unite: null, reste: true })).toEqual([[['A-03', 'A-04'], []], [['A-01', 'A-02'], []]]);
    expect(verifier({ cote: 'droite', nombre: 2 }, { type: 'arracher', quantite: null, unite: null, cote: 'droite', nombre: 2 })).toEqual([[['A-03', 'A-04'], []], [['A-03', 'A-04'], []]]);
    expect(verifier({ rangs: [1] }, { reste: true })).toEqual([[['A-01'], []], [['A-02', 'A-03', 'A-04'], []]]);
  });
});

describe('T182 : quantités récoltées dites', () => {
  const lire = (t: string) => recoltesDites(t).map((q) => [q.valeur, q.unite]);
  it.each<[string, readonly (readonly [number | null, string | null])[]]>([
    ['30 kilos d’asperges', [[30, 'kg']]],
    ['500 grammes de fraises', [[0.5, 'kg']]],
    ['2 kilos 500 d’asperges et douze barquettes de fraises', [[2.5, 'kg'], [12, 'barquette']]],
    ['trente bottes, 4 pièces', [[30, 'botte'], [4, 'piece']]],
    ['30 asperges', [[30, null]]],
    ['5 kilos d’asperges sur les 3 rangs de droite', [[5, 'kg']]],
    ['des asperges sur le rang 5', []],
    ['des asperges sur les 3 rangs de droite', []],
    ['200 m² d’asperges', []],
  ])('« %s »', (phrase, attendu) => {
    expect(lire(phrase)).toEqual(attendu);
  });
  it('« les 3 rangs de droite » : le 3 est celui des rangs, pas le 5 des kilos', () => {
    const phrase = '5 kilos d’asperges sur les trois rangs de droite';
    expect([nombreDeRangsDit(phrase, 3), nombreDeRangsDit(phrase, 5)]).toEqual([true, false]);
    expect([nombreDeRangsDit('les 4 premiers à gauche', 4), nombreDeRangsDit('les 2 de droite', 2)]).toEqual([true, true]);
  });
});
