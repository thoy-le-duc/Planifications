/**
 * T161 (relecture) — une récolte notée au pavé sur une pérenne sans campagne (ni série ni campagne,
 * ses planches seules) compte dans « combien d'asperges cette semaine ? », à la voix comme par MCP
 * (mêmes outils du cœur). Ambiguë ou sans planche : la réponse le dit, jamais « aucune récolte ».
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { EMPLACEMENT, ecrireFermeDuJour, ESPECE, FERME, UTILISATEUR, VARIETE } from '../aujourdhui/test/ferme-du-jour.ts';
import { repondre } from './repondre.ts';

const AUJOURDHUI = '2026-07-15';
const C = '2026-01-01T08:00:00.000Z';
const id = (n: number) => `0192f0c1-6162-7000-8000-${n.toString(16).padStart(12, '0')}`;

let base: BaseMemoire;
let porte: PorteDonnees;

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l));
  });
}

async function recolte(n: number, planches: readonly string[]): Promise<void> {
  await inserer('evenement', { id: id(n), ferme_id: FERME, type: 'recolte', date: '2026-07-14', horodatage: '2026-07-14T07:00:00.000Z', auteur_id: UTILISATEUR, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ quantite: 30, unite: 'kg', categorie: null }), cree_le: C });
}

/** Une pérenne sans campagne sur la planche PC-P01 (la carotte de la ferme du jour n'est qu'une série). */
async function perenne(n: number, especeId: string): Promise<void> {
  await inserer('plantation', { id: id(n), ferme_id: FERME, espece_id: especeId, variete_id: null, date_plantation: '2019-03-01', nombre_plants: 40, date_arrachage: null, cree_le: C, modifie_le: C });
  await inserer('occupation', { id: id(n + 1), ferme_id: FERME, emplacement_id: EMPLACEMENT.pcp01, serie_id: null, plantation_id: id(n), evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2019-03-01', prevu_au: '9999-12-31', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });
}

beforeEach(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  await perenne(0x10, ESPECE.asperge);
});
afterEach(() => {
  base.fermer();
});

const demander = async (args: Record<string, string>) => {
  const r = await repondre(porte, FERME, { outil: 'total_recolte', args }, { aujourdhui: AUJOURDHUI, synchro: { aJour: true, le: null } });
  return [r.phrase, ...r.detail].join(' | ').replace(/\s+/g, ' ');
};

describe('total des récoltes d’une pérenne sans campagne', () => {
  it('30 kg d’asperges notés au pavé comptent', async () => {
    await recolte(0x20, [EMPLACEMENT.pcp01]);
    const r = await demander({ culture: 'asperges', quand: 'cette semaine' });
    expect(r).toContain('30 kg');
    expect(r).not.toContain('aucune récolte');
    expect(r).not.toContain('sans culture reconnue');
  });

  it('deux espèces sur la planche : dit « sans culture reconnue », jamais « aucune »', async () => {
    await perenne(0x30, ESPECE.fraise);
    await recolte(0x20, [EMPLACEMENT.pcp01]);
    const r = await demander({ culture: 'asperges', quand: 'cette semaine' });
    expect(r).toMatch(/30 kg notés sans culture reconnue/);
    expect(r).not.toContain('aucune récolte');
  });

  it('sans planche : de même', async () => {
    await recolte(0x20, []);
    const r = await demander({ culture: 'asperges', quand: 'cette semaine' });
    expect(r).toMatch(/30 kg notés sans culture reconnue/);
    expect(r).not.toContain('aucune récolte');
  });
});

describe('fraises : arrachage du jour, variétés mêlées', () => {
  /** Une plantation de fraises d'une variété sur PC-P02. */
  async function fraises(n: number, variete: string, arrachage: string | null): Promise<void> {
    await inserer('plantation', { id: id(n), ferme_id: FERME, espece_id: ESPECE.fraise, variete_id: variete, date_plantation: '2024-03-01', nombre_plants: 40, date_arrachage: arrachage, cree_le: C, modifie_le: C });
    await inserer('occupation', { id: id(n + 1), ferme_id: FERME, emplacement_id: EMPLACEMENT.pcp02, serie_id: null, plantation_id: id(n), evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2024-03-01', prevu_au: arrachage ?? '9999-12-31', reel_du: null, reel_au: arrachage, cree_le: C, modifie_le: C });
  }

  it('récoltées le matin, arrachées le jour même : comptées', async () => {
    await fraises(0x40, VARIETE.maraDesBois, '2026-07-14');
    await recolte(0x20, [EMPLACEMENT.pcp02]);
    const r = await demander({ culture: 'Mara des bois', quand: 'cette semaine' });
    expect(r).toContain('30 kg');
    expect(r).not.toContain('reconnue');
  });

  it('deux variétés sur la planche : « combien de Mara des bois » dit les fraises sans variété reconnue, jamais « aucune »', async () => {
    const gariguette = id(0x50);
    await inserer('variete', { id: gariguette, ferme_id: FERME, espece_id: ESPECE.fraise, nom: 'Gariguette', fournisseur: null, poids_mille_graines_g: 1, taux_germination: 90, cree_le: C, modifie_le: C });
    await fraises(0x40, VARIETE.maraDesBois, null);
    await fraises(0x44, gariguette, null);
    await recolte(0x20, [EMPLACEMENT.pcp02]);
    const r = await demander({ culture: 'Mara des bois', quand: 'cette semaine' });
    expect(r).toMatch(/30 kg de Fraise notés sans variété reconnue/);
    expect(r).not.toContain('aucune récolte');
  });
});

describe('« je peux récolter ? » : traitée sous l’ancienne campagne, sans planche', () => {
  it('les kiwis restent interdits avec la nouvelle campagne', async () => {
    const [espece, plantation, ancienne, nouvelle, produit] = [id(0x60), id(0x61), id(0x62), id(0x63), id(0x64)];
    await inserer('espece', { id: espece, ferme_id: FERME, famille_id: null, nom: 'Kiwi', categorie: 'petit_fruit', perenne: 1, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, cree_le: C, modifie_le: C });
    await inserer('plantation', { id: plantation, ferme_id: FERME, espece_id: espece, variete_id: null, date_plantation: '2019-03-01', nombre_plants: 40, date_arrachage: null, cree_le: C, modifie_le: C });
    await inserer('campagne', { id: ancienne, ferme_id: FERME, plantation_id: plantation, annee: 2025, debut_recolte_prevu: '2025-10-01', fin_recolte_prevue: '2025-11-30', rendement_prevu: null, cree_le: C, modifie_le: C });
    await inserer('campagne', { id: nouvelle, ferme_id: FERME, plantation_id: plantation, annee: 2026, debut_recolte_prevu: '2026-07-01', fin_recolte_prevue: '2026-08-30', rendement_prevu: null, cree_le: C, modifie_le: C });
    await inserer('produit_phyto', { id: produit, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: '9300417', substance_active: 'cuivre', delai_avant_recolte_jours: 21, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
    await inserer('evenement', { id: id(0x65), ferme_id: FERME, type: 'traitement', date: '2026-07-10', horodatage: '2026-07-10T07:00:00.000Z', auteur_id: UTILISATEUR, source: 'tap', serie_id: null, campagne_id: ancienne, emplacement_ids: '[]', note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ produitPhytoId: produit, recolteAutoriseeLe: '2026-07-31' }), cree_le: C });
    const r = await repondre(porte, FERME, { outil: 'recolte_possible', args: { culture: 'kiwis' } }, { aujourdhui: AUJOURDHUI, synchro: { aJour: true, le: null } });
    expect([r.phrase, ...r.detail].join(' | ')).toMatch(/interdite.*31/i);
  });
});
