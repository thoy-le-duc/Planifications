// @vitest-environment happy-dom
/**
 * T143d (relecture) — les phrases de 2 à 4 gestes, dans tous les ordres : chaque mot appartient à un geste, aucune donnée
 * d'une partie n'apparaît dans la ligne d'une autre. Chaque morceau dit ce qu'il écrit, à la main ; le modèle est essayé
 * juste, puis en donnant à chaque ligne, champ par champ, ce qui est dit d'une autre.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BancDicter } from './test/banc.tsx';
import { attend, ecrit, preparerTableTerrain } from './test/table-terrain.ts';
import type { Mots } from './test/table-phrases.ts';

interface Morceau {
  readonly dit: string;
  readonly modele: Mots;
  readonly ecrit: string;
  readonly hier?: true;
}
const P = { temps: 'passe' };
const M: Readonly<Record<string, Morceau>> = {
  recolte: { dit: 'récolté 3 kilos de fraises planche 1 du tunnel 2', modele: { ...P, type: 'recolter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], quantite: 3, unite: 'kg' }, ecrit: 'récolte 3 kg fraises T2-P01' },
  recolteTomates: { dit: 'récolté 5 kilos de tomates en E1', modele: { ...P, type: 'recolter', espece: 'tomate', zone: 'E1', quantite: 5, unite: 'kg' }, ecrit: 'récolte 5 kg tomates P1+P2' },
  traite: { dit: 'traité les tomates de E1 au Success 4, 2 litres hectare, thrips', modele: { ...P, type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips' }, ecrit: 'traitement Success 2 L/ha tomates P1+P2 thrips' },
  traiteHier: { dit: 'traité hier les fraises planche 1 du tunnel 2 à la bouillie bordelaise, 3 kilos hectare, botrytis', modele: { ...P, type: 'traiter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], produit: 'bouillie bordelaise', dose: 3, doseUnite: 'kg/ha', cible: 'botrytis', decalageJours: -1 }, ecrit: 'traitement bordelaise 3 kg/ha fraises T2-P01 botrytis', hier: true },
  arrose: { dit: 'arrosé la 12 20 minutes', modele: { ...P, type: 'irriguer', vanne: '12', duree: 20 }, ecrit: 'irrigation V12 20 min' },
  arrose14: { dit: 'arrosé la vanne 14 une demi-heure', modele: { ...P, type: 'irriguer', vanne: '14', duree: 30 }, ecrit: 'irrigation V14 30 min' },
  compost: { dit: 'mis 2 tonnes de compost en E1 planche 3', modele: { ...P, type: 'fertiliser', zone: 'E1', planches: ['3'], produit: 'compost', dose: 2, doseUnite: 't' }, ecrit: 'apport compost 2 t P3' },
  portes: { dit: 'fermé les portes de la serre E', modele: { ...P, type: 'abri', zone: 'Serre à légumes E', equipement: 'portes', actif: false }, ecrit: 'abri serre E portes non' },
  vu: { dit: 'vu des pucerons sur les tomates de E1', modele: { ...P, type: 'observer', espece: 'tomate', zone: 'E1', nature: 'ravageur' }, ecrit: 'observation ravageur - tomates P1+P2' },
  vuHier: { dit: 'vu hier du botrytis sur les fraises planche 1 du tunnel 2', modele: { ...P, type: 'observer', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], nature: 'maladie', decalageJours: -1 }, ecrit: 'observation maladie - fraises T2-P01', hier: true },
  butte: { dit: 'butté les tomates de E1 planche 1', modele: { ...P, type: 'fait', espece: 'tomate', zone: 'E1', planches: ['1'], tache: 'buttage' }, ecrit: 'travail buttage tomates P1' },
  seme: { dit: 'semé du radis en E1 planche 4', modele: { ...P, type: 'semer', espece: 'radis', zone: 'E1', planches: ['4'] }, ecrit: 'serie P4' },
};
const noms = Object.keys(M);
const morceau = (n: string): Morceau => {
  const m = M[n];
  if (m === undefined) throw new Error(n);
  return m;
};

const CHAMPS = ['espece', 'zone', 'planches', 'decalageJours', 'quand', 'quantite', 'unite', 'produit', 'dose', 'doseUnite', 'cible', 'vanne', 'duree', 'equipement', 'actif', 'nature', 'tache'];
/** Les champs qu'un geste a : le reste ne lui est pas donné. */
const SIENS: Readonly<Record<string, readonly string[]>> = {
  recolter: ['espece', 'zone', 'planches', 'decalageJours', 'quantite', 'unite'], semer: ['espece', 'zone', 'planches', 'decalageJours'], traiter: ['espece', 'zone', 'planches', 'decalageJours', 'produit', 'dose', 'doseUnite', 'cible', 'quantite'],
  irriguer: ['vanne', 'duree', 'zone', 'espece', 'planches', 'decalageJours'], fertiliser: ['espece', 'zone', 'planches', 'produit', 'dose', 'doseUnite', 'quantite', 'decalageJours'], abri: ['zone', 'equipement', 'actif', 'decalageJours'], observer: ['espece', 'zone', 'planches', 'nature', 'decalageJours'], fait: ['espece', 'zone', 'planches', 'tache', 'decalageJours'],
};

const LIENS = [', ', ' et ', ', puis '];
interface Phrase {
  readonly phrase: string;
  readonly morceaux: readonly Morceau[];
}
const composer = (ns: readonly string[], lien: string): Phrase => ({ phrase: ns.map((n) => morceau(n).dit).join(lien), morceaux: ns.map(morceau) });
const types = (ns: readonly string[]): number => new Set(ns.map((n) => morceau(n).modele.type)).size;
const paires = noms.flatMap((a, i) => noms.flatMap((b, j) => (i !== j && types([a, b]) === 2 ? [composer([a, b], LIENS[(i + j) % 3] ?? ', ')] : [])));
/** Trois et quatre gestes : chaque suite, dans l'ordre et à l'envers. */
const longues = [3, 4].flatMap((n) => noms.flatMap((_, i) => [1, 2, 5].flatMap((pas) => {
  const ns = Array.from({ length: n }, (_x, k) => noms[(i + k * pas) % noms.length] ?? '');
  return types(ns) === n ? [composer(ns, LIENS[i % 3] ?? ', '), composer([...ns].reverse(), ', ')] : [];
})));
const PHRASES = [...new Map([...paires, ...longues].map((p) => [p.phrase, p])).values()];

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTableTerrain();
});
afterAll(() => {
  b.fermer();
});

/** Ce qui s'écrit est exactement ce que dit chaque morceau, le jour qu'il dit ; ou rien. */
function verifier({ phrase, morceaux }: Phrase, modele: readonly Mots[], quoi: string): void {
  const e = ecrit(phrase, modele);
  if (e === null) return;
  const lus = e.map((x) => `${x.quoi.replace(/ «.*$/u, '')} ${x.date}`).sort();
  expect(lus, `${phrase} ← ${quoi}`).toEqual(morceaux.map((m) => `${m.ecrit} ${m.hier === true ? '2026-09-29' : '2026-09-30'}`).sort());
  // La note d'une observation : ses mots, et ceux d'aucun autre geste.
  for (const x of e) {
    const note = /« (.*) »$/u.exec(x.quoi)?.[1];
    if (note !== undefined) expect(morceaux.filter((m) => m.modele.type === 'observer').map((m) => m.dit), phrase).toContain(note);
  }
}

describe('T143d : aucune donnée d’un geste dans la ligne d’un autre', () => {
  it('au moins 40 phrases de 2 à 4 gestes', () => {
    expect(PHRASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(PHRASES.map((p) => p.morceaux.length))).toEqual(new Set([2, 3, 4]));
  });
  it.each(PHRASES.map((p) => [p.phrase, p] as const))('« %s »', (_p, p) => {
    const juste = p.morceaux.map((m) => m.modele);
    verifier(p, juste, 'juste');
    juste.forEach((m, i) => {
      verifier(p, juste.filter((_x, k) => k !== i), `sans ${String(m.type)}`);
      verifier(p, [...juste, m], `${String(m.type)} doublé`);
      const siens = SIENS[String(m.type)] ?? [];
      juste.forEach((autre, j) => {
        if (i === j) return;
        // Champ par champ sur les paires ; le lieu et le jour d'un coup, partout.
        for (const champ of (p.morceaux.length > 2 ? [] : CHAMPS).filter((c) => siens.includes(c) && autre[c] !== undefined)) verifier(p, juste.map((x, k) => (k === i ? { ...x, [champ]: autre[champ] } : x)), `${String(m.type)}.${champ} pris à ${String(autre.type)}`);
        const tout = Object.fromEntries(CHAMPS.filter((c) => siens.includes(c) && ['espece', 'zone', 'planches', 'decalageJours'].includes(c) && autre[c] !== undefined).map((c) => [c, autre[c]]));
        verifier(p, juste.map((x, k) => (k === i ? { ...x, planches: null, ...tout } : x)), `${String(m.type)} : lieu et jour pris à ${String(autre.type)}`);
      });
      for (const champ of p.morceaux.length > 2 ? [] : siens) verifier(p, juste.map((x, k) => (k === i ? { ...x, [champ]: null } : x)), `${String(m.type)}.${champ} absent`);
    });
  });
  it('complètes et du même jour : un tap', () => {
    const simples = PHRASES.filter((p) => p.morceaux.every((m) => m.hier !== true));
    const demandent = simples.filter((p) => ecrit(p.phrase, p.morceaux.map((m) => m.modele)) === null).map((p) => `${p.phrase} : ${attend(p.phrase, p.morceaux.map((m) => m.modele)).join(' ; ')}`);
    expect(demandent.length, `${String(demandent.length)} sur ${String(simples.length)}\n${demandent.join('\n')}`).toBeLessThanOrEqual(Math.floor(simples.length / 10));
  });
});

describe('T143d : les trois phrases du relecteur', () => {
  const t = morceau('traite').modele;
  it('« récolté… planche 1 du tunnel 2, traité les tomates de E1 » : les deux planches de tomates', () => {
    for (const planches of [null, ['1']]) expect(ecrit(`${morceau('recolte').dit}, ${morceau('traite').dit}`, [morceau('recolte').modele, { ...t, planches }])?.map((x) => x.quoi) ?? ['bloqué'], String(planches)).toEqual(['récolte 3 kg fraises T2-P01', 'traitement Success 2 L/ha tomates P1+P2 thrips']);
  });
  it('« vu… il y a 5 jours, traité… » : le jour du traitement est demandé', () => {
    const phrase = 'vu des pucerons sur les tomates de E1 il y a 5 jours, traité les tomates de E1 au Success 4, 2 litres hectare, pucerons';
    expect(attend(phrase, [{ ...morceau('vu').modele, quand: 'il y a 5 jours' }, { ...t, cible: 'pucerons' }])).toEqual(['date_ambigue']);
    expect(attend('vu des pucerons sur les tomates de E1 il y a 5 jours, traité au Success 4, 2 litres hectare', [{ ...morceau('vu').modele, quand: 'il y a 5 jours' }, { ...t, cible: 'pucerons' }])).toContain('date_ambigue');
  });
  it('« pucerons…, Success 4 à 2 litres hectare » en seule observation : bloqué', () => {
    expect(attend('pucerons sur les tomates de E1, Success 4 à 2 litres hectare', [morceau('vu').modele]).join(' ')).toMatch(/success.*2 litres hectare/i);
  });
});
