// @vitest-environment happy-dom
/**
 * Tests d'acceptation T178 (critique), point 4 : une pérenne récoltée sans campagne se montre récoltée dans la
 * 3D. Sans campagne, la récolte elle-même dit que la saison est ouverte : puis la règle de T146 (plus de fruit
 * mûr le jour même, ils rougissent en JOURS_POUR_ROUGIR = 4 jours). Vraie lecture du téléphone
 * (`lireCultures`), sur une base en mémoire.
 */
import type { DateCalendaire } from '@planif/core';
import { JOURS_POUR_ROUGIR } from '../../../../../packages/core/src/croissance/cueillette.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { CREE_LE, FAMILLE, FERME } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc } from '../serie/test/outils.ts';
import { cultureAu, lireCultures } from './donnees-plants.ts';
import { plantsDePlanche, type VolumePlant } from './plants.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const uuid = (n: number): string => `0192f0c1-0178-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FRAISE = uuid(0xf001);
const AUTRE_FERME = uuid(0xfe01);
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

const RIEN = { phase: 'aucune', maturite: 0 };

beforeEach(async () => {
  b = await creerBanc();
  await ajouterAsperges(b.base);
  await inserer('espece', { id: FRAISE, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom: 'Fraise', categorie: 'fruit', perenne: 1, unite_recolte: 'kg', ...HORO });
  fraises = await perenne(FRAISE, [P1, P2]);
});
afterEach(() => {
  b.base.fermer();
});

describe('T178 point 4 : la récolte sans campagne se voit', () => {
  it('fraises, le jour même : plus aucun fruit mûr, des verts et des fleurs', async () => {
    await recolte(RECOLTE, P1);
    expect(await fruits(fraises.o1, RECOLTE)).toEqual({ phase: 'fruits-en-formation', maturite: 0, apresCueillette: true });
  });

  it('fraises : le lendemain ils commencent à rougir, quatre jours après ils sont rouges', async () => {
    await recolte(RECOLTE, P1);
    expect(await fruits(fraises.o1, d('2027-06-16'))).toEqual({ phase: 'fruits-en-formation', maturite: 1 / JOURS_POUR_ROUGIR, apresCueillette: true });
    expect(await fruits(fraises.o1, d('2027-06-19'))).toEqual({ phase: 'a-recolter', maturite: 1 });
  });

  it('asperges : récoltées, elles sont à récolter (la balise le dit)', async () => {
    const asperges = await perenne(A.asperge, [A.rangs[2] ?? '']);
    await recolte(RECOLTE, A.rangs[2] ?? '');
    expect((await fruits(asperges.o1, RECOLTE)).phase).toBe('a-recolter');
  });

  it('la planche voisine, non récoltée, ne change pas', async () => {
    const avant = await fruits(fraises.o2, RECOLTE);
    await recolte(RECOLTE, P1);
    expect((await fruits(fraises.o1, RECOLTE)).phase, 'la planche récoltée, elle, change').toBe('fruits-en-formation');
    expect(await fruits(fraises.o2, RECOLTE)).toEqual(avant);
  });

  it('récolte annulée : comme si elle n’existait pas', async () => {
    const id = await recolte(RECOLTE, P1);
    await recolte(RECOLTE, P1, { remplace_sorte: 'annulation', remplace_evenement_id: id, horodatage: '2027-06-15T09:00:00.000Z' });
    expect(await fruits(fraises.o1, RECOLTE)).toEqual(RIEN);
  });

  it('récolte d’une autre ferme, ou d’avant la plantation : rien', async () => {
    await recolte(RECOLTE, P1, { ferme_id: AUTRE_FERME });
    await recolte('2025-02-01', P1);
    expect(await fruits(fraises.o1, RECOLTE)).toEqual(RIEN);
  });

  it('planche partagée avec une autre pérenne ce jour-là : rien n’est deviné', async () => {
    await perenne(A.asperge, [P1]);
    await recolte(RECOLTE, P1);
    expect(await fruits(fraises.o1, RECOLTE)).toEqual(RIEN);
  });
});
