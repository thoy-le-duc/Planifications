// @vitest-environment happy-dom
/** T178 — l'historique d'une récolte sans campagne : non reconnue, elle s'annule encore ; deux variétés, l'espèce seule ; ses planches. */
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

async function perenne(especeId: string, du: string, au: string | null, varieteId: string | null = null): Promise<void> {
  const id = uuid(++numero);
  await inserer('plantation', { id, ferme_id: FERME, espece_id: especeId, variete_id: varieteId, date_plantation: du, precision_date: 'jour', date_arrachage: au, ...HORO });
  await inserer('occupation', { id: uuid(++numero), ferme_id: FERME, emplacement_id: PLANCHE, serie_id: null, plantation_id: id, longueur_m: 30, prevu_du: du, prevu_au: '9999-12-31', reel_du: du, reel_au: au, ...HORO });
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

describe('T178 : historique', () => {
  it('culture non reconnue : elle est bien là, « Annuler » et « Changer la date » restent', async () => {
    await perenne(A.asperge, '2019-03-01', null);
    await perenne(FRAISE, '2020-03-01', null);
    const vue = await historique('2026-09-29');
    expect(vue.culture).toBe('Culture non reconnue');
    expect(vue.retiree).toBe(false);
    expect(vue.nom).toContain('culture non reconnue');
  });

  it('deux variétés de la même espèce ce jour-là : l’espèce seule', async () => {
    for (const [i, nom] of ['Argenteuil', 'Grolim'].entries()) {
      await inserer('variete', { id: uuid(0xa001 + i), ferme_id: FERME, espece_id: A.asperge, nom, ...HORO });
      await perenne(A.asperge, '2019-03-01', null, uuid(0xa001 + i));
    }
    expect((await historique('2026-09-29')).culture).toBe('Asperge');
  });

  it('arrachée : sa variété et la planche récoltée', async () => {
    await inserer('variete', { id: uuid(0xa001), ferme_id: FERME, espece_id: A.asperge, nom: 'Argenteuil', ...HORO });
    await perenne(A.asperge, '2019-03-01', '2026-09-28', uuid(0xa001));
    const vue = await historique('2026-09-26');
    expect(vue.culture).toBe('Asperge Argenteuil');
    expect(vue.quand).toContain('A-01');
  });
});
