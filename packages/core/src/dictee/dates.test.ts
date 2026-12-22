/** T105 — le jour dicté (« jeudi », « lundi prochain », « semaine 15 ») : la date est calculée ici, jamais par le modèle. */
import { describe, expect, it } from 'vitest';
import { verifierProposition, type ActionModele } from './index.ts';

const FERME = {
  zones: [{ id: 'e1', nom: 'E1' }],
  emplacements: [{ id: 'p1', zoneId: 'e1', code: 'P1' }],
  especes: [{ id: 'tomate', nom: 'Tomate' }],
  varietes: [],
  itineraires: [],
};
/** Un mercredi (semaine 14 de 2027). */
const MERCREDI = '2027-04-07';

function lire(a: Partial<ActionModele>, aujourdhui = MERCREDI): [string, readonly string[], readonly string[]] {
  const r = verifierProposition({ actions: [{ type: 'planter', espece: 'tomate', zone: 'E1', ...a }] }, FERME, { aujourdhui, ici: null });
  const p = r.ok ? r.actions[0] : undefined;
  if (p === undefined) throw new Error('rejetée');
  return [p.date, p.problemes, p.datesPossibles ?? []];
}

describe('T105 : jour nommé', () => {
  it('« j’ai planté jeudi » : le jeudi passé ; « je plante jeudi » : le prochain', () => {
    expect(lire({ quand: 'jeudi', temps: 'passe' })).toEqual(['2027-04-01', [], []]);
    expect(lire({ quand: 'Jeudi', temps: 'futur' })).toEqual(['2027-04-08', [], []]);
  });
  it('« jeudi » sans temps : les deux sont proposés, rien n’est choisi', () => {
    expect(lire({ quand: 'jeudi' })).toEqual(['2027-04-01', ['date_ambigue'], ['2027-04-01', '2027-04-08']]);
  });
  it('« lundi prochain » : certain ; « vendredi prochain » dit un mercredi : cette semaine ou la suivante', () => {
    expect(lire({ quand: 'lundi prochain' })).toEqual(['2027-04-12', [], []]);
    expect(lire({ quand: 'vendredi prochain', temps: 'futur' })).toEqual(['2027-04-09', ['date_ambigue'], ['2027-04-09', '2027-04-16']]);
  });
  it('le jour même : aujourd’hui ou à une semaine d’ici', () => {
    expect(lire({ quand: 'mercredi', temps: 'futur' })).toEqual([MERCREDI, ['date_ambigue'], [MERCREDI, '2027-04-14']]);
  });
  it('une récolte ou un travail fait est toujours passé', () => {
    expect(lire({ type: 'recolter', quantite: 3, unite: 'kg', quand: 'jeudi' })).toEqual(['2027-04-01', [], []]);
    expect(lire({ type: 'fait', tache: 'désherbage', decalageJours: 2 })).toEqual(['2027-04-09', ['date_future'], [MERCREDI]]);
  });
});

describe('T105 : semaine et date dictées', () => {
  it('« semaine 15 » : son lundi, même sans temps ; « jeudi de la semaine 15 »', () => {
    expect(lire({ quand: 'semaine 15' })).toEqual(['2027-04-12', [], []]);
    expect(lire({ quand: 'jeudi de la semaine 15', temps: 'futur' })).toEqual(['2027-04-15', [], []]);
    expect(lire({ quand: 'la semaine prochaine', temps: 'futur' })).toEqual(['2027-04-12', [], []]);
  });
  it('la semaine en cours : aujourd’hui, pas le lundi passé', () => {
    expect(lire({ quand: 'semaine 14', temps: 'futur' })).toEqual([MERCREDI, [], []]);
    expect(lire({ quand: 'cette semaine', temps: 'futur' })).toEqual([MERCREDI, [], []]);
  });
  it('semaine déjà passée pour une plantation à venir : signalée, l’an prochain proposé d’abord', () => {
    expect(lire({ quand: 'semaine 10', temps: 'futur' })).toEqual(['2027-03-08', ['date_passee'], ['2028-03-06', '2027-03-08']]);
  });
  it('passage d’année : « semaine 2 » dite en décembre', () => {
    expect(lire({ quand: 'semaine 2', temps: 'futur' }, '2026-12-22')).toEqual(['2027-01-11', [], []]);
    expect(lire({ quand: 'semaine 51', temps: 'passe' }, '2027-01-05')).toEqual(['2026-12-14', [], []]);
  });
  it('« le 12 avril », avec ou sans année ; semaine 53 absente et mots inconnus : date à donner', () => {
    expect(lire({ quand: 'le 12 avril', temps: 'futur' })).toEqual(['2027-04-12', [], []]);
    expect(lire({ quand: '1er mai 2028' })).toEqual(['2028-05-01', [], []]);
    for (const quand of ['semaine 60', 'à la saint-glinglin', 'le 31 février']) expect(lire({ quand })).toEqual([MERCREDI, ['date_incomprise'], [MERCREDI]]);
  });
  it('« hier », « demain matin »', () => {
    expect(lire({ quand: 'hier' })[0]).toBe('2027-04-06');
    expect(lire({ quand: 'demain matin' })[0]).toBe('2027-04-08');
  });
  it('« hier » pour une plantation à venir : signalé', () => {
    expect(lire({ decalageJours: -1, temps: 'futur' })).toEqual(['2027-04-06', ['date_passee'], [MERCREDI]]);
  });
  it('à venir sans jour dit : à donner, jamais « planté aujourd’hui »', () => {
    expect(lire({ temps: 'futur' })).toEqual([MERCREDI, ['date_incomprise'], [MERCREDI]]);
    expect(lire({ temps: 'futur', decalageJours: 0 })).toEqual([MERCREDI, [], []]);
  });
  it('un temps inconnu du schéma est rejeté', () => {
    const brut = { actions: [{ type: 'planter', temps: 'peut-être' }] };
    expect(verifierProposition(brut, FERME, { aujourdhui: MERCREDI, ici: null })).toEqual({ ok: false, erreur: 'hors_schema' });
  });
});

describe('T105 : noms de la ferme', () => {
  it('deux zones du même nom : aucune n’est choisie ; pluriel et espaces tolérés', () => {
    const double = { ...FERME, zones: [...FERME.zones, { id: 'autre', nom: 'e1' }] };
    const r = verifierProposition({ actions: [{ type: 'planter', espece: 'Tomates', zone: 'E1' }] }, double, { aujourdhui: MERCREDI, ici: null });
    expect(r.ok && r.actions[0]).toMatchObject({ especeId: 'tomate', emplacementIds: [], problemes: ['planche_ambigue'] });
    const ok = verifierProposition({ actions: [{ type: 'planter', espece: 'Tomates', zone: 'E 1' }] }, FERME, { aujourdhui: MERCREDI, ici: null });
    expect(ok.ok && ok.actions[0]?.emplacementIds).toEqual(['p1']);
  });
});

describe('T105 : « Tomate » de la ferme et de la bibliothèque commune', () => {
  const double = {
    ...FERME,
    especes: [{ id: 'mienne', nom: 'Tomate' }, { id: 'commune', nom: 'Tomate' }],
    varietes: [{ id: 'coeur', especeId: 'mienne', nom: 'Cœur de pigeon' }, { id: 'marmande', especeId: 'commune', nom: 'Marmande' }],
  };
  const lue = (a: Partial<ActionModele>, itineraires: { especeId: string; varieteId: null; rangsParPlanche: number }[] = []) => {
    const r = verifierProposition({ actions: [{ type: 'planter', zone: 'E1', ...a }] }, { ...double, itineraires }, { aujourdhui: MERCREDI, ici: null });
    const p = r.ok ? r.actions[0] : undefined;
    return [p?.especeId, p?.varieteId, p?.problemes];
  };
  it('celle de la ferme d’abord, celle qui a un itinéraire avant tout, et la variété emmène son espèce', () => {
    expect(lue({ espece: 'tomate' })).toEqual(['mienne', null, []]);
    expect(lue({ espece: 'tomate' }, [{ especeId: 'commune', varieteId: null, rangsParPlanche: 1 }])).toEqual(['commune', null, []]);
    expect(lue({ espece: 'tomate', variete: 'marmande' })).toEqual(['commune', 'marmande', []]);
    expect(lue({ espece: 'tomate', variete: 'inconnue' })).toEqual(['mienne', null, ['variete_inconnue']]);
  });
});
