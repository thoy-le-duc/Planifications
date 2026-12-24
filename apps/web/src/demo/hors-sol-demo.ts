/**
 * T152 — l'itinéraire « Fraise hors-sol en gouttière » de la bibliothèque commune (migration 0038), que toute
 * vraie ferme reçoit et que les jeux de test n'ont pas : la démo propose alors, comme l'appli, 12 plants par pain.
 */
import type { Ligne } from './fusion.ts';

const PARAMETRES = {
  mode: 'plant_achete',
  periodeUsage: { semaineDebut: 2, semaineFin: 10 },
  typeAbri: 'hors_sol',
  dureeAvantRecolteJours: 65,
  fenetreRecolteJours: 75,
  margeSecurite: 5,
  rendementAttendu: { par: 'plant', quantite: 0.5, unite: 'kg' },
  perenne: null,
  travauxPrevus: [],
  densite: { facon: 'contenants', trousParContenant: 12 },
};

export function ajouterItineraireHorsSol(tables: Map<string, Ligne[]>): Map<string, Ligne[]> {
  const fraise = tables.get('espece')?.find((e) => e.nom === 'Fraise');
  if (fraise === undefined) return tables;
  const itineraire: Ligne = {
    id: '0192f0c1-1520-7000-8000-000000000001',
    ferme_id: null,
    espece_id: fraise.id ?? null,
    variete_id: null,
    nom: 'Fraise hors-sol en gouttière',
    mode: 'plant_achete',
    parametres: JSON.stringify(PARAMETRES),
    cree_le: fraise.cree_le ?? null,
    modifie_le: fraise.modifie_le ?? null,
    supprime_le: null,
  };
  return new Map(tables).set('itineraire', [...(tables.get('itineraire') ?? []), itineraire]);
}
