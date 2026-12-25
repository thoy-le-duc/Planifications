/**
 * T144 (relecture critique) — ce que la série garde d'un nombre de plants : `parametres.plantsNotes`
 * { nombre (dit ; null : les planches ont changé depuis), sansPlace, rangs?, ecartementCm?, plantsParPain? }.
 * Une clé en plus de l'instantané : ni migration, ni refus d'un serveur ou d'un téléphone d'avant.
 */
import { describe, expect, it } from 'vitest';
import { validerSerie } from '../saisies/serie.ts';
import { avecDensiteNotee, lirePlantsNotes, noterPlants, reporterPlantsNotes } from './plants-notes.ts';

const VOLEE = { mode: 'semis_direct', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, densite: { facon: 'volee', largeurSemeeCm: 75, doseGParM2: 2 } };
const NOTES = { nombre: 300, sansPlace: 20, rangs: 2, ecartementCm: 50 };

describe('T144 : les plants gardés avec la série', () => {
  it('notés puis relus ; le reste de l’instantané ne bouge pas ; la série reste valide', () => {
    const texte = noterPlants(JSON.stringify(VOLEE), NOTES);
    expect(JSON.parse(texte)).toEqual({ ...VOLEE, plantsNotes: NOTES });
    expect(lirePlantsNotes(JSON.parse(texte))).toEqual(NOTES);
    const id = (n: number) => `0192f0c1-1212-7000-8000-${String(n).padStart(12, '0')}`;
    const r = validerSerie({ id: id(1), ferme_id: id(2), saison_id: id(3), espece_id: id(4), variete_id: null, itineraire_id: id(5), parametres: texte, ancre_type: 'plantation', ancre_date: '2027-05-03', prevu_semis_pepiniere: null, prevu_mise_en_place: '2027-05-03', prevu_debut_recolte: '2027-07-02', prevu_fin_recolte: '2027-09-10', longueur_m: 70, nombre_plants: null, statut: 'prevue', rotation_acceptee: null, supprime_le: null });
    expect(r.ok, r.ok ? '' : r.erreur.message).toBe(true);
  });

  it('absents ou illisibles : null ; notes effacées : la clé part', () => {
    for (const p of [null, {}, { plantsNotes: 'x' }, { plantsNotes: { nombre: -3, sansPlace: 0 } }]) expect(lirePlantsNotes(p)).toBeNull();
    expect(noterPlants(noterPlants(JSON.stringify(VOLEE), NOTES), null)).toBe(JSON.stringify(VOLEE));
  });

  it('un itinéraire appliqué aux séries à venir garde leurs plants', () => {
    const avant = noterPlants(JSON.stringify(VOLEE), NOTES);
    expect(JSON.parse(reporterPlantsNotes(JSON.stringify({ ...VOLEE, margeSecurite: 5 }), avant))).toEqual({ ...VOLEE, margeSecurite: 5, plantsNotes: NOTES });
    expect(reporterPlantsNotes(JSON.stringify(VOLEE), JSON.stringify(VOLEE))).toBe(JSON.stringify(VOLEE));
  });

  it('la densité tapée complète celle de l’itinéraire, sans toucher un semis à la volée ni ce qu’il dit déjà', () => {
    const plant = { mode: 'plant_achete', densite: { facon: 'ecartement', rangsParPlanche: 3 }, plantsNotes: { nombre: 300, sansPlace: 0, ecartementCm: 40 } };
    expect(avecDensiteNotee(plant)).toMatchObject({ densite: { facon: 'ecartement', rangsParPlanche: 3, ecartementSurRangCm: 40 } });
    const volee = { ...VOLEE, plantsNotes: NOTES };
    expect(avecDensiteNotee(volee)).toBe(volee);
    const pains = { mode: 'plant_achete', densite: { facon: 'contenants' }, plantsNotes: { nombre: 80, sansPlace: 0, plantsParPain: 8 } };
    expect(avecDensiteNotee(pains)).toMatchObject({ densite: { facon: 'contenants', trousParContenant: 8 } });
  });
});
