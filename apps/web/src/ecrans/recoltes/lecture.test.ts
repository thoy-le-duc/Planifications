/**
 * T168 — récolté sur prévu, lu de la base du téléphone : la fiche d'une série et la liste d'une saison.
 * Récoltes en vigueur seulement, unités jamais mélangées, pérennes par année civile.
 * Ferme : la ferme du plan (batavia en 2027 ; fraisiers plantés en 2024 sur T2-P03).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PorteDonnees } from '@planif/sync';
import { EMPLACEMENT, ESPECE, FERME, PARAMETRES, PLANTATION_FRAISE, SERIE_LAITUE } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { lireRecolteSerie, lireRecoltesSaison } from './lecture.ts';

const S2027 = { debut: '2027-01-01', fin: '2027-12-31' };
let b: Banc;
let n = 0;

const rendement = async (r: unknown): Promise<void> => {
  await b.base.execute('UPDATE serie SET parametres = ? WHERE id = ?', [JSON.stringify({ ...PARAMETRES.bataviaPrintemps, rendementAttendu: r }), SERIE_LAITUE]);
};

interface Recolte {
  readonly date: string;
  readonly quantite: number;
  readonly unite?: string;
  readonly serie?: string | null;
  readonly planches?: readonly string[];
  readonly remplace?: { readonly id: string; readonly sorte: 'correction' | 'annulation' };
}

async function recolte(r: Recolte): Promise<string> {
  const id = `0192f0c1-1680-7000-8000-${String(++n).padStart(12, '0')}`;
  const quand = `2027-06-01T08:${String(n).padStart(2, '0')}:00.000Z`;
  await b.base.execute(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, note, photos, remplace_sorte, remplace_evenement_id, detail, cree_le, origine_id)
     VALUES (?, ?, 'recolte', ?, ?, NULL, 'tactile', ?, NULL, ?, NULL, '[]', ?, ?, ?, ?, NULL)`,
    [id, FERME, r.date, quand, r.serie === undefined ? SERIE_LAITUE : r.serie, JSON.stringify(r.planches ?? []), r.remplace?.sorte ?? null, r.remplace?.id ?? null, JSON.stringify({ quantite: r.quantite, unite: r.unite ?? 'kg' }), quand],
  );
  return id;
}

beforeEach(async () => {
  b = await creerBanc();
});
afterEach(() => {
  b.base.fermer();
});

const culture = async (especeId: string, saison = S2027) => (await lireRecoltesSaison(b.porte, FERME, saison)).cultures.find((c) => c.cle === especeId);

describe('T168 : la fiche d’une série', () => {
  it('récolté sur prévu : 3 kg/m sur 30 m, 100 kg notés ; l’annulée ne compte pas', async () => {
    await rendement({ par: 'metre', quantite: 3, unite: 'kg' });
    await recolte({ date: '2027-05-25', quantite: 100 });
    const erreur = await recolte({ date: '2027-05-26', quantite: 800 });
    await recolte({ date: '2027-05-26', quantite: 800, remplace: { id: erreur, sorte: 'annulation' } });
    expect((await lireRecolteSerie(b.porte, FERME, SERIE_LAITUE)).lignes).toEqual(['100 kg sur environ 90 kg']);
  });

  it('rendement absent : le récolté, et « à renseigner » ; une autre unité reste à part', async () => {
    await recolte({ date: '2027-05-25', quantite: 40, unite: 'piece' });
    const r = await lireRecolteSerie(b.porte, FERME, SERIE_LAITUE);
    expect(r.lignes).toEqual(['40 pièces']);
    expect(r.sansRendement).toBe(true);
  });
});

describe('T168 : la liste d’une saison', () => {
  it('par culture : récolté sur prévu, la récolte hors période laissée, la date corrigée suivie', async () => {
    await rendement({ par: 'metre', quantite: 3, unite: 'kg' });
    await recolte({ date: '2027-05-25', quantite: 100 });
    await recolte({ date: '2026-05-25', quantite: 7 });
    const deplacee = await recolte({ date: '2027-06-01', quantite: 50 });
    await recolte({ date: '2026-12-31', quantite: 50, remplace: { id: deplacee, sorte: 'correction' } });
    expect(await culture(ESPECE.batavia)).toMatchObject({ nom: 'Batavia', lignes: ['100 kg sur environ 90 kg'], sansRendement: 0 });
  });

  it('rendement absent : la culture le dit', async () => {
    await recolte({ date: '2027-05-25', quantite: 40 });
    expect(await culture(ESPECE.batavia)).toMatchObject({ lignes: ['40 kg'], sansRendement: 1 });
  });

  it('pérenne sans campagne : retrouvée par ses planches, comptée par année civile', async () => {
    const planches = [EMPLACEMENT.t2p03];
    await recolte({ date: '2027-05-10', quantite: 30, unite: 'barquette', serie: null, planches });
    await recolte({ date: '2026-05-10', quantite: 99, unite: 'barquette', serie: null, planches });
    expect((await culture(ESPECE.fraise))?.lignes).toEqual(['30 barquettes']);
    expect((await culture(ESPECE.fraise, { debut: '2026-01-01', fin: '2026-12-31' }))?.lignes).toEqual(['99 barquettes']);
  });

  it('pérenne avec un rendement réglé : 0,5 kg × 200 plants attendus', async () => {
    await b.base.execute(
      `INSERT INTO itineraire (id, ferme_id, espece_id, variete_id, nom, mode, parametres, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, NULL, 'Fraise', 'plant_achete', ?, '2027-01-01', '2027-01-01', NULL)`,
      ['0192f0c1-1680-7000-8000-0000000000aa', FERME, ESPECE.fraise, JSON.stringify({ mode: 'plant_achete', rendementAttendu: { par: 'plant', quantite: 0.5, unite: 'kg' } })],
    );
    expect(await culture(ESPECE.fraise)).toMatchObject({ lignes: ['rien de noté sur environ 100 kg'], sansRendement: 0 });
    expect(PLANTATION_FRAISE).toBeDefined();
  });

  it('planches qui ne disent pas la culture : comptée à part, jamais en silence', async () => {
    await recolte({ date: '2027-05-10', quantite: 5, serie: null, planches: [EMPLACEMENT.c2p01] });
    const bilan = await lireRecoltesSaison(b.porte, FERME, S2027);
    expect(bilan.douteuses).toBe(1);
    expect(bilan.cultures.flatMap((c) => c.lignes).join(' ')).not.toContain('5 kg');
  });

  it('ne lit jamais tout le journal : chaque lecture des événements est bornée', async () => {
    const lues: string[] = [];
    const espion = { ...b.porte, lire: (sql: string, p?: readonly unknown[]) => (lues.push(sql), b.porte.lire(sql, p)) } as unknown as PorteDonnees;
    await recolte({ date: '2027-05-25', quantite: 1 });
    await lireRecoltesSaison(espion, FERME, S2027);
    const journal = lues.filter((s) => s.includes('FROM evenement'));
    expect(journal.length).toBeGreaterThan(0);
    for (const s of journal) expect(s).toMatch(/date BETWEEN \? AND \?|remplace_evenement_id IN|serie_id = \?/);
  });
});

describe('T168 : relecture', () => {
  it('« Jamais plantée » : hors du prévu, ses récoltes notées comptées', async () => {
    await rendement({ par: 'metre', quantite: 3, unite: 'kg' });
    await b.base.execute("UPDATE serie SET statut = 'abandonnee' WHERE id = ?", [SERIE_LAITUE]);
    expect((await culture(ESPECE.batavia))?.lignes ?? []).toEqual([]);
    await recolte({ date: '2027-05-25', quantite: 5 });
    expect(await culture(ESPECE.batavia)).toMatchObject({ lignes: ['5 kg'], sansRendement: 0 });
    expect((await lireRecolteSerie(b.porte, FERME, SERIE_LAITUE)).lignes).toEqual(['5 kg']);
  });

  it('saison à cheval : la pérenne est attendue une année, les récoltes de l’autre année dites à part', async () => {
    await b.base.execute(
      `INSERT INTO itineraire (id, ferme_id, espece_id, variete_id, nom, mode, parametres, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, NULL, 'Fraise', 'plant_achete', ?, '2027-01-01', '2027-01-01', NULL)`,
      ['0192f0c1-1680-7000-8000-0000000000aa', FERME, ESPECE.fraise, JSON.stringify({ mode: 'plant_achete', perenne: { anneesAvantPremiereRecolte: 1, periodeRecolteAnnuelle: { semaineDebut: 18, semaineFin: 28 }, rendementParPlantParAn: { par: 'plant', quantite: 0.5, unite: 'kg' } } })],
    );
    const planches = [EMPLACEMENT.t2p03];
    await recolte({ date: '2026-10-15', quantite: 7, serie: null, planches });
    await recolte({ date: '2027-05-10', quantite: 30, serie: null, planches });
    expect((await culture(ESPECE.fraise, { debut: '2026-10-01', fin: '2027-09-30' }))?.lignes).toEqual(['30 kg sur environ 100 kg', '7 kg récoltés en 2026']);
  });

  it('chaque culture dit sa famille, pour son dessin', async () => {
    await recolte({ date: '2027-05-25', quantite: 5 });
    expect(await culture(ESPECE.batavia)).toMatchObject({ famille: 'Astéracées' });
  });
});
