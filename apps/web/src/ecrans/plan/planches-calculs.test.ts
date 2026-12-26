/**
 * T164 — les calculs de l'écran Planches refait, sur des lignes écrites à la main : les trois tons d'une barre
 * (pépinière, pousse, récolte) et son dessin, les mètres libres de la semaine par zone (la règle de place libre du cœur,
 * T143), les cultures en retard.
 *
 * Saison 2026 : semaine 1 le lundi 2025-12-29 (jour 0). « Aujourd'hui » : mercredi 2026-05-06, semaine du lundi 4 mai.
 */
import { describe, expect, it } from 'vitest';
import { construirePlan, type DonneesPlan, type LigneEmplacementPlan, type LigneLocale } from './calculs.ts';
import { metresLibres, retards } from './dessin.ts';

const AUJOURDHUI = '2026-05-06';
const saison = { id: 's', nom: '2026', debut: '2026-01-01', fin: '2026-12-31' };
const horo = { cree_le: '2026-01-01T00:00:00.000Z', supprime_le: null };

const emplacement = (id: string, code: string, extra: LigneLocale = {}): LigneLocale => ({ id, ferme_id: 'f', zone_id: 'z', code, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2022-01-01', actif_au: null, ...horo, ...extra });
const occupation = (id: string, emplacementId: string, serieId: string, du: string, au: string, extra: LigneLocale = {}): LigneLocale => ({ id, ferme_id: 'f', emplacement_id: emplacementId, serie_id: serieId, plantation_id: null, evenement_id: null, longueur_m: 10, nombre_places: null, position_m: 0, prevu_du: du, prevu_au: au, reel_du: null, reel_au: null, ...horo, ...extra });
const serie = (id: string, semis: string | null, recolte: string | null): LigneLocale => ({ id, espece_id: 'tomate', variete_id: null, statut: 'prevue', prevu_semis_pepiniere: semis, prevu_debut_recolte: recolte });

function donnees(extra: Partial<DonneesPlan> = {}): DonneesPlan {
  return {
    zone: [{ id: 'z', nom: 'Tunnel 1', zone_parente_id: null }],
    emplacement: [emplacement('p1', 'P1'), emplacement('p2', 'P2'), emplacement('p3', 'P3')],
    occupation: [],
    serie: [],
    plantation: [],
    espece: [{ id: 'tomate', nom: 'Tomate', famille_id: 'sol' }],
    variete: [],
    famille: [{ id: 'sol', nom: 'Solanacées' }],
    ...extra,
  };
}

const planches = (d: DonneesPlan): LigneEmplacementPlan[] => construirePlan(d, { saison, aujourdhui: AUJOURDHUI }).lignes.filter((l): l is LigneEmplacementPlan => l.sorte === 'emplacement');

describe('T164 : les trois tons d’une barre', () => {
  it('semis en pépinière, plantation, première récolte, dernier jour : des jours depuis le début de la saison', () => {
    // Semis 2026-03-02 (jour 63), plantation 2026-04-13 (jour 105), récolte 2026-06-22 (jour 175), fin 2026-09-28 (273).
    const [p1] = planches(donnees({ occupation: [occupation('o', 'p1', 's1', '2026-04-13', '2026-09-28')], serie: [serie('s1', '2026-03-02', '2026-06-22')] }));
    const b = p1?.barres[0];
    expect([b?.semisJour, b?.debutJour, b?.recolteJour, b?.finJour]).toEqual([63, 105, 175, 273]);
    expect(b?.dessin).toBe('tomate');
  });

  it('plantée avec une semaine de retard : la récolte glisse d’autant, le semis reste à sa date', () => {
    const o = occupation('o', 'p1', 's1', '2026-04-13', '2026-09-28', { reel_du: '2026-04-20' });
    const [p1] = planches(donnees({ occupation: [o], serie: [serie('s1', '2026-03-02', '2026-06-22')] }));
    expect([p1?.barres[0]?.semisJour, p1?.barres[0]?.debutJour, p1?.barres[0]?.recolteJour]).toEqual([63, 112, 182]);
  });

  it('semis direct, ou dates inconnues : ni pépinière ni plateau de récolte', () => {
    const [p1] = planches(donnees({ occupation: [occupation('o', 'p1', 's1', '2026-04-13', '2026-09-28')], serie: [serie('s1', null, null)] }));
    expect(p1?.barres[0]?.semisJour).toBeUndefined();
    expect(p1?.barres[0]?.recolteJour).toBeUndefined();
  });

  it('commencée avant la saison : la récolte déjà en cours part du bord', () => {
    const [p1] = planches(donnees({ occupation: [occupation('o', 'p1', 's1', '2025-09-01', '2026-04-20')], serie: [serie('s1', '2025-08-01', '2025-11-01')] }));
    expect([p1?.barres[0]?.debutJour, p1?.barres[0]?.recolteJour, p1?.barres[0]?.semisJour]).toEqual([0, 0, undefined]);
  });
});

describe('T164 : mètres libres de la semaine, par zone', () => {
  it('place libre du lundi au dimanche de la semaine courante, sur toutes les planches de la zone', () => {
    // P1 : 10 m pris cette semaine ; P2 : 10 m pris à partir du dimanche 10 (compte) ; P3 : rien avant le lundi 11.
    const d = donnees({
      occupation: [occupation('a', 'p1', 's1', '2026-04-13', '2026-09-28'), occupation('b', 'p2', 's1', '2026-05-10', '2026-09-28'), occupation('c', 'p3', 's1', '2026-05-11', '2026-09-28')],
      serie: [serie('s1', null, null)],
    });
    expect(planches(d).map((l) => l.libreCm)).toEqual([2000, 2000, 3000]);
    expect(metresLibres(construirePlan(d, { saison, aujourdhui: AUJOURDHUI }).lignes).get('z')).toEqual({ libreM: 70, totalM: 90 });
  });

  it('gouttières seules : rien n’est dit en mètres ; hors saison : rien non plus (jamais un faux zéro)', () => {
    const gouttieres = donnees({ emplacement: [emplacement('p1', 'G1', { sorte: 'gouttiere', nombre_pains: 30 })] });
    expect(metresLibres(construirePlan(gouttieres, { saison, aujourdhui: AUJOURDHUI }).lignes).size).toBe(0);
    expect(metresLibres(construirePlan(donnees(), { saison, aujourdhui: '2028-01-01' }).lignes).size).toBe(0);
  });
});

describe('T164 : les cultures en retard', () => {
  it('prévues dont la date est passée, la plus ancienne d’abord', () => {
    const d = donnees({
      occupation: [occupation('a', 'p1', 's1', '2026-05-01', '2026-09-28'), occupation('b', 'p2', 's1', '2026-04-13', '2026-09-28'), occupation('c', 'p3', 's1', '2026-05-06', '2026-09-28')],
      serie: [serie('s1', null, null)],
    });
    expect(retards(construirePlan(d, { saison, aujourdhui: AUJOURDHUI }).lignes, AUJOURDHUI).map((r) => [r.ligne.code, r.barre.occupationId])).toEqual([
      ['P2', 'b'],
      ['P1', 'a'],
    ]);
  });
});
