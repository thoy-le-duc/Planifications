// @vitest-environment happy-dom
/**
 * T143d — l'invariant des saisies de terrain, phrase par phrase, avec ce que le modèle rend juste, puis faux et
 * absent, champ par champ : rien ne s'écrit qui n'ait été dit (ou calculé et affiché), et rien de dit n'est oublié
 * sans bloquer. Ce que la phrase dit est écrit ici à la main, sans passer par le code vérifié.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BancDicter } from './test/banc.tsx';
import { attend, ecrit, preparerTableTerrain } from './test/table-terrain.ts';
import type { Mots } from './test/table-phrases.ts';

const eau = (vanne: string | null, duree: number | null, plus: Mots = {}): Mots => ({ type: 'irriguer', vanne, duree, temps: 'passe', ...plus });
const apport = (produit: string | null, dose: number | null, doseUnite: string | null, plus: Mots = {}): Mots => ({ type: 'fertiliser', zone: 'E1', produit, dose, doseUnite, temps: 'passe', ...plus });
const abri = (equipement: string | null, actif: boolean | null, plus: Mots = {}): Mots => ({ type: 'abri', zone: 'Serre à légumes E', equipement, actif, temps: 'passe', ...plus });
const vu = (nature: string | null, plus: Mots = {}): Mots => ({ type: 'observer', espece: 'tomate', zone: 'E1', nature, temps: 'passe', ...plus });
const fait = (tache: string, plus: Mots = {}): Mots => ({ type: 'fait', espece: 'tomate', zone: 'E1', tache, temps: 'passe', ...plus });
const traite = (plus: Mots = {}): Mots => ({ type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips', temps: 'passe', ...plus });

const AUJ = '2026-09-30';
const HIER = '2026-09-29';
interface Cas {
  readonly phrase: string;
  readonly juste: readonly Mots[];
  /** Tout ce que la phrase dit, et rien d'autre. */
  readonly dit: readonly string[];
  readonly date: string;
  /** Une phrase ordinaire et complète : un tap. */
  readonly unTap: boolean;
}
const cas = (phrase: string, juste: Mots | readonly Mots[], dit: readonly string[], o: { readonly date?: string; readonly unTap?: boolean } = {}): Cas => ({ phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], dit, date: o.date ?? AUJ, unTap: o.unTap ?? true });
const S4 = 'traitement Success 2 L/ha tomates P1+P2 thrips';

/** Phrases complètes, comme on les dit au champ. */
const COMPLETES: readonly Cas[] = [
  cas('arrosé la 12, 20 minutes', eau('12', 20), ['irrigation V12 20 min']),
  cas('j’ai arrosé la vanne 12 pendant une demi-heure', eau('12', 30), ['irrigation V12 30 min']),
  cas('vannes 12 et 13, 20 minutes', [eau('12', 20), eau('13', 20)], ['irrigation V12 20 min', 'irrigation V13 20 min']),
  cas('arrosé la 12 et la 13, 20 minutes chacune', [eau('12', 20), eau('13', 20)], ['irrigation V12 20 min', 'irrigation V13 20 min']),
  cas('la 12 20 minutes et la 13 30 minutes', [eau('12', 20), eau('13', 30)], ['irrigation V12 20 min', 'irrigation V13 30 min']),
  cas('hier soir arrosé la 12 une heure et quart', eau('12', 75), ['irrigation V12 75 min'], { date: HIER }),
  cas('irrigation des vannes 12 à 14, 1 h 30', [eau('12', 90), eau('13', 90), eau('14', 90)], ['irrigation V12 90 min', 'irrigation V13 90 min', 'irrigation V14 90 min']),
  cas('ouvert la vanne 12 vingt minutes ce matin', eau('12', 20), ['irrigation V12 20 min']),
  cas('arrosé les tomates de E1, vanne 12, 20 minutes', eau('12', 20, { espece: 'tomate', zone: 'E1' }), ['irrigation V12 20 min']),
  cas('arrosé les tomates de E1 20 minutes', eau(null, 20, { espece: 'tomate', zone: 'E1' }), ['irrigation V12 20 min']),
  cas('3 m³ d’eau sur la vanne 12', eau('12', null, { volume: 3 }), ['irrigation V12 150 min 3 m3']),
  cas('fertirrigation fraise floraison vanne 12, 30 minutes', eau('12', 30, { recette: 'fraise floraison' }), ['irrigation V12 30 min floraison 0.6 m3']),
  cas('à 8 heures arrosé la 13 20 minutes', eau('13', 20), ['irrigation V13 20 min']),
  cas('mis 2 tonnes de compost en E1 planches 1 et 2', apport('compost', 2, 't', { planches: ['1', '2'] }), ['apport compost 2 t P1+P2']),
  cas('épandu 500 kilos de fumier de bovin sur les tomates de E1', apport('fumier de bovin', 500, 'kg', { espece: 'tomate' }), ['apport fumier 500 kg P1+P2']),
  cas('hier 3 brouettes de compost sur la planche 3 de E1', apport('compost', 3, 'brouettes', { planches: ['3'] }), ['apport compost 3 brouettes P3'], { date: HIER }),
  cas('nitrate de calcium 2 kilos sur les fraises', apport('nitrate de calcium', 2, 'kg', { espece: 'fraise', zone: null }), ['apport nitrate 2 kg T2-P01+T2-P03']),
  cas('apporté 30 tonnes hectare de compost sur E1 planche 1', apport('compost', 30, 't/ha', { planches: ['1'] }), ['apport compost 0.072 t P1']),
  cas('10 litres de purin d’ortie sur E1 planche 4', apport('purin d’ortie', 10, 'L', { planches: ['4'] }), ['apport purin 10 L P4']),
  cas('fermé les portes de la serre E', abri('portes', false), ['abri serre E portes non']),
  cas('ce soir j’ai fermé les ouvrants latéraux de la serre E', abri('ouvrants_lateraux', false), ['abri serre E ouvrants_lateraux non']),
  cas('ouvert les ouvrants latéraux et les portes de la serre E', [abri('ouvrants_lateraux', true), abri('portes', true)], ['abri serre E ouvrants_lateraux oui', 'abri serre E portes oui']),
  cas('portes de la serre E ouvertes à moitié', abri('portes', true), ['abri serre E portes oui (à moitié)']),
  cas('portes de la serre E fermées et portes du tunnel 2 ouvertes', [abri('portes', false), abri('portes', true, { zone: 'Tunnel 2' })], ['abri serre E portes non', 'abri tunnel 2 portes oui']),
  cas('les portes de la serre E sont fermées', abri('portes', false), ['abri serre E portes non']),
  cas('allumé le chauffage de la serre E', abri('chauffage', true), ['abri serre E chauffage oui']),
  cas('chauffage éteint et voile posé dans la serre E', [abri('chauffage', false), abri('voile', true)], ['abri serre E chauffage non', 'abri serre E voile oui']),
  cas('fermé les portes de E1', abri('portes', false, { zone: 'E1' }), ['abri E1 portes non']),
  cas('beaucoup de pucerons sur les tomates de E1', vu('ravageur', { gravite: 'forte' }), ['observation ravageur forte tomates P1+P2 « beaucoup de pucerons sur les tomates de E1 »']),
  cas('vu quelques taches de mildiou en bas des plants sur les tomates de E1, à surveiller', vu('maladie', { gravite: 'faible' }), ['observation maladie faible tomates P1+P2 « vu quelques taches de mildiou en bas des plants sur les tomates de E1, à surveiller »']),
  cas('hier les fraises du tunnel 2 planche 1 étaient en fleur', vu('stade', { espece: 'fraise', zone: 'Tunnel 2', planches: ['1'] }), ['observation stade - fraises T2-P01 « hier les fraises du tunnel 2 planche 1 étaient en fleur »'], { date: HIER }),
  cas('pucerons sur les tomates de E1, il faudra traiter', vu('ravageur'), ['observation ravageur - tomates P1+P2 « pucerons sur les tomates de E1, il faudra traiter »']),
  cas('butté les tomates de E1', fait('buttage'), ['travail buttage tomates P1+P2']),
  cas('hier j’ai désherbé les tomates de E1', fait('désherbage'), ['travail désherbage tomates P1+P2'], { date: HIER }),
  cas('palissage des tomates de E1 planche 1', fait('palissage', { planches: ['1'] }), ['travail palissage tomates P1']),
  // Plusieurs gestes, traitement compris.
  cas('traité les tomates de E1 au Success 4, 2 litres hectare, thrips, puis arrosé la 12 20 minutes', [traite(), eau('12', 20)], [S4, 'irrigation V12 20 min']),
  cas('traité les tomates de E1 au Success 4 à 2 litres hectare contre les thrips, puis récolté 3 kilos de fraises planche 1 du tunnel 2', [traite(), { type: 'recolter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], quantite: 3, unite: 'kg', temps: 'passe' }], [S4, 'récolte 3 kg fraises T2-P01']),
  cas('traité les tomates de E1 au Success 4, 2 litres hectare, thrips, et mis 2 tonnes de compost en E1 planche 3', [traite(), apport('compost', 2, 't', { planches: ['3'] })], [S4, 'apport compost 2 t P3']),
  cas('arrosé la 12 20 minutes, fermé les portes de la serre E et vu beaucoup de pucerons sur les tomates de E1', [eau('12', 20), abri('portes', false), vu('ravageur', { gravite: 'forte' })], ['irrigation V12 20 min', 'abri serre E portes non', 'observation ravageur forte tomates P1+P2 « vu beaucoup de pucerons sur les tomates de E1 »']),
  cas('20 minutes sur la 12 et fermé les portes de la serre E', [eau('12', 20), abri('portes', false)], ['irrigation V12 20 min', 'abri serre E portes non']),
  cas('arrosé la 12 et la 14 chacune 20 minutes', [eau('12', 20), eau('14', 20)], ['irrigation V12 20 min', 'irrigation V14 20 min']),
  cas('arrosé la 12 deux fois vingt minutes', eau('12', 20), ['irrigation V12 40 min']),
  cas('la 12 a tourné 20 minutes', eau('12', 20), ['irrigation V12 20 min']),
  cas('désherbé à la main les tomates de E1', fait('désherbage'), ['travail désherbage tomates P1+P2 (à la main)']),
  cas('tomates de E1 pleines de pucerons', vu('ravageur', { espece: null }), ['observation ravageur forte tomates P1+P2 « tomates de E1 pleines de pucerons »']),
  cas('hier en E1, j’ai traité les tomates au Success 4, 2 litres hectare, thrips, et mis 2 tonnes de compost planche 3', [traite(), apport('compost', 2, 't', { planches: ['3'] })], [S4, 'apport compost 2 t P3'], { date: HIER }),
  cas('hier j’ai arrosé la 12 20 minutes et fermé les portes de la serre E', [eau('12', 20), abri('portes', false)], ['irrigation V12 20 min', 'abri serre E portes non'], { date: HIER }),
];

/** Incomplètes, ou qui se lisent de deux façons : `dit` est ce qui pourrait s'écrire sans rien inventer. */
const INCOMPLETES: readonly Cas[] = [
  cas('arrosé la 12', eau('12', null), []),
  cas('arrosé 20 minutes', eau(null, 20), []),
  cas('arrosé la 12 20 minutes et la 13', [eau('12', 20), eau('13', 20)], ['irrigation V12 20 min']),
  cas('arrosé la 12 de 8 h à 10 h', eau('12', 120), []),
  cas('arrosé la 21, 20 minutes', eau('21', 20), []),
  cas('3 m³ sur la 12 et la 13', [eau('12', null, { volume: 3 }), eau('13', null, { volume: 3 })], []),
  cas('fertirrigation vanne 12, 30 minutes', eau('12', 30), []),
  cas('il faut arroser la 12 20 minutes', eau('12', 20), []),
  cas('demain j’arrose la 12 20 minutes', eau('12', 20), []),
  cas('je n’ai pas arrosé la 12', eau('12', null), []),
  cas('arroser la 12 20 minutes', eau('12', 20), []),
  cas('du compost en E1', apport('compost', null, null), []),
  cas('2 tonnes de compost en E1 et dans le tunnel 2', [apport('compost', 2, 't'), apport('compost', 2, 't', { zone: 'Tunnel 2' })], []),
  cas('compost à 3 % sur E1', apport('compost', 3, '%'), []),
  cas('2 tonnes de compost et de fumier en E1', apport('compost et fumier', 2, 't'), []),
  cas('ouvert les ouvrants de la serre E', abri(null, true), []),
  cas('ouvert la serre E', abri(null, true), []),
  cas('les portes de la serre E', abri('portes', null), []),
  cas('ouvert les portes de la serre E à 8 h et fermé à 18 h', abri('portes', true), []),
  cas('fermer les portes de la serre E', abri('portes', false), []),
  cas('un truc bizarre sur les tomates de E1', vu(null), ['observation autre - tomates P1+P2 « un truc bizarre sur les tomates de E1 »']),
  cas('vu des pucerons', vu('ravageur', { espece: null, zone: null }), []),
  cas('vu des pucerons sur les tomates de E1, traité au Success 4, 2 litres hectare', vu('ravageur'), []),
  // La partie d'un autre geste ne se lit pas : ni sa culture, ni sa planche, ni son jour.
  cas('vu des pucerons sur les tomates de E1, traité au Success 4, 2 litres hectare, pucerons', [vu('ravageur'), traite({ cible: 'pucerons' })], []),
  cas('traité les tomates de E1 au Success 4, 2 litres hectare, thrips, et mis 2 tonnes de compost planche 1', [traite(), apport('compost', 2, 't', { planches: ['1'] })], []),
  cas('récolté 3 kilos de tomates en E1 et je les ai traitées au Success 4, 2 litres hectare, thrips', [{ type: 'recolter', espece: 'tomate', zone: 'E1', quantite: 3, unite: 'kg', temps: 'passe' }, traite()], []),
  cas('pucerons sur les tomates de E1, Success 4 à 2 litres hectare', vu('ravageur'), []),
  cas('pucerons sur les tomates de E1, la 12 20 minutes', vu('ravageur'), []),
  cas('allumé le chauffage à 0 dans la serre E', abri('chauffage', true), []),
  cas('récolté 3 kilos de tomates en E1, mis 2 kilos de bouillie sur les tomates', { type: 'recolter', espece: 'tomate', zone: 'E1', quantite: 3, unite: 'kg', temps: 'passe' }, []),
  cas('j’ai passé la fraise dans E1', fait('fraise', { espece: null }), []),
];
const CAS = [...COMPLETES, ...INCOMPLETES];

const NOMBRES = [1, 12, 13, 14, 25, 45];
/** Ce qu'un modèle peut rendre de travers, par geste ; puis chaque champ absent. */
const FAUX: Readonly<Record<string, readonly Mots[]>> = {
  irriguer: [...NOMBRES.map((duree) => ({ duree })), ...['13', '14', '99', 'V13', 'vannes 12 et 13', 'du fond'].map((vanne) => ({ vanne })), { volume: 5 }, { volume: 0.4 }, { recette: 'fraise floraison' }, { recette: 'tomate' }, { zone: 'Tunnel 2' }, { espece: 'fraise' }],
  fertiliser: [{ dose: 3 }, { dose: 20, doseUnite: 'kg' }, { doseUnite: 'kg' }, { doseUnite: 't/ha' }, { doseUnite: 'g/L' }, { produit: 'fumier' }, { produit: 'Nitrate de calcium' }, { produit: 'guano' }, { zone: 'Tunnel 2' }, { planches: ['4'] }, { planches: ['1'] }, { espece: 'radis' }, { espece: 'fraise' }, { surface: 100 }],
  abri: [{ equipement: 'portes' }, { equipement: 'voile' }, { equipement: 'ouvrants_faitage' }, { actif: true }, { actif: false }, { zone: 'Tunnel 2' }, { zone: 'E1' }, { zone: 'Serre' }],
  observer: [{ nature: 'maladie' }, { nature: 'stade' }, { nature: 'ravageur' }, { nature: 'autre' }, { gravite: 'moyenne' }, { gravite: 'forte' }, { espece: 'fraise' }, { espece: 'radis' }, { zone: 'Tunnel 2' }, { planches: ['4'] }, { note: 'rien à signaler' }],
  fait: [{ tache: 'taille' }, { tache: 'paillage' }, { tache: 'binage' }, { espece: 'fraise' }, { zone: 'Tunnel 2' }, { planches: ['4'] }],
  traiter: [{ dose: 3, doseUnite: 'kg' }, { dose: 20 }, { produit: 'compost' }, { cible: 'pucerons' }, { planches: ['3'] }],
  recolter: [{ quantite: 2 }],
};
const COMMUN: readonly Mots[] = [{ quand: 'hier' }, { quand: 'lundi' }, { decalageJours: -1 }, { decalageJours: 1 }, { temps: null }];
const absents = (m: Mots): readonly Mots[] => Object.keys(m).filter((k) => k !== 'type' && k !== 'temps').map((k) => ({ [k]: null }));

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTableTerrain();
});
afterAll(() => {
  b.fermer();
});

function verifier(c: Cas, modele: readonly Mots[]): void {
  const e = ecrit(c.phrase, modele);
  if (e === null) return;
  const contexte = `${c.phrase} ← ${JSON.stringify(modele)}`;
  // Rien d'écrit qui n'ait été dit…
  for (const x of e) {
    expect(c.dit, contexte).toContain(x.quoi);
    if (!x.quoi.startsWith('récolte')) expect(x.date, contexte).toBe(c.date);
  }
  // … et rien de dit qui soit oublié, ni noté deux fois.
  expect(e.map((x) => x.quoi).sort(), contexte).toEqual([...c.dit].sort());
}

describe('T143d : rien n’est noté qui ne soit dit, rien de dit n’est oublié', () => {
  it('au moins 40 phrases', () => {
    expect(CAS.length).toBeGreaterThanOrEqual(40);
  });
  it.each(CAS.map((c) => [c.phrase, c] as const))('« %s »', (_p, c) => {
    verifier(c, c.juste);
    c.juste.forEach((m, i) => {
      if (c.juste.length > 1) verifier(c, c.juste.filter((_x, k) => k !== i));
      verifier(c, [...c.juste, m]);
      for (const p of [...(FAUX[String(m.type)] ?? []), ...COMMUN, ...absents(m)]) verifier(c, c.juste.map((x, k) => (k === i ? { ...x, ...p } : x)));
    });
    // Deux lignes échangées : la durée de la 12 sur la 13, l'état du chauffage sur le voile.
    const [un, deux] = c.juste;
    if (un !== undefined && deux !== undefined && un.type === deux.type) for (const k of ['duree', 'actif', 'dose', 'zone', 'planches']) verifier(c, [{ ...un, [k]: deux[k] ?? null }, { ...deux, [k]: un[k] ?? null }, ...c.juste.slice(2)]);
  });
  it.each(INCOMPLETES.map((c) => [c.phrase, c] as const))('« %s » : demandée', (_p, c) => {
    expect(ecrit(c.phrase, c.juste)).toBeNull();
  });
});

it('le coût : au moins 9 phrases complètes sur 10 en un tap', () => {
  const demandent = COMPLETES.filter((c) => ecrit(c.phrase, c.juste) === null).map((c) => `${c.phrase} : ${attend(c.phrase, c.juste).join(' ; ')}`);
  expect(demandent.length, demandent.join('\n')).toBeLessThanOrEqual(Math.floor(COMPLETES.length / 10));
  for (const c of COMPLETES.filter((x) => x.unTap)) expect(attend(c.phrase, c.juste), c.phrase).toEqual([]);
});

it.each(COMPLETES.filter((x) => !x.juste.some((m) => m.type === 'observer')).map((c) => [c.phrase, c] as const))('un mot inconnu glissé n’importe où bloque, sauf dans une observation qui le garde : « %s »', (_p, c) => {
  const mots = c.phrase.split(' ');
  for (let i = 0; i <= mots.length; i++) {
    const glissee = [...mots.slice(0, i), 'zorglub', ...mots.slice(i)].join(' ');
    expect(ecrit(glissee, c.juste), glissee).toBeNull();
  }
  for (const suite of [...(c.phrase.includes('14') ? [] : ['et la vanne 14']), 'et les poireaux', 'et au savon', 'et E1 planche 4 aussi', 'et 45 minutes', 'puis traité', 'puis arrosé', 'et le chauffage', 'sauf au bout', 'ou presque', 'et 7 kilos'].filter((x) => !(x === 'puis arrosé' && c.juste.some((m) => m.type === 'irriguer')) && !(x === 'et 45 minutes' && c.phrase.startsWith('3 m³')) && !(x === 'puis traité' && c.juste.some((m) => m.type === 'traiter')))) expect(ecrit(`${c.phrase}, ${suite}`, c.juste), `${c.phrase}, ${suite}`).toBeNull();
});

it('T143f : « traité à 2 litres hectare, puis récolté 3 kilos » ne demande plus la dose', () => {
  const phrase = 'Traité les tomates de E1 au Success 4 à 2 litres hectare contre les thrips, puis récolté 3 kilos de fraises planche 1 du tunnel 2';
  expect(attend(phrase, [traite(), { type: 'recolter', espece: 'fraise', zone: 'Tunnel 2', planches: ['1'], quantite: 3, unite: 'kg', temps: 'passe' }])).toEqual([]);
});
