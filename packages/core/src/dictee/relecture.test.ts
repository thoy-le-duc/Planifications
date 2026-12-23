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
