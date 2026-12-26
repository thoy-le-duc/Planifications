// @vitest-environment happy-dom
/**
 * T143d (relecture) — le coût : des phrases ordinaires et complètes, comme on les dit au champ, avec un modèle juste. Ce
 * qui s'écrit est écrit à la main ; ce qui demande un geste de plus est compté.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { FermeDictee } from '@planif/core/dictee';
import { EMPLACEMENT, ESPECE, ZONE } from '../serie/test/ferme-serie.ts';
import type { BancDicter } from './test/banc.tsx';
import { FERME_SERVEUR } from './test/ferme-saisies.ts';
import { attend, ecrit, preparerTableTerrain } from './test/table-terrain.ts';
import type { Mots } from './test/table-phrases.ts';

const P = { temps: 'passe' };
const I = (vanne: string | null, duree: number | null, p: Mots = {}): Mots => ({ ...P, type: 'irriguer', vanne, duree, ...p });
const A = (equipement: string, actif: boolean, p: Mots = {}): Mots => ({ ...P, type: 'abri', zone: 'Serre à légumes E', equipement, actif, ...p });
const C = (produit: string, dose: number, doseUnite: string, p: Mots = {}): Mots => ({ ...P, type: 'fertiliser', zone: 'E1', produit, dose, doseUnite, ...p });
const O = (nature: string, p: Mots = {}): Mots => ({ ...P, type: 'observer', espece: 'tomate', zone: 'E1', nature, ...p });
const F = (tache: string, p: Mots = {}): Mots => ({ ...P, type: 'fait', espece: 'tomate', zone: 'E1', tache, ...p });
const T = (p: Mots = {}): Mots => ({ ...P, type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips', ...p });
const R = (espece: string, quantite: number, p: Mots = {}): Mots => ({ ...P, type: 'recolter', espece, quantite, unite: 'kg', ...p });
const S = (p: Mots = {}): Mots => ({ ...P, type: 'semer', espece: 'radis', zone: 'E1', planches: ['4'], ...p });
const FRAISE = { espece: 'fraise', zone: 'Tunnel 2', planches: ['1'] };
const TRAITE = 'traitement Success 2 L/ha tomates P1+P2 thrips';
const V12 = 'irrigation V12 20 min';
const PORTES = 'abri serre E portes non';

/** La phrase, ce que rend un modèle juste, ce qui doit s'écrire (la note d'une observation à part). */
const PHRASES: readonly (readonly [string, readonly Mots[], readonly string[]])[] = [
  ['récolté 3 kilos de tomates en E1', [R('tomate', 3, { zone: 'E1' })], ['récolte 3 kg tomates P1+P2']],
  ['ce matin j’ai récolté 3 kilos 500 de tomates en E1', [R('tomate', 3.5, { zone: 'E1' })], ['récolte 3.5 kg tomates P1+P2']],
  ['cueilli 12 barquettes de fraises planche 1 du tunnel 2', [R('fraise', 12, { ...FRAISE, unite: 'barquette' })], ['récolte 12 barquette fraises T2-P01']],
  ['récolté 3 kilos de tomates en E1 et 2 kilos de fraises planche 1 du tunnel 2', [R('tomate', 3, { zone: 'E1' }), R('fraise', 2, FRAISE)], ['récolte 3 kg tomates P1+P2', 'récolte 2 kg fraises T2-P01']],
  ['récolté les fraises plantées en 2024, planche 1 du tunnel 2, 2 kilos', [R('fraise', 2, FRAISE)], ['récolte 2 kg fraises T2-P01']],
  ['semé du radis en E1 planche 4', [S()], ['serie P4']],
  // L'exemple de la démo (./demo.tsx).
  ['En E1, planté aujourd’hui : tomate sur P3. Lundi prochain, je sème : radis sur P4.', [{ ...P, type: 'planter', espece: 'tomate', zone: 'E1', planches: ['P3'], decalageJours: 0 }, { ...S(), planches: ['P4'], quand: 'lundi prochain', temps: 'futur' }], ['serie P3', 'serie P4']],
  ['semé du radis en E1 planche 4, à arroser demain', [S()], ['serie P4']],
  ['ce matin récolté 5 kilos de tomates en E1 et arrosé la 12 20 minutes', [R('tomate', 5, { zone: 'E1' }), I('12', 20)], ['récolte 5 kg tomates P1+P2', V12]],
  ['j’ai arrosé la 12 et la 13, 20 minutes, puis fermé les portes de la serre E', [I('12', 20), I('13', 20), A('portes', false)], [V12, 'irrigation V13 20 min', PORTES]],
  ['fermé les portes de la serre E, coupé le chauffage et arrosé la 12 pendant 20 minutes', [A('portes', false), A('chauffage', false), I('12', 20)], [PORTES, 'abri serre E chauffage non', V12]],
  ['récolté 5 kilos de tomates en E1, vu quelques pucerons sur les tomates de E1', [R('tomate', 5, { zone: 'E1' }), O('ravageur', { gravite: 'faible' })], ['récolte 5 kg tomates P1+P2', 'observation ravageur faible tomates P1+P2']],
  ['désherbé les tomates de E1 et mis du compost, 2 tonnes, planche 3 de E1', [F('désherbage'), C('compost', 2, 't', { planches: ['3'] })], ['travail désherbage tomates P1+P2', 'apport compost 2 t P3']],
  ['mis 2 tonnes de compost en E1 planche 3 et arrosé la 14 une heure', [C('compost', 2, 't', { planches: ['3'] }), I('14', 60)], ['apport compost 2 t P3', 'irrigation V14 60 min']],
  ['taillé les tomates de E1, arrosé vanne 12 20 minutes', [F('taille'), I('12', 20)], ['travail taille tomates P1+P2', V12]],
  ['en E1, j’ai butté les tomates et mis 2 tonnes de compost planche 3', [F('buttage'), C('compost', 2, 't', { planches: ['3'] })], ['travail buttage tomates P1+P2', 'apport compost 2 t P3']],
  ['semé du radis en E1 planche 4 puis arrosé 20 minutes avec la 12', [S(), I('12', 20)], ['serie P4', V12]],
  ['traité les tomates de E1 au Success 4, 2 litres hectare, contre les thrips, et récolté 3 kilos de fraises planche 1 du tunnel 2', [T(), R('fraise', 3, FRAISE)], [TRAITE, 'récolte 3 kg fraises T2-P01']],
  ['récolté 3 kilos de fraises planche 1 du tunnel 2 et 5 kilos de tomates en E1, arrosé la 12 20 minutes', [R('fraise', 3, FRAISE), R('tomate', 5, { zone: 'E1' }), I('12', 20)], ['récolte 3 kg fraises T2-P01', 'récolte 5 kg tomates P1+P2', V12]],
  ['arrosé la 12 20 minutes, la 13 30 minutes et vu du mildiou sur les tomates de E1', [I('12', 20), I('13', 30), O('maladie')], [V12, 'irrigation V13 30 min', 'observation maladie - tomates P1+P2']],
  ['vu du mildiou sur les tomates de E1, traité les tomates de E1 à la bouillie bordelaise, 3 kilos hectare, contre le mildiou', [O('maladie'), T({ produit: 'bouillie bordelaise', dose: 3, doseUnite: 'kg/ha', cible: 'mildiou' })], ['observation maladie - tomates P1+P2', 'traitement bordelaise 3 kg/ha tomates P1+P2 mildiou']],
  ['paillé la planche 3 de E1 et arrosé la 14 20 minutes', [F('paillage', { espece: null, planches: ['3'] }), I('14', 20)], ['travail paillage - P3', 'irrigation V14 20 min']],
  ['ouvert les ouvrants latéraux de la serre E, arrosé la 12 20 minutes, récolté 5 kilos de tomates en E1', [A('ouvrants_lateraux', true), I('12', 20), R('tomate', 5, { zone: 'E1' })], ['abri serre E ouvrants_lateraux oui', V12, 'récolte 5 kg tomates P1+P2']],
  ['les tomates de E1 sont en fleur et les fraises planche 1 du tunnel 2 ont du botrytis', [O('stade'), O('maladie', FRAISE)], ['observation stade - tomates P1+P2', 'observation maladie - fraises T2-P01']],
  ['fermé les portes de la serre E et du tunnel 2, coupé le chauffage de la serre E', [A('portes', false), A('portes', false, { zone: 'Tunnel 2' }), A('chauffage', false)], [PORTES, 'abri tunnel 2 portes non', 'abri serre E chauffage non']],
  ['planté des tomates cœur de pigeon en E1 planche 3 et arrosé la 12 20 minutes', [{ ...P, type: 'planter', espece: 'tomate', variete: 'cœur de pigeon', zone: 'E1', planches: ['3'] }, I('12', 20)], ['serie P3', V12]],
  ['bonjour, arrosé la 12 pendant 20 minutes, merci', [I('12', 20)], [V12]],
  ['la 12, 20 minutes ce matin', [I('12', 20)], [V12]],
  ['20 minutes d’eau sur la vanne 12', [I('12', 20)], [V12]],
  ['mis la 12 en route 20 minutes', [I('12', 20)], [V12]],
  ['la vanne 12 est restée ouverte 20 minutes', [I('12', 20)], [V12]],
  ['irrigué les fraises du tunnel 2 pendant 20 minutes', [I(null, 20, { espece: 'fraise', zone: 'Tunnel 2' })], ['irrigation V13 20 min']],
  ['arrosé les tomates 20 minutes', [I(null, 20, { espece: 'tomate' })], [V12]],
  ['fertirrigation vanne 12 avec fraise floraison pendant 30 minutes', [I('12', 30, { recette: 'fraise floraison' })], ['irrigation V12 30 min floraison 0.6 m3']],
  ['fini d’arroser la 12, 20 minutes', [I('12', 20)], [V12]],
  ['j’ai arrosé ce soir la 12 20 minutes à cause de la chaleur', [I('12', 20)], [V12]],
  ['épandu 2 tonnes de compost sur la planche 3 de E1', [C('compost', 2, 't', { planches: ['3'] })], ['apport compost 2 t P3']],
  ['apporté 20 kilos de nitrate de calcium sur les planches 3 et 4 de E1', [C('nitrate de calcium', 20, 'kg', { planches: ['3', '4'] })], ['apport nitrate 20 kg P3+P4']],
  ['deux brouettes de fumier planche 3 de E1', [C('fumier', 2, 'brouettes', { planches: ['3'] })], ['apport fumier 2 brouettes P3']],
  ['fumier de bovin, 500 kilos, sur toute la zone E1', [C('fumier de bovin', 500, 'kg')], ['apport fumier 500 kg P1+P2+P3+P4']],
  ['j’ai mis un peu de compost en E1 planche 3, 200 kilos', [C('compost', 200, 'kg', { planches: ['3'] })], ['apport compost 200 kg P3']],
  ['ouvert les portes de la serre E', [A('portes', true)], ['abri serre E portes oui']],
  ['j’ai refermé les ouvrants latéraux de la serre E', [A('ouvrants_lateraux', false)], ['abri serre E ouvrants_lateraux non']],
  ['éteint le chauffage dans la serre E', [A('chauffage', false)], ['abri serre E chauffage non']],
  ['posé le voile dans la serre E', [A('voile', true)], ['abri serre E voile oui']],
  ['enlevé le voile de la serre E ce matin', [A('voile', false)], ['abri serre E voile non']],
  ['fermé la serre E, les portes et les ouvrants latéraux', [A('portes', false), A('ouvrants_lateraux', false)], [PORTES, 'abri serre E ouvrants_lateraux non']],
  ['tout est fermé dans la serre E, portes et ouvrants latéraux', [A('portes', false), A('ouvrants_lateraux', false)], [PORTES, 'abri serre E ouvrants_lateraux non']],
  ['il y a des pucerons sur les tomates de E1', [O('ravageur')], ['observation ravageur - tomates P1+P2']],
  ['début de mildiou sur les tomates de E1 planche 2', [O('maladie', { gravite: 'faible', planches: ['2'] })], ['observation maladie faible tomates P2']],
  ['les tomates de E1 commencent à fleurir', [O('stade')], ['observation stade - tomates P1+P2']],
  ['les feuilles des tomates de E1 jaunissent un peu en bas', [O('autre', { gravite: 'faible' })], ['observation autre faible tomates P1+P2']],
  ['grosse attaque de thrips sur les fraises planche 1 du tunnel 2', [O('ravageur', { ...FRAISE, gravite: 'forte' })], ['observation ravageur forte fraises T2-P01']],
  ['des limaces dans le radis de E1 planche 4', [O('ravageur', { espece: null, planches: ['4'] })], ['observation ravageur - - P4']],
  ['j’ai désherbé la planche 3 de E1', [F('désherbage', { espece: null, planches: ['3'] })], ['travail désherbage - P3']],
  ['taille des tomates de E1 terminée', [F('taille')], ['travail taille tomates P1+P2']],
  ['fini de palisser les tomates de E1', [F('palissage')], ['travail palissage tomates P1+P2']],
  ['éclairci les tomates de E1 ce matin', [F('éclaircissage')], ['travail éclaircissage tomates P1+P2']],
  ['passé la grelinette en E1 planche 3', [F('grelinette', { espece: null, planches: ['3'] })], ['travail grelinette - P3']],
  ['effeuillé et palissé les tomates de E1', [F('effeuillage'), F('palissage')], ['travail effeuillage tomates P1+P2', 'travail palissage tomates P1+P2']],
  ['traité les tomates de E1 au Success 4, 2 litres hectare, contre les thrips, puis fermé les portes de la serre E', [T(), A('portes', false)], [TRAITE, PORTES]],
  ['arrosé la 12 20 minutes avant de traiter les tomates de E1 au Success 4, 2 litres hectare, thrips', [I('12', 20), T()], [V12, TRAITE]],
];

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTableTerrain();
});
afterAll(() => {
  b.fermer();
});

it('le coût : les phrases ordinaires en un tap, et justes', () => {
  const demandent: string[] = [];
  for (const [phrase, modele, attendu] of PHRASES) {
    const e = ecrit(phrase, modele);
    if (e === null) demandent.push(`${phrase} : ${attend(phrase, modele).join(' ; ')}`);
    else expect(e.map((x) => x.quoi.replace(/ «.*$/u, '')).sort(), phrase).toEqual([...attendu].sort());
  }
  expect(demandent.length, `${String(demandent.length)} sur ${String(PHRASES.length)}\n${demandent.join('\n')}`).toBeLessThanOrEqual(Math.floor(PHRASES.length / 10));
});

/** T182 — la pérenne sans campagne de la ferme (fraises, T2-P03, depuis 2024), telle que le serveur la lit. */
const AVEC_PERENNE: FermeDictee = {
  ...FERME_SERVEUR,
  emplacements: [...FERME_SERVEUR.emplacements, { id: EMPLACEMENT.t2p03, zoneId: ZONE.tunnel2, code: 'T2-P03', occupee: true, especesEnPlace: [ESPECE.fraise] }],
  especes: FERME_SERVEUR.especes.map((e) => (e.id === ESPECE.fraise ? { ...e, perenne: true } : e)),
};
const PERENNES: typeof PHRASES = [
  ['cueilli 6 barquettes de fraises planche 3 du tunnel 2', [R('fraise', 6, { ...FRAISE, planches: ['3'], unite: 'barquette' })], ['récolte 6 barquette fraises T2-P03']],
  ['j’ai ramassé 2 kilos de fraises planche 3 du tunnel 2', [R('fraise', 2, { ...FRAISE, planches: ['3'] })], ['récolte 2 kg fraises T2-P03']],
];

it.each(PERENNES)('T182 : « %s » en un tap', (phrase, modele, attendu) => {
  expect(attend(phrase, modele, AVEC_PERENNE)).toEqual([]);
  expect(ecrit(phrase, modele, 0, AVEC_PERENNE)?.map((x) => x.quoi)).toEqual(attendu);
});
