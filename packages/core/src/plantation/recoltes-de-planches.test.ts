/** T178 — `recoltesDePlantation` et `saisonsCueillies` : ce que les tests du serveur et du téléphone ne disent pas seuls. */
import { describe, expect, it } from 'vitest';
import { JOURS_SAISON_OUVERTE, saisonsCueillies } from '../croissance/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import { recoltesDePlantation } from '../outils/perenne-de-recolte.ts';
import { recoltesNotees } from './index.ts';

const d = (s: string) => s as DateCalendaire;
const occupation = (plantation: string, espece: string, du: string, au: string | null, planche = 'a') => ({ plantation_id: plantation, espece_id: espece, emplacement_id: planche, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au });
const P = { id: 'p', espece_id: 'asperge', date_plantation: '2019-01-01', precision_date: 'annee' };
const recolte = (date: string, planche = 'a') => ({ id: `r-${date}`, date, emplacement_ids: JSON.stringify([planche]) });

describe('recoltesDePlantation', () => {
  it('ses planches portent déjà la date corrigée : sa date d’avant fait foi', () => {
    expect(recoltesDePlantation(P, [recolte('2020-04-10')], [occupation('p', 'asperge', '2021-01-01', null)])).toEqual([{ id: 'r-2020-04-10', date: '2020-04-10', partagee: false, planteeAuPlusTard: '2020-04-10' }]);
  });
  it('plantée au jour près : une récolte de la même année compte', () => {
    const exacte = { ...P, date_plantation: '2019-03-01', precision_date: 'jour' };
    const lues = recoltesDePlantation(exacte, [recolte('2019-02-28'), recolte('2019-04-10')], [occupation('p', 'asperge', '2019-03-01', null)]);
    expect(lues.map((r) => r.date)).toEqual(['2019-04-10']);
    expect(recoltesNotees(lues, '2019-04-11')).toEqual(['2019-04-10']);
    expect(recoltesNotees(lues, '2019-04-10')).toEqual([]);
  });
  it('deux plantations de la même année qui se suivent : la récolte ne quitte que la seconde', () => {
    const occupations = [occupation('p', 'asperge', '2019-01-01', '2019-06-01'), occupation('q', 'fraise', '2019-01-01', null)];
    const de = (id: string, espece: string) => recoltesDePlantation({ ...P, id, espece_id: espece }, [recolte('2019-04-10')], occupations);
    expect(recoltesNotees(de('p', 'asperge'), '2020-01-01')).toEqual(['2019-04-10']);
    expect(recoltesNotees(de('q', 'fraise'), '2020-01-01')).toEqual([]);
  });
  it('la même espèce à côté n’est pas un doute', () => {
    expect(recoltesDePlantation(P, [recolte('2020-04-10')], [occupation('p', 'asperge', '2019-01-01', null), occupation('q', 'asperge', '2019-01-01', null)])[0]?.partagee).toBe(false);
  });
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
