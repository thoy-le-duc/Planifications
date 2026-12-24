/** T154 — la dictée d'un arrachage : ce que les tests d'acceptation ne disent pas. Rien de dit ne disparaît. */
import { describe, expect, it } from 'vitest';
import { sansArrachage, verifierProposition, type ActionModele, type FermeDictee } from './index.ts';

const rang = (i: number, especes: readonly string[], varietes: readonly string[] = []) => ({ id: `R${String(i)}`, zoneId: 'z', code: `R${String(i)}`, rang: true, surPlan: { x: i, y: 0, capDeg: 0 }, occupee: especes.length > 0, especesEnPlace: especes, varietesEnPlace: varietes });
/** R1 à R3 : asperges Argenteuil ; R4 à R6 : asperges sans variété ; R7 : kiwi ; R8 : libre. */
const FERME: FermeDictee = {
  zones: [{ id: 'z', nom: 'Champ' }],
  emplacements: [...[1, 2, 3].map((i) => rang(i, ['asp'], ['arg'])), ...[4, 5, 6].map((i) => rang(i, ['asp'])), rang(7, ['kiwi']), rang(8, [])],
  especes: [{ id: 'asp', nom: 'Asperge', perenne: true }, { id: 'kiwi', nom: 'Kiwi', perenne: true }],
  varietes: [{ id: 'arg', especeId: 'asp', nom: 'Argenteuil' }],
  itineraires: [],
};
function dire(actions: readonly Partial<ActionModele>[], ici: string | null = null) {
  const r = verifierProposition({ actions: actions.map((a) => ({ type: 'arracher', espece: 'asperge', temps: 'passe', ...a })) }, FERME, { aujourdhui: '2026-12-24', ici });
  if (!r.ok) throw new Error(r.erreur);
  return r.actions;
}
const vu = (l: ReturnType<typeof dire>) => l.map((a) => [a.emplacementIds, a.problemes]);

describe('T154 dictée : arracher, suites', () => {
  it('« les 2 de gauche hier, le reste aujourd’hui » : le reste des asperges, pas du champ', () => {
    expect(vu(dire([{ cote: 'gauche', nombre: 2, decalageJours: -1 }, { reste: true }]))).toEqual([[['R1', 'R2'], []], [['R3', 'R4', 'R5', 'R6'], []]]);
  });
  it('la variété dite compte ; « 200 plants » sans dire où n’est pas toute la plantation', () => {
    expect(vu(dire([{ variete: 'Argenteuil' }]))).toEqual([[['R1', 'R2', 'R3'], []]]);
    expect(vu(dire([{ quantite: 200, unite: 'piece' }]))).toEqual([[[], ['planche_ambigue']]]);
    expect(vu(dire([{ quantite: 7, nombre: 7 }]))).toEqual([[[], ['planche_ambigue']]]);
  });
  it('rangs nommés dont un sans asperges : signalé, et nommé ; un nombre qui ne va pas avec la liste est rendu', () => {
    const [a] = dire([{ rangs: [6, 7] }]);
    expect([a?.emplacementIds, a?.problemes, a?.planchesEnCause]).toEqual([['R6'], ['rien_a_arracher'], ['R7']]);
    expect(dire([{ rangs: [1, 2], nombre: 3 }])[0]).toMatchObject({ emplacementIds: ['R1', 'R2'], problemes: [], nombreDit: 3 });
    expect(dire([{ rangs: [1, 2], nombre: 2 }])[0]?.nombreDit).toBeUndefined();
  });
  it('« Dicter ici » : cette planche seulement, ou sa zone pour un groupe', () => {
    expect(vu(dire([{}], 'R4'))).toEqual([[['R4'], []]]);
    expect(vu(dire([{ cote: 'droite', nombre: 1 }], 'R1'))).toEqual([[['R6'], []]]);
    expect(vu(dire([{}], 'R8'))).toEqual([[[], ['rien_a_arracher']]]);
  });
  it('culture pas comprise : le groupe est gardé pour l’écran', () => {
    expect(dire([{ espece: 'asperches', zone: 'Champ', cote: 'gauche', nombre: 2 }])[0]).toMatchObject({ problemes: ['espece_inconnue'], groupe: { zoneId: 'z', planches: { sorte: 'cote', cote: 'gauche', nombre: 2 } } });
  });
  it('téléphone d’avant : une ligne « fait » sans rien à écrire ; les autres actions ne changent pas', () => {
    const l = dire([{ nombre: 1, cote: 'gauche' }, { type: 'fait', espece: null, zone: 'Champ', tache: 'désherbage' }]);
    const [a, b] = sansArrachage(l);
    expect(a).toMatchObject({ type: 'fait', especeId: null, emplacementIds: [], tache: 'arrachage', problemes: ['culture_manquante', 'emplacement_manquant'] });
    expect(b).toBe(l[1]);
  });
});
