/**
 * Tests d'acceptation T190 — aucune saison ne couvre aujourd'hui : Planches et la 3D le disent, et disent quelle
 * saison elles montrent. Rien d'écrit en dur : la règle lit les dates des saisons.
 */
import { describe, expect, it } from 'vitest';
import { avisSansSaison, demandeSansPasse } from './sans-saison.ts';
import { saisonParDefaut, type SaisonPlan } from './calculs.ts';

const saison = (nom: string, debut = `${nom}-01-01`, fin = `${nom}-12-31`): SaisonPlan => ({ id: nom, nom, debut, fin });
const avis = (saisons: readonly SaisonPlan[], jour: string) => avisSansSaison(saisons, saisonParDefaut(saisons, jour), jour);

describe('T190 : aucune saison ne couvre aujourd’hui', () => {
  it('dernière saison finie', () => {
    expect(avis([saison('2026')], '2027-01-04')).toEqual({ texte: 'Aucune saison pour 2027. Saison 2026 affichée, terminée le 31 décembre 2026.', finie: true });
  });

  it('plusieurs saisons finies : la plus récente', () => {
    expect(avis([saison('2024'), saison('2026'), saison('2025')], '2028-06-15')?.texte).toBe('Aucune saison pour 2028. Saison 2026 affichée, terminée le 31 décembre 2026.');
  });

  it('trou entre deux saisons de la même année : on ne dit pas « aucune saison pour 2027 »', () => {
    const saisons = [saison('Printemps 2027', '2027-01-01', '2027-05-01'), saison('Automne 2027', '2027-09-01', '2027-12-31')];
    expect(avis(saisons, '2027-06-15')).toEqual({ texte: 'Aucune saison ne couvre aujourd’hui. Saison Printemps 2027 affichée, terminée le 1er mai 2027.', finie: true });
  });

  it('trou d’une année entre deux saisons', () => {
    expect(avis([saison('2026'), saison('2028')], '2027-01-04')?.texte).toBe('Aucune saison pour 2027. Saison 2026 affichée, terminée le 31 décembre 2026.');
  });

  it('seule une saison future : annoncée, pas finie', () => {
    expect(avis([saison('2028')], '2027-01-04')).toEqual({ texte: 'Aucune saison pour 2027. Saison 2028 affichée, qui commence le 1er janvier 2028.', finie: false });
  });

  it('saison en cours, premier et dernier jour compris : rien, même en regardant une ancienne', () => {
    const saisons = [saison('2026'), saison('2027')];
    for (const jour of ['2027-01-01', '2027-06-15', '2027-12-31']) expect(avisSansSaison(saisons, saisons[0] ?? null, jour)).toBeNull();
  });

  it('aucune saison du tout : rien (l’écran garde son message)', () => {
    expect(avisSansSaison([], null, '2027-01-04')).toBeNull();
  });
});

describe('T190, relecture : « Planter » depuis la 3D quand la saison montrée est finie', () => {
  const demande = { emplacementId: 'p', saisonId: '2026', semaine: '2026-W53', quantite: 12, positionM: 3 };
  it('rien de la semaine de l’an passé ne passe au formulaire : ni semaine, ni saison, ni quantité, ni position', () => {
    expect(demandeSansPasse(demande, true)).toEqual({ emplacementId: 'p' });
  });
  it('saison en cours : la demande telle quelle', () => {
    expect(demandeSansPasse(demande, false)).toEqual(demande);
  });
});
