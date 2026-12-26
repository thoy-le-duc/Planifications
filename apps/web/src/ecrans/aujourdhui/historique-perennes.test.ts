// @vitest-environment happy-dom
/**
 * Tests d'acceptation T178 (critique), point 3 : l'historique nomme une récolte sans série ni campagne par la
 * pérenne en place sur ses planches LE JOUR DE LA RÉCOLTE, pas aujourd'hui. Ambigu (deux espèces ce
 * jour-là) : « culture non reconnue », jamais un nom au hasard.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { calculerJournee, lireJournee } from './calculs.ts';
import { vuesHistorique, type SaisieVue } from './vues.ts';

const JOUR = '2026-09-30';
const uuid = (n: number): string => `0192f0c1-0178-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FRAISE = uuid(0xf001);
const PLANCHE = A.rangs[0] ?? '';
const HORO = { cree_le: CREE_LE, modifie_le: CREE_LE };

let b: Banc;
let numero = 0;

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await b.base.writeTransaction((tx) => tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l)));
}

async function perenne(especeId: string, du: string, au: string | null, fermeId: string = FERME): Promise<void> {
  const id = uuid(++numero);
  await inserer('plantation', { id, ferme_id: fermeId, espece_id: especeId, variete_id: null, date_plantation: du, precision_date: 'jour', date_arrachage: au, ...HORO });
  await inserer('occupation', { id: uuid(++numero), ferme_id: fermeId, emplacement_id: PLANCHE, serie_id: null, plantation_id: id, longueur_m: 30, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au, ...HORO });
}

async function historique(date: string): Promise<SaisieVue> {
  const id = uuid(++numero);
  const horodatage = `${date}T07:00:00.000Z`;
  await inserer('evenement', { id, ferme_id: FERME, type: 'recolte', date, horodatage, auteur_id: UTILISATEUR, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify([PLANCHE]), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: '{"quantite":12,"unite":"kg","categorie":null}', cree_le: horodatage });
  const journee = calculerJournee(await lireJournee(b.porte, FERME, JOUR, new Date('2026-09-30T08:00:00Z')), JOUR);
  const vue = vuesHistorique(journee.historique, JOUR).find((v) => v.id === id);
  if (vue === undefined) throw new Error('récolte absente de l’historique');
  return vue;
}

beforeEach(async () => {
  b = await creerBanc();
  await ajouterAsperges(b.base);
  await inserer('espece', { id: FRAISE, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Fraise', categorie: 'fruit', perenne: 1, unite_recolte: 'kg', ...HORO });
});
afterEach(() => {
  b.base.fermer();
});

describe('T178 point 3 : la culture lue à la date de la récolte', () => {
  it('arrachée depuis : la récolte garde son nom, pas « Culture retirée »', async () => {
    await perenne(A.asperge, '2019-03-01', '2026-09-28');
    expect((await historique('2026-09-26')).culture).toBe('Asperge');
  });

  it('le jour de l’arrachage, sans rien de replanté : encore son nom', async () => {
    await perenne(A.asperge, '2019-03-01', '2026-09-28');
    expect((await historique('2026-09-28')).culture).toBe('Asperge');
  });

  it('arrachée puis replantée d’une autre espèce : le nom d’alors, pas celui d’aujourd’hui', async () => {
    await perenne(A.asperge, '2019-03-01', '2026-09-27');
    await perenne(FRAISE, '2026-09-28', null);
    expect((await historique('2026-09-26')).culture).toBe('Asperge');
  });

  it('après la replantation : la nouvelle espèce', async () => {
    await perenne(A.asperge, '2019-03-01', '2026-09-27');
    await perenne(FRAISE, '2026-09-28', null);
    expect((await historique('2026-09-29')).culture).toBe('Fraise');
  });

  it('arrachage et replantation le jour même de la récolte : ambigu, dit comme tel', async () => {
    await perenne(A.asperge, '2019-03-01', '2026-09-28');
    await perenne(FRAISE, '2026-09-28', null);
    expect((await historique('2026-09-28')).culture).toMatch(/^culture non reconnue$/i);
  });

  it('deux pérennes ce jour-là sur la planche : ambigu, dit comme tel', async () => {
    await perenne(A.asperge, '2019-03-01', null);
    await perenne(FRAISE, '2020-03-01', null);
    expect((await historique('2026-09-29')).culture).toMatch(/^culture non reconnue$/i);
  });

  it('la pérenne d’une autre ferme sur la même planche ne nomme jamais', async () => {
    await perenne(FRAISE, '2019-03-01', null, uuid(0xfe01));
    expect((await historique('2026-09-29')).culture).not.toMatch(/fraise|asperge/i);
  });
});
