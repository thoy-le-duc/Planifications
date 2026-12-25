/** T157 — `datesARanger` : ce que la porte et le serveur écrivent dans `reel_du` et `reel_au`. Le reste du contrat se joue contre eux (apps/api, apps/web). */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import type { Id } from '../domaine/index.ts';
import { arrachageDePlanche, datesARanger, type OccupationARanger, type SaisieDeCulture } from './occupations-reelles.ts';

const occ = (planche: string, o: Partial<OccupationARanger> = {}): OccupationARanger => ({ id: `o-${planche}` as Id<'Occupation'>, fermeId: 'f' as Id<'Ferme'>, emplacementId: planche as Id<'Emplacement'>, occupant: { sorte: 'serie', serieId: 's' as Id<'Serie'> }, prevuDu: '2027-04-05' as DateCalendaire, supprimeLe: null, ...o });
let n = 0;
const saisie = (etape: SaisieDeCulture['etape'], date: string, planches: readonly string[] = ['p1'], s: Partial<SaisieDeCulture> = {}): SaisieDeCulture => ({ id: `e${String(++n)}`, fermeId: 'f', serieId: 's', type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: `2027-07-01T08:00:${String(n % 60).padStart(2, '0')}Z`, emplacementIds: planches, remplaceSorte: null, remplaceEvenementId: null, ...s });
const range = (journal: readonly SaisieDeCulture[], o = occ('p1')) => {
  const r = datesARanger([o], journal).get(o.id);
  return r === undefined ? 'intacte' : [r.du, r.au];
};

describe('T157 : dates à ranger', () => {
  it('récoltes seules : la date prévue, ou la première récolte si plus tôt ; jamais une date plus tardive', () => {
    expect(range([saisie(null, '2027-05-20')])).toEqual(['2027-04-05', null]);
    expect(range([saisie(null, '2027-05-20'), saisie(null, '2027-04-02')])).toEqual(['2027-04-02', null]);
  });
  it('série sans saisie, pépinière seule, pérenne, supprimée, autre ferme : intacte', () => {
    const arrachage = saisie('arrachage', '2027-05-18');
    expect(range([])).toBe('intacte');
    expect(range([saisie('semis_pepiniere', '2027-03-01')])).toBe('intacte');
    expect(range([arrachage], occ('p1', { occupant: { sorte: 'plantation', plantationId: 's' as Id<'Plantation'> } }))).toBe('intacte');
    expect(range([arrachage], occ('p1', { supprimeLe: 1 }))).toBe('intacte');
    expect(range([{ ...arrachage, fermeId: 'voisine' }])).toBe('intacte');
  });
  it('doute levé par un second arrachage, noté après la récolte', () => {
    const journal = [saisie('arrachage', '2027-05-18'), saisie(null, '2027-05-24')];
    expect(range(journal)).toEqual(['2027-04-05', null]);
    expect(arrachageDePlanche(occ('p1'), journal)).toMatchObject({ date: '2027-05-18', doute: true });
    expect(range([...journal, saisie('arrachage', '2027-05-28')])).toEqual(['2027-04-05', '2027-05-28']);
  });
  it('pourquoi la planche reste occupée : arrachage d’avant la plantation, ou sans planche ; rien pour l’autre planche', () => {
    const pose = saisie('plantation', '2027-04-10', ['p1', 'p2']);
    expect(arrachageDePlanche(occ('p1'), [pose, saisie('arrachage', '2027-04-02')])).toMatchObject({ date: '2027-04-02', doute: true });
    expect(arrachageDePlanche(occ('p1'), [pose, saisie('arrachage', '2027-05-18', [])])).toEqual({ id: null, date: null, doute: true });
    expect(arrachageDePlanche(occ('p2'), [pose, saisie('arrachage', '2027-05-18')])).toEqual({ id: null, date: null, doute: false });
  });
});
