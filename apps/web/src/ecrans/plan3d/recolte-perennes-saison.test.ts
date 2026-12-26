// @vitest-environment happy-dom
/** T178 — décision du chef pour la 3D sans campagne : la récolte ouvre la saison, 14 jours sans récolte la ferment. */
import type { DateCalendaire } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { cultureAu, lireCultures, sansCueillettes } from './donnees-plants.ts';
import { plantsDePlanche, type VolumePlant } from './plants.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const uuid = (n: number): string => `0192f0c1-0178-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FRAISE = uuid(0xf001);
const HORO = { cree_le: CREE_LE, modifie_le: CREE_LE };
const P1 = A.rangs[0] ?? '';
const P2 = A.rangs[1] ?? '';
/** Lundi 14 juin 2027 ; la récolte est notée le mardi 15. */
const LUNDI = d('2027-06-14');
const RECOLTE = d('2027-06-15');

let b: Banc;
let numero = 0;
let fraises = { id: '', o1: '', o2: '' };

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await b.base.writeTransaction((tx) => tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l)));
}

async function perenne(especeId: string, planches: readonly string[], du = '2025-03-01', au: string | null = null) {
  const id = uuid(++numero);
  await inserer('plantation', { id, ferme_id: FERME, espece_id: especeId, variete_id: null, date_plantation: du, precision_date: 'jour', date_arrachage: au, ...HORO });
  const occupations: string[] = [];
  for (const p of planches) {
    const o = uuid(++numero);
    await inserer('occupation', { id: o, ferme_id: FERME, emplacement_id: p, serie_id: null, plantation_id: id, longueur_m: 30, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au, ...HORO });
    occupations.push(o);
  }
  return { id, o1: occupations[0] ?? '', o2: occupations[1] ?? '' };
}

async function recolte(date: string, planche: string, plus: Record<string, string | null> = {}): Promise<string> {
  const id = uuid(++numero);
  const horodatage = `${date}T07:00:00.${String(numero % 1000).padStart(3, '0')}Z`;
  await inserer('evenement', { id, ferme_id: FERME, type: 'recolte', date, horodatage, serie_id: null, campagne_id: null, emplacement_ids: JSON.stringify([planche]), remplace_sorte: null, remplace_evenement_id: null, detail: '{"quantite":5,"unite":"kg"}', ...plus });
  return id;
}

/** Les fruits de cette occupation, semaine du lundi `lundi`, vus le jour `aujourdhui`. */
async function fruits(occupation: string, aujourdhui: DateCalendaire, lundi = LUNDI) {
  const lues = await lireCultures(b.porte, FERME);
  const c = lues.parOccupation.get(occupation);
  if (c === undefined) throw new Error('culture absente');
  const volume: VolumePlant = { id: P1, x: 0, z: 0, longueur: 30, largeur: 0.8, angle: 0, couleur: '#888888' };
  const p = plantsDePlanche({ volume, culture: cultureAu(c, lundi), jour: lundi, horsSol: false, aujourdhui });
  if (p === null) throw new Error('aucun plant');
  return p.recolte;
}

beforeEach(async () => {
  b = await creerBanc();
  await ajouterAsperges(b.base);
  await inserer('espece', { id: FRAISE, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Fraise', categorie: 'fruit', perenne: 1, unite_recolte: 'kg', ...HORO });
  fraises = await perenne(FRAISE, [P1, P2]);
});
afterEach(() => {
  b.base.fermer();
});

/** La phase, semaine après semaine, vue bien plus tard (chaque semaine à son lundi, ou à son dimanche pour la fraise). */
async function phases(occupation: string, lundis: readonly string[]) {
  return Promise.all(lundis.map(async (l) => (await fruits(occupation, d('2027-12-31'), d(l))).phase));
}

describe('T178 : la récolte sans campagne ouvre la saison, 14 jours sans récolte la ferment', () => {
  it('asperges : à récolter jusqu’à 14 jours après la dernière, sans déclin annoncé, puis plus rien', async () => {
    const planche = A.rangs[2] ?? '';
    const { o1 } = await perenne(A.asperge, [planche]);
    await recolte('2027-04-06', planche);
    await recolte('2027-04-20', planche);
    // Dernière récolte le mardi 20 avril : fermée le 4 mai.
    expect(await phases(o1, ['2027-04-05', '2027-04-12', '2027-04-19', '2027-04-26', '2027-05-03', '2027-05-10'])).toEqual(['a-recolter', 'a-recolter', 'a-recolter', 'a-recolter', 'a-recolter', 'aucune']);
  });

  it('fraises : rouges de nouveau 4 jours après, à récolter jusqu’au 13e jour, plus au 14e', async () => {
    await recolte(RECOLTE, P1);
    expect((await fruits(fraises.o1, d('2027-06-28'), d('2027-06-28'))).phase).toBe('a-recolter');
    expect((await fruits(fraises.o1, d('2027-06-29'), d('2027-06-28'))).phase).toBe('aucune');
  });

  it('remontantes : une seconde saison la même année', async () => {
    await recolte(RECOLTE, P1);
    await recolte('2027-09-07', P1);
    expect((await fruits(fraises.o1, d('2027-09-12'), d('2027-09-06'))).phase).toBe('a-recolter');
    expect(await phases(fraises.o1, ['2027-07-19'])).toEqual(['aucune']);
  });

  it('une campagne en cours : la récolte sans campagne la rejoint', async () => {
    await inserer('campagne', { id: uuid(0xca01), ferme_id: FERME, plantation_id: fraises.id, annee: 2027, debut_recolte_prevu: '2027-05-01', fin_recolte_prevue: '2027-08-31', ...HORO });
    await recolte(RECOLTE, P1);
    expect((await fruits(fraises.o1, RECOLTE)).apresCueillette).toBe(true);
    expect((await fruits(fraises.o1, d('2027-07-05'), d('2027-07-05'))).phase).toBe('a-recolter');
  });

  it('« Prévu seul » : la saison ouverte par les récoltes ne se montre pas', async () => {
    await recolte(RECOLTE, P1);
    const c = (await lireCultures(b.porte, FERME)).parOccupation.get(fraises.o1);
    if (c === undefined) throw new Error('culture absente');
    expect(cultureAu(sansCueillettes(c), LUNDI).croissance).toMatchObject({ entree: { campagne: { debutRecolte: null } } });
  });
});
