// @vitest-environment happy-dom
/**
 * T183c, relecture — ce qui se demande a toujours sa réponse à l'écran, et l'écart annoncé en est un.
 * Ferme : ./test/ferme-plantations.ts, aujourd'hui 2026-09-30.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { verifierProposition } from '@planif/core/dictee';
import { attendre, bouton, texte, toucher } from '../serie/test/outils.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { dicter, type Mots } from './test/ferme-perennes.ts';
import { bancPlantations, fermePlantations, T } from './test/ferme-plantations.ts';
import { TablePlantations } from './test/table-plantations.ts';

const bancs: BancDicter[] = [];
afterEach(() => {
  for (const b of bancs.splice(0)) b.fermer();
});
async function dire(phrase: string, ...modele: readonly Mots[]): Promise<BancDicter> {
  const b = await bancPlantations();
  bancs.push(b);
  await dicter(b, phrase, modele, fermePlantations());
  return b;
}
const salades = (planches: readonly string[] | null, plus: Mots = {}): Mots => ({ type: 'planter', espece: 'salade', zone: 'Jardin', planches, temps: 'passe', ...plus });
const tomates = (planches: readonly string[] | null, plus: Mots = {}): Mots => ({ type: 'planter', espece: 'tomate', zone: 'E1', planches, temps: 'passe', ...plus });
const ecrites = (b: BancDicter) =>
  b.b.base
    .lireDirect<{ code: string; date: string; ancre: string }>('SELECT e.code AS code, s.ancre_date AS date, s.ancre_type AS ancre FROM occupation o JOIN serie s ON s.id = o.serie_id JOIN emplacement e ON e.id = o.emplacement_id WHERE s.id <> ? AND s.supprime_le IS NULL AND s.cree_le > ? ORDER BY 1', [T.choux, '2026-01-01'])
    .map((l) => `${l.ancre} ${l.code} ${l.date}`);
const problemes = (b: BancDicter): string => b.ligne().dataset.problemes ?? '';
const ouis = (b: BancDicter): readonly string[] => [...b.ligne().querySelectorAll('button')].map((x) => texte(x)).filter((t) => t.startsWith('Oui : '));

describe('corrigé ou hésité : les deux se proposent, aucun n’est choisi', () => {
  it.each([
    ['planté des tomates en E1 planche 3. Non, planche 4.', 'P3', 'P4'],
    ['planté des tomates en E1 planche 3, non, planche 4', 'P3', 'P4'],
    ['planté 40 tomates en E1 planche 3. Non, planche 4.', 'P3', 'P4'],
    ['planté des tomates en E1 planche 1, euh, planche 2', 'P1', 'P2'],
  ])('« %s »', async (phrase, refuse, bon) => {
    const b = await dire(phrase, tomates([bon.slice(1)]));
    expect(b.bloque()).toBe(true);
    expect(ouis(b).map((t) => /P\d/.exec(t)?.[0])).toEqual([refuse, bon]);
    await toucher(bouton(new RegExp(`^Oui : .*${bon}`), b.ligne()));
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(ecrites(b)).toEqual([`plantation ${bon} ${JOUR}`]);
  });
  it.each(['planté des tomates en E1 planche 3. Non.', 'planté des tomates en E1 planche 3. Non, pas là.', 'planté des tomates en E1 planche 3. Euh, planche 4 il me semble.'])('« %s » : jamais le seul choix refusé', async (phrase) => {
    const b = await dire(phrase, tomates(['3']));
    expect(b.bloque()).toBe(true);
    expect(ouis(b)).toEqual([]);
    expect(b.ligne().querySelectorAll('input').length).toBeGreaterThan(0);
  });
});

describe('en godets : en pépinière ou en place ?', () => {
  it('« En place » écrit la plantation', async () => {
    const b = await dire('repiqué des salades en godets à la serre 1', { type: 'planter', espece: 'salade', zone: 'Serre 1', temps: 'passe' });
    expect(b.bloque()).toBe(true);
    expect(texte(b.ligne())).toMatch(/en pépinière ou en place/i);
    await toucher(bouton(/^Oui : Salade, S-01, planté en place/, b.ligne()));
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(ecrites(b)).toEqual([`plantation S-01 ${JOUR}`]);
  });
  it('« En pépinière » écrit un semis en pépinière', async () => {
    const b = await dire('repiqué des salades en godets à la serre 1', { type: 'planter', espece: 'salade', zone: 'Serre 1', temps: 'passe' });
    await toucher(bouton(/^Oui : Salade, S-01, semé en pépinière/, b.ligne()));
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(ecrites(b).map((x) => x.split(' ')[0])).toEqual(['semis']);
  });
});

describe('« C’est fait ? »', () => {
  it.each([
    ['planté des salades au jardin planche 2, il faudrait que je le fasse'],
    ['planté des salades au jardin planche 2. Il faut le faire'],
    ['les salades plantées au jardin planche 2'],
  ])('« %s »', async (phrase) => {
    const b = await dire(phrase, salades(['2']));
    expect(problemes(b)).toBe('fait_a_preciser');
    expect(texte(b.ligne())).toContain('J-02');
    await toucher(bouton('C’est fait', b.ligne()));
    expect(b.bloque()).toBe(false);
  });
});

describe('une autre année : le jour se demande', () => {
  it.each([
    ['planté des tomates en E1 planche 3 en 2025', null],
    ['planté des tomates en E1 planche 3 le 15 septembre en 2025', '2025-09-15'],
  ])('« %s »', async (phrase, propose) => {
    const b = await dire(phrase, tomates(['3']));
    expect(problemes(b)).toBe('date_ambigue');
    expect(texte(b.ligne())).toContain('P3');
    if (propose !== null) expect(texte(b.ligne())).toContain('15 sept. 2025');
    // Jamais une impasse : aujourd'hui aussi se touche.
    await toucher(bouton(/2026$/, b.ligne()));
    expect(b.bloque()).toBe(false);
  });
});

describe('la zone ouverte', () => {
  const ouvrir = async (phrase: string, ici: { readonly id: string; readonly nom: string }): Promise<BancDicter> => {
    const b = await bancPlantations();
    bancs.push(b);
    const r = verifierProposition({ actions: [{ type: 'planter', espece: 'salade', temps: 'passe' }] }, fermePlantations(), { aujourdhui: JOUR, ici: ici.id });
    b.reponse = r.ok ? { ok: true, actions: r.actions } : { ok: true, actions: [] };
    await b.monter(ici);
    await b.dicter(phrase);
    await attendre(() => b.lignes().length > 0, 'proposition');
    return b;
  };
  it('« planté des salades », Ici : Jardin : toute la zone, et c’est dit', async () => {
    const b = await ouvrir('planté des salades', { id: T.jardin, nom: 'Jardin' });
    expect(b.bloque()).toBe(false);
    expect(texte(b.ligne())).toContain('Toute la zone Jardin : 4 planches, 120 m.');
  });
  it('Ici : J-02 : une planche, rien à annoncer', async () => {
    const b = await ouvrir('planté des salades', { id: T.j[1], nom: 'J-02' });
    expect(b.bloque()).toBe(false);
    expect(texte(b.ligne())).not.toContain('Toute la zone');
  });
});

describe('« compris autre chose » : seulement si c’est autre chose', () => {
  let t: TablePlantations;
  beforeAll(async () => {
    t = await TablePlantations.creer();
  });
  afterAll(() => {
    t.b.fermer();
  });
  const haricots: Mots = { type: 'planter', espece: 'haricot', zone: 'Serre 1', temps: 'passe' };
  it.each<[string, string, Mots]>([
    ['un haricot se sème en place, planté ou semé', 'planté des haricots à la serre 1', { ...haricots, type: 'semer' }],
    ['l’inverse', 'semé des haricots à la serre 1', haricots],
    ['la serre qui contient E1', 'planté des tomates en E1 planche 3', tomates(['3'], { zone: 'Serre à légumes E' })],
    ['la serre qui contient E1, en court', 'planté des tomates en E1 planche 3', tomates(['3'], { zone: 'serre E' })],
  ])('%s : rien d’annoncé', (_nom, phrase, modele) => {
    const { ecrit, annonces } = t.lire(phrase, [modele]);
    expect(ecrit).toHaveLength(1);
    expect(annonces).toEqual([]);
  });
  it('une autre serre reste annoncée', () => {
    expect(t.lire('planté des tomates en E1 planche 3', [tomates(null, { zone: 'Serre 1' })]).annonces.join()).toContain('compris autre chose');
  });
  it('une tomate semée au lieu de plantée reste annoncée', () => {
    expect(t.lire('planté des tomates en E1 planche 3', [tomates(['3'], { type: 'semer' })]).annonces.join()).toContain('un semis');
  });
  it('le même geste rendu deux fois : gardé une fois, jamais « pas dit, pas gardé »', () => {
    const { ecrit, annonces } = t.lire('planté des tomates en E1 planche 3', [tomates(['3']), tomates(['3'])]);
    expect(ecrit).toEqual([`plantation Tomate P3 fait ${JOUR}`]);
    expect(annonces.join()).not.toContain('pas dit');
    expect(annonces.join()).toContain('deux fois');
  });
});
