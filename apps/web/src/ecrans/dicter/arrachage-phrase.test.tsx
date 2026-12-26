// @vitest-environment happy-dom
/**
 * T183 — l'arrachage dicté à l'écran : le rang oublié par l'assistant bloque ; toute la plantation s'annonce avec son
 * nombre de rangs avant « Valider » ; ce qui s'écrit est ce que l'écran Planches écrit, avec le même contrôle T178 et
 * la même annulation ; les plantations d'une autre ferme ne comptent pas. Données fictives.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { preparerArrachages } from '../plantation/ecritures.ts';
import { attendre, bouton, texte, toucher, type Ligne } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { bancPerennes, dicter, fermerTout, P, planter, rangs, recolteNotee, type Mots } from './test/ferme-perennes.ts';
import { A } from './test/ferme-asperges.ts';

afterEach(() => {
  fermerTout();
});

const arracher = (espece: string, plus: Mots = {}): Mots => ({ type: 'arracher', espece, temps: 'passe', ...plus });
const HIER = '2026-09-29';

/** Les plantations et leurs rangs, sans les identifiants tirés au sort : une plantation séparée s'appelle « nouvelle ». */
function etat(b: BancDicter) {
  const connus: readonly string[] = [P.asperges, P.kiwis, P.fraisesSerre, P.fraisesT2, P.autreFerme];
  const nom = (i: unknown): string => (connus.includes(String(i)) ? String(i) : 'nouvelle');
  const lire = (sql: string) => b.b.base.lireDirect<Ligne>(sql);
  return {
    plantations: lire('SELECT * FROM plantation WHERE supprime_le IS NULL')
      .map((p) => JSON.stringify([nom(p.id), p.ferme_id, p.espece_id, p.variete_id, p.date_plantation, p.nombre_plants, p.date_arrachage]))
      .sort(),
    occupations: lire('SELECT * FROM occupation WHERE plantation_id IS NOT NULL AND supprime_le IS NULL')
      .map((o) => JSON.stringify([o.emplacement_id, o.ferme_id, nom(o.plantation_id), o.prevu_du, o.prevu_au, o.reel_du, o.reel_au]))
      .sort(),
    evenements: lire('SELECT id FROM evenement').length,
  };
}
const annoncee = async (b: BancDicter, phrase: string, modele: readonly Mots[]): Promise<string> => {
  await dicter(b, phrase, modele);
  expect(b.bloque(), texte(b.ligne())).toBe(false);
  expect(b.b.transactions()).toBe(0);
  return texte(b.ligne());
};

describe('T183 : un rang dit, oublié par l’assistant', () => {
  it.each<[string, Mots]>([
    ['arraché le rang 1 d’asperges', arracher('asperges')],
    ['arraché le rang 1 d’asperges', arracher('asperges', { zone: 'Asperges' })],
    ['arraché les 3 rangs de droite d’asperges', arracher('asperges')],
  ])('« %s », toute la plantation rendue : bloqué, rien d’écrit', async (phrase, modele) => {
    const b = await bancPerennes();
    await dicter(b, phrase, [modele]);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
  });
});

describe('T183 : toute la plantation s’annonce, avec le nombre de rangs', () => {
  it.each<[string, Mots, number]>([
    ['j’ai arraché les asperges', arracher('asperges'), 8],
    ['on a tout arraché, les kiwis', arracher('kiwis'), 4],
    ['arraché les rangs 1 à 4 de kiwis', arracher('kiwis', { rangs: [1, 2, 3, 4] }), 4],
  ])('« %s »', async (phrase, modele, n) => {
    const b = await bancPerennes();
    const dit = await annoncee(b, phrase, [modele]);
    expect(dit).toMatch(/toute la plantation/i);
    expect(dit).toMatch(new RegExp(`(?<!\\d)${String(n)} rangs`));
  });

  it('une partie seulement : pas d’annonce, et ce qui reste est dit', async () => {
    const b = await bancPerennes();
    const dit = await annoncee(b, 'arraché les 3 rangs de droite d’asperges', [arracher('asperges', { cote: 'droite', nombre: 3 })]);
    expect(dit).not.toMatch(/toute la plantation/i);
    expect(dit).toMatch(/5 autres restent/);
  });

  it('les rangs d’une autre ferme ne comptent pas, et ne bougent pas', async () => {
    const b = await bancPerennes();
    await planter(b, { id: P.autreFerme, espece: A.asperge, planches: rangs(9, 10), plantee: '2019-03-01', ferme: '0192f0c1-0183-7000-8000-0000000000ff' });
    b.b.remiseAZero();
    const autres = () => b.b.base.lireDirect<Ligne>('SELECT reel_au FROM occupation WHERE plantation_id = ?', [P.autreFerme]).map((o) => o.reel_au);
    const dit = await annoncee(b, 'j’ai arraché les asperges', [arracher('asperges')]);
    await b.noter();
    expect(autres()).toEqual([null, null]);
    expect(dit).toMatch(/(?<!\d)8 rangs/);
    expect(dit).not.toMatch(/A-09|A-10/);
  });
});

describe('T183 : l’arrachage dicté est celui de l’écran Planches', () => {
  const droite = arracher('asperges', { cote: 'droite', nombre: 3, decalageJours: -1 });

  it('mêmes plantations, mêmes occupations, aucun événement de plus ; « Annuler » rend tout', async () => {
    const planches = await bancPerennes();
    const changement = await preparerArrachages(planches.b.porte, [{ plantationId: P.asperges, date: HIER, emplacementIds: rangs(6, 8) }]);
    await planches.b.porte.ecrireEnsemble(changement.ordres);

    const b = await bancPerennes();
    const avant = etat(b);
    await dicter(b, 'hier arraché les 3 rangs de droite d’asperges', [droite]);
    await b.noter();
    expect(b.b.transactions()).toBe(1);
    expect(etat(b)).toEqual(etat(planches));
    await toucher(bouton('Annuler', b.conteneur));
    await attendre(() => JSON.stringify(etat(b)) === JSON.stringify(avant), 'annulé');
  });

  it('T178 : une récolte déjà notée après la date, sur un de ces rangs : refusé, rien d’écrit', async () => {
    const b = await bancPerennes();
    await recolteNotee(b, 1, JOUR, rangs(8, 8), 5);
    b.b.remiseAZero();
    await dicter(b, 'hier arraché les 3 rangs de droite d’asperges', [droite]);
    await toucher(b.valider());
    await attendre(() => texte(b.un('message-dictee')) !== '', 'message');
    expect(texte(b.un('message-dictee'))).toMatch(/Rien n’a été enregistré\..*récolte du 30\/09\/2026/);
    expect(b.b.transactions()).toBe(0);
  });
});
