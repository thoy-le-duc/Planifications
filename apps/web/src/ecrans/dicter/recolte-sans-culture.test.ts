/**
 * T161 (relecture) — une récolte notée au pavé sur une pérenne sans campagne (ni série ni campagne,
 * ses planches seules) compte dans « combien d'asperges cette semaine ? », à la voix comme par MCP
 * (mêmes outils du cœur). Ambiguë ou sans planche : la réponse le dit, jamais « aucune récolte ».
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { EMPLACEMENT, ecrireFermeDuJour, ESPECE, FERME, UTILISATEUR } from '../aujourdhui/test/ferme-du-jour.ts';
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
