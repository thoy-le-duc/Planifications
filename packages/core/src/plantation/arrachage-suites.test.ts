/** T154 — arracher et corriger : ce que les tests d'acceptation ne disent pas. */
import { describe, expect, it } from 'vitest';
import { arracherPlantation, corrigerPlantation, especesHomonymes } from './index.ts';

const p = { id: 'p', ferme_id: 'f', espece_id: 'e', variete_id: null, date_plantation: '2019-01-01', precision_date: 'annee', nombre_plants: 300, date_arrachage: null, supprime_le: null };
const o = (n: number, d: object = {}) => ({ id: `o${String(n)}`, emplacement_id: `r${String(n)}`, plantation_id: 'p', prevu_du: '2019-01-01', reel_du: '2019-01-01', reel_au: null, supprime_le: null, ...d });

describe('T154 : arracher et corriger, suites', () => {
  it('les 300 plants restent sur l’origine : jamais comptés deux fois', () => {
    const r = arracherPlantation({ plantation: p, occupations: [o(1), o(2)], date: '2026-10-15', emplacementIds: ['r1'] }, () => 'n');
    expect(r.ok && r.nouvelle?.nombre_plants).toBeNull();
  });
  it('une planche déjà arrachée ne s’arrache plus, et la plantation finit avec la dernière', () => {
    const occupations = [o(1, { reel_au: '2026-11-01' }), o(2), o(3, { supprime_le: 'x' })];
    expect(arracherPlantation({ plantation: p, occupations, date: '2026-10-15', emplacementIds: ['r1'] }, () => 'n')).toEqual({ ok: false, erreur: 'planche_inconnue' });
    expect(arracherPlantation({ plantation: p, occupations, date: '2026-10-15' }, () => 'n')).toMatchObject({ ok: true, nouvelle: null, arrachee: { date_arrachage: '2026-11-01' }, occupations: [{ id: 'o2', reel_au: '2026-10-15' }] });
    expect(arracherPlantation({ plantation: { ...p, date_arrachage: '2026-11-01' }, occupations: [o(1, { reel_au: '2026-11-01' })], date: '2026-12-01' }, () => 'n')).toEqual({ ok: false, erreur: 'aucune_planche' });
  });
  it('corriger : reportée à plus tard, plus de début réel ; ramenée au passé, un ; rien sans changement de date', () => {
    const reels = (l: readonly object[], c: Parameters<typeof corrigerPlantation>[1]) => {
      const r = corrigerPlantation({ plantation: p, occupations: l as Record<string, unknown>[] }, c, '2026-12-24');
      return r.ok ? r.occupations.map((x) => x.reel_du) : r.erreur;
    };
    expect(reels([o(1)], { datePlantation: '2027-03-15', precisionDate: 'jour' })).toEqual([null]);
    expect(reels([o(1, { reel_du: null })], { datePlantation: '2026-03-15', precisionDate: 'jour' })).toEqual(['2026-03-15']);
    expect(reels([o(1, { reel_du: null })], { nombrePlants: 5 })).toEqual([null]);
    expect(reels([o(1, { reel_au: '2022-06-01' })], { datePlantation: '2023-01-01', precisionDate: 'annee' })).toBe('apres_arrachage');
  });
  it('même nom, de la ferme ou de la bibliothèque, dans un ordre ou l’autre : la même culture', () => {
    const especes = [{ id: 'bib', nom: 'asperge' }, { id: 'nous', nom: 'Asperges' }, { id: 'k', nom: 'Kiwi' }];
    for (const l of [especes, [...especes].reverse()]) {
      const homonymes = especesHomonymes(l);
      for (const x of ['bib', 'nous']) expect([...homonymes(x)].sort()).toEqual(['bib', 'nous']);
      expect([homonymes('k'), homonymes('inconnue')]).toEqual([['k'], ['inconnue']]);
    }
  });
});
