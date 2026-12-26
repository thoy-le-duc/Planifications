/** T178 — `recoltesDePlantation`, `parPlanche` et `saisonsCueillies` : ce que les tests du serveur et du téléphone ne disent pas seuls. */
import { describe, expect, it } from 'vitest';
import { JOURS_SAISON_OUVERTE, saisonsCueillies } from '../croissance/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import { parPlanche, recoltesDePlantation } from '../outils/perenne-de-recolte.ts';

const d = (s: string) => s as DateCalendaire;
const occupation = (plantation: string, espece: string, du: string, au: string | null, planche = 'a') => ({ plantation_id: plantation, espece_id: espece, emplacement_id: planche, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au });
const recolte = (date: string, ...planches: string[]) => ({ id: `r-${date}`, date, emplacement_ids: JSON.stringify(planches.length === 0 ? ['a'] : planches) });
const asperge = occupation('p', 'asperge', '2019-01-01', null);
const fraise = occupation('q', 'fraise', '2015-01-01', '2020-06-01');

describe('recoltesDePlantation', () => {
  const r = recolte('2020-05-10');
  it('plus personne ce jour-là : perdue ; une voisine : gardée, à son nom ; hors du geste : ni l’un ni l’autre', () => {
    expect(recoltesDePlantation([r], [asperge], [])).toEqual({ perdues: [{ id: r.id, date: r.date, especeId: null }], gardees: [] });
    expect(recoltesDePlantation([r, recolte('2018-05-10'), recolte('2020-05-11', 'z')], [asperge], [fraise])).toEqual({ perdues: [], gardees: [{ id: r.id, date: r.date, especeId: 'fraise' }] });
  });
  it('deux voisines possibles : gardée, sans deviner laquelle', () => {
    expect(recoltesDePlantation([r], [asperge], [fraise, occupation('k', 'kiwi', '2015-01-01', null)]).gardees).toEqual([{ id: r.id, date: r.date, especeId: null }]);
  });
  it('chaque planche découverte compte ; celle qui n’avait déjà personne ne bloque pas', () => {
    const surDeux = recolte('2020-05-10', 'a', 'b');
    expect(recoltesDePlantation([surDeux], [asperge, { ...asperge, emplacement_id: 'b' }], [fraise]).perdues).toHaveLength(1);
    expect(recoltesDePlantation([surDeux], [asperge], [fraise]).perdues).toEqual([]);
  });
  it('un arrachage avancé avant la récolte la perd ; toujours là ce jour-là, rien ne change', () => {
    expect(recoltesDePlantation([r], [asperge], [{ ...asperge, reel_au: '2020-05-09' }]).perdues).toHaveLength(1);
    expect(recoltesDePlantation([r], [asperge], [{ ...asperge, reel_au: '2020-05-10' }, fraise])).toEqual({ perdues: [], gardees: [] });
  });
});

it('parPlanche : sans doublon, casse ignorée', () => {
  const lire = parPlanche([asperge, fraise, { ...asperge, emplacement_id: 'B' }]);
  expect(lire(['A', 'a'])).toEqual([asperge, fraise]);
  expect(lire(['b', 'z'])).toHaveLength(1);
});

describe('saisonsCueillies', () => {
  it('ouverte le lundi de la première récolte, prolongée par chacune, fermée 14 jours après la dernière', () => {
    expect(JOURS_SAISON_OUVERTE).toBe(14);
    expect(saisonsCueillies([d('2027-06-29'), d('2027-06-15')])).toEqual([{ debut: '2027-06-14', fin: '2027-07-13', cueillettes: ['2027-06-15', '2027-06-29'] }]);
  });
  it('plus de 14 jours sans récolte : une autre saison ; aucune récolte : aucune', () => {
    expect(saisonsCueillies([d('2027-04-01'), d('2027-09-01')]).map((s) => [s.debut, s.fin])).toEqual([['2027-03-29', '2027-04-15'], ['2027-08-30', '2027-09-15']]);
    expect(saisonsCueillies([])).toEqual([]);
  });
});
