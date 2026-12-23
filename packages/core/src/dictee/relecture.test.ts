/** T105, relecture — le temps du verbe et le mode de semis arrivent jusqu'à l'écran ; jour nommé et date qui se contredisent. */
import { describe, expect, it } from 'vitest';
import { verifierProposition, type ActionModele, type ActionProposee } from './index.ts';

const FERME = {
  zones: [{ id: 'e1', nom: 'E1' }],
  emplacements: [{ id: 'p1', zoneId: 'e1', code: 'P1' }],
  especes: [{ id: 'tomate', nom: 'Tomate' }],
  varietes: [],
  itineraires: [],
};
/** Un mercredi. */
const MERCREDI = '2027-04-07';

function lire(a: Partial<ActionModele>): ActionProposee {
  const r = verifierProposition({ actions: [{ type: 'planter', espece: 'tomate', zone: 'E1', ...a }] }, FERME, { aujourdhui: MERCREDI, ici: null });
  const p = r.ok ? r.actions[0] : undefined;
  if (p === undefined) throw new Error('rejetée');
  return p;
}
const dates = (a: Partial<ActionModele>) => {
  const p = lire(a);
  return [p.date, p.problemes, p.datesPossibles ?? []];
};

describe('T105 relecture : temps du verbe', () => {
  it('rendu tel que compris ; incertain : nul, jamais « passé »', () => {
    expect(lire({ temps: 'futur', decalageJours: 0 }).temps).toBe('futur');
    expect(lire({ temps: 'passe' }).temps).toBe('passe');
    expect(lire({}).temps).toBeNull();
  });
  it('récolte ou travail à venir : signalé, la date dite n’est pas ramenée dans le passé', () => {
    expect(dates({ type: 'recolter', quantite: 3, temps: 'futur', quand: 'jeudi' })).toEqual(['2027-04-08', ['date_future'], [MERCREDI]]);
  });
});

describe('T105 relecture : semis en place ou en pépinière', () => {
  it('rendu s’il est dit, nul sinon ; autre valeur rejetée', () => {
    expect(lire({ type: 'semer', semis: 'pepiniere' }).semis).toBe('pepiniere');
    expect(lire({ type: 'semer' }).semis).toBeNull();
    expect(verifierProposition({ actions: [{ type: 'semer', semis: 'serre' }] }, FERME, { aujourdhui: MERCREDI, ici: null }).ok).toBe(false);
  });
});

describe('T105 relecture : jour nommé et date qui se contredisent', () => {
  it('« jeudi 9 avril » quand le 9 est un vendredi : signalé, les deux sont proposés', () => {
    expect(dates({ quand: 'jeudi 9 avril', temps: 'futur' })).toEqual(['2027-04-09', ['date_discordante'], ['2027-04-09', '2027-04-08']]);
    expect(dates({ quand: 'vendredi 9 avril', temps: 'futur' })).toEqual(['2027-04-09', [], []]);
  });
  it('« demain jeudi » juste, « demain vendredi » faux', () => {
    expect(dates({ quand: 'demain jeudi', temps: 'futur' })).toEqual(['2027-04-08', [], []]);
    expect(dates({ quand: 'demain vendredi', temps: 'futur' })).toEqual(['2027-04-08', ['date_discordante'], ['2027-04-08', '2027-04-09']]);
  });
  it('décalage et jour nommé donnés ensemble : d’accord, il départage ; sinon signalé', () => {
    expect(dates({ quand: 'jeudi', decalageJours: 1 })).toEqual(['2027-04-08', [], []]);
    expect(dates({ quand: 'vendredi', decalageJours: 1, temps: 'futur' })).toEqual(['2027-04-08', ['date_discordante'], ['2027-04-08', '2027-04-09']]);
  });
});

describe('T105 contre-relecture : expressions courantes', () => {
  it.each<[string, 'passe' | 'futur' | null, string]>([
    ['ce matin', 'passe', '2027-04-07'],
    ['cet après-midi', 'futur', '2027-04-07'],
    ['dans 15 jours', 'futur', '2027-04-21'],
    ['dans quinze jours', 'futur', '2027-04-21'],
    ['dans trois semaines', 'futur', '2027-04-28'],
    ['il y a trois jours', 'passe', '2027-04-04'],
    ['jeudi en huit', 'futur', '2027-04-15'],
    ['premier mars', 'passe', '2027-03-01'],
    ['le 3', 'passe', '2027-04-03'],
    ['le 3', 'futur', '2027-05-03'],
  ])('« %s » (%s) : %s', (quand, temps, date) => {
    expect(dates({ quand, temps })).toEqual([date, [], []]);
  });

  it('« le 3 » sans temps : les deux sont proposés', () => {
    expect(dates({ quand: 'le 3' })).toEqual(['2027-04-03', ['date_ambigue'], ['2027-04-03', '2027-05-03']]);
  });

  it('imprécis : le jour est demandé, jamais lundi d’office', () => {
    expect(dates({ quand: 'ce week-end', temps: 'futur' }).slice(1)).toEqual([['date_incomprise'], ['2027-04-10', '2027-04-11']]);
    expect(dates({ quand: 'ce week-end', temps: 'passe' }).slice(1)).toEqual([['date_incomprise'], ['2027-04-03', '2027-04-04']]);
    expect(dates({ quand: 'début avril', temps: 'futur' })[1]).toEqual(['date_incomprise']);
    const semaine = ['2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03', '2027-04-04'];
    expect(dates({ quand: 'la semaine dernière', temps: 'passe' }).slice(1)).toEqual([['date_incomprise'], semaine]);
    expect(dates({ quand: 'semaine 13', temps: 'passe' }).slice(1)).toEqual([['date_incomprise'], semaine]);
    expect(dates({ quand: 'jeudi de la semaine dernière', temps: 'passe' })).toEqual(['2027-04-01', [], []]);
  });
});
