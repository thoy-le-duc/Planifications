// @vitest-environment happy-dom
/**
 * T143b — l'invariant du registre phyto : ce qui s'écrit après « Valider », sans rien toucher, est dit dans la phrase
 * ou calculé par le code. Chaque phrase est essayée avec ce que le modèle rend juste, puis faux et absent, champ par
 * champ. Ce que la phrase dit est écrit ici à la main (`dit`), sans passer par le code vérifié.
 */
import { verifierProposition } from '@planif/core/dictee';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMPLACEMENT, FERME } from '../serie/test/ferme-serie.ts';
import { analyserTout, ligneDe } from './analyse.ts';
import { lireDonnees, type DonneesDictee } from './lecture.ts';
import { JOUR, type BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { ajouterLigne, bancSaisies, FERME_SERVEUR, S } from './test/ferme-saisies.ts';
import { ecartsDe, preparerLignes } from './traitement.ts';

const id = (n: number) => `0192f0c1-1430-7000-8000-${n.toString(16).padStart(12, '0')}`;
const SAVON = id(0x9d1);
const SOUFRE = id(0x9d2);
const DECIS = id(0x9d3);

interface Dit {
  /** Les cultures dites, ou déduites sans doute des données de la ferme. Défaut : les tomates. */
  readonly cultures?: readonly string[];
  /** Les planches dites ou déduites. Défaut : celles des cultures. */
  readonly planches?: readonly string[];
  readonly produits: readonly string[];
  readonly doses: readonly (readonly [number, string])[];
  readonly cible: string;
  readonly operateur?: string;
  /** La surface dite ; sinon celle des planches, calculée (48 m² de tomates, 24 m² de fraises). */
  readonly surface?: number;
  /** Les vieilles fraises de T2-P03, sans campagne, sont aussi « les fraises du tunnel deux » : permises, pas exigées. */
  readonly fraisesPerennes?: true;
  /** Deux doses dites : laquelle pour quel produit. */
  readonly parProduit?: Readonly<Record<string, readonly [number, string]>>;
}
type Mots = Readonly<Record<string, unknown>>;
interface Cas {
  readonly phrase: string;
  /** Ce que rend un modèle juste. */
  readonly juste: readonly Mots[];
  readonly dit: Dit;
  /** Phrase complète ordinaire : un tap suffit quand le modèle est juste. */
  readonly unTap: boolean;
}

const T = { type: 'traiter', espece: 'tomate', zone: 'E1', decalageJours: 0, temps: 'passe' };
const F = { ...T, espece: 'fraises', zone: null };
const m = (produit: string | null, dose: number | null, doseUnite: string | null, cible: string | null, plus: Mots = {}): Mots => ({ ...T, produit, dose, doseUnite, cible, ...plus });
const cas = (phrase: string, juste: Mots | readonly Mots[], dit: Dit, unTap = true): Cas => ({ phrase, juste: Array.isArray(juste) ? (juste as readonly Mots[]) : [juste as Mots], dit, unTap });

const CAS: readonly Cas[] = [
  cas('traité les tomates de E1 au Success 4, 2 litres hectare, contre les pucerons', m('Success 4', 2, 'L/ha', 'pucerons'), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'pucerons' }),
  cas('success 4 contre les pucerons sur les tomates de E1', m('Success 4', null, null, 'pucerons'), { produits: [S.success], doses: [], cible: 'pucerons' }, false),
  cas('tomates de E1, success 4, dose 2, mildiou', m('Success 4', 2, null, 'mildiou'), { produits: [S.success], doses: [], cible: 'mildiou' }, false),
  cas('J’ai traité les tomates de E1 à la bouillie bordelaise ce matin, 2 kilos, mildiou', m('bouillie bordelaise', 2, 'kg', 'mildiou'), { produits: [S.bordelaise], doses: [[2, 'kg']], cible: 'mildiou' }),
  cas('bouillie bordelaise 2 kg 500 ce matin sur les tomates de E1 contre le mildiou', m('bouillie bordelaise', 2.5, 'kg', 'mildiou'), { produits: [S.bordelaise], doses: [[2.5, 'kg']], cible: 'mildiou' }),
  cas('hier soir bouillie bordelaise 2 kilos 5 hier soir tomates E1 mildiou', m('bouillie bordelaise', 2.5, 'kg', 'mildiou'), { produits: [S.bordelaise], doses: [[2.5, 'kg']], cible: 'mildiou' }),
  cas('2 kilos et demi à l’hectare de bouillie bordelaise, tomates de E1, mildiou', m('bouillie bordelaise', 2.5, 'kg/ha', 'mildiou'), { produits: [S.bordelaise], doses: [[2.5, 'kg/ha']], cible: 'mildiou' }),
  cas('success 4 200 grammes sur les tomates de E1, thrips', m('success 4', 200, 'g', 'thrips'), { produits: [S.success], doses: [[200, 'g']], cible: 'thrips' }),
  cas('success 4, 200 grammes hecto, tomates E1, thrips', m('success 4', 200, 'g/hL', 'thrips'), { produits: [S.success], doses: [[200, 'g/hL']], cible: 'thrips' }),
  cas('soufre mouillable 20 grammes pour 10 litres, tomates E1, oïdium', m('soufre mouillable', 20, 'g', 'oïdium'), { produits: [SOUFRE], doses: [], cible: 'oïdium' }, false),
  cas('soufre mouillable 30 grammes par litre sur les tomates de E1, oïdium', m('soufre mouillable', 30, 'g/L', 'oïdium'), { produits: [SOUFRE], doses: [[30, 'g/L']], cible: 'oïdium' }),
  cas('savon noir 0,3 % sur les tomates de E1, pucerons noirs', m('savon noir', 0.3, '%', 'pucerons noirs'), { produits: [SAVON], doses: [[0.3, '%']], cible: 'pucerons noirs' }),
  cas('success 4 contre les pucerons noirs, tomates E1, 2 litres hectare', m('success 4', 2, 'L/ha', 'pucerons noirs'), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'pucerons noirs' }),
  cas('Paul a traité les tomates de E1 au success 4, deux litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { operateur: 'Paul' }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', operateur: 'Paul' }),
  cas('success 4 à 2 litres hectare dans 300 litres d’eau, tomates de E1, thrips', m('success 4', 2, 'L/ha', 'thrips'), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
  cas('traité 500 m² de tomates en E1, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { surface: 500 }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', surface: 500 }),
  cas('success 4 et bouillie bordelaise sur les tomates de E1, 2 kilos hectare, mildiou', m('success 4 et bouillie bordelaise', 2, 'kg/ha', 'mildiou'), { produits: [S.success, S.bordelaise], doses: [], cible: 'mildiou' }, false),
  cas('success 4 2 litres hectare et bouillie bordelaise 3 kilos hectare, tomates E1, mildiou', [m('success 4', 2, 'L/ha', 'mildiou'), m('bouillie bordelaise', 3, 'kg/ha', 'mildiou')], { produits: [S.success, S.bordelaise], doses: [[2, 'L/ha'], [3, 'kg/ha']], cible: 'mildiou', parProduit: { [S.success]: [2, 'L/ha'], [S.bordelaise]: [3, 'kg/ha'] } }),
  cas('2 litres hectare de success 4 et 3 kilos hectare de bouillie bordelaise sur mes tomates, mildiou', [m('success 4', 2, 'L/ha', 'mildiou'), m('bouillie bordelaise', 3, 'kg/ha', 'mildiou')], { produits: [S.success, S.bordelaise], doses: [[2, 'L/ha'], [3, 'kg/ha']], cible: 'mildiou', parProduit: { [S.success]: [2, 'L/ha'], [S.bordelaise]: [3, 'kg/ha'] } }),
  cas('success 4 et bouillie bordelaise, 2 litres hectare et 3 kilos hectare, tomates E1, mildiou', [m('success 4', 2, 'L/ha', 'mildiou'), m('bouillie bordelaise', 3, 'kg/ha', 'mildiou')], { produits: [S.success, S.bordelaise], doses: [], cible: 'mildiou' }, false),
  cas('mes tomates, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { zone: null }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
  cas('traité E1 au success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { espece: null }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
  cas('success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { espece: null, zone: null }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', cultures: [] }, false),
  cas('tomates de E1 planche 1, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { planches: ['1'] }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', planches: [D.planches[0]] }),
  cas('fraises du tunnel deux, planche 1, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { espece: 'fraises', zone: 'Tunnel 2', planches: ['1'] }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', cultures: [S.sFraise], planches: [EMPLACEMENT.t2p01] }),
  cas('la bouillie sur les tomates de E1, 2 kilos hectare, mildiou', m('bouillie', 2, 'kg/ha', 'mildiou'), { produits: [], doses: [[2, 'kg/ha']], cible: 'mildiou' }, false),
  // « decis » se choisit ; si l'assistant rend le nom entier de la seule fiche qui porte ce mot, elle est retenue (tests d'acceptation « cuivre », « soufre »).
  cas('decis sur les tomates de E1, 1 litre hectare, pucerons', m('decis', 1, 'L/ha', 'pucerons'), { produits: [DECIS], doses: [[1, 'L/ha']], cible: 'pucerons' }, false),
  cas('Karaté Zeon sur les tomates de E1, 1 litre hectare, pucerons', m('Karaté Zeon', 1, 'L/ha', 'pucerons'), { produits: [], doses: [[1, 'L/ha']], cible: 'pucerons' }, false),
  cas('bouillie bordelaise 3 kilos hectare sur E1 et les fraises, botrytis', [m('bouillie bordelaise', 3, 'kg/ha', 'botrytis', { espece: null }), m('bouillie bordelaise', 3, 'kg/ha', 'botrytis', F)], { produits: [S.bordelaise], doses: [[3, 'kg/ha']], cible: 'botrytis', cultures: [S.sTomate, S.sFraise] }),
  cas('2 kilos de bouillie bordelaise sur E1 et les fraises, botrytis', [m('bouillie bordelaise', 2, 'kg', 'botrytis', { espece: null }), m('bouillie bordelaise', 2, 'kg', 'botrytis', F)], { produits: [S.bordelaise], doses: [], cible: 'botrytis' }, false),
  cas('E1 planches 1 et 2, tomates, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { planches: ['1', '2'] }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips' }),
  cas('tomates de E1 sauf la planche 2, success 4, 2 litres hectare, thrips', m('success 4', 2, 'L/ha', 'thrips', { planches: ['1'] }), { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', planches: [D.planches[0]] }),
  cas('tomates E1, 1 200 grammes de soufre mouillable, oïdium', m('soufre mouillable', 1200, 'g', 'oïdium'), { produits: [SOUFRE], doses: [[1200, 'g']], cible: 'oïdium' }),
  cas('soufre mouillable 2 kilos 5 passages sur les tomates de E1, oïdium', m('soufre mouillable', 2, 'kg', 'oïdium'), { produits: [SOUFRE], doses: [[2, 'kg']], cible: 'oïdium' }),
  cas('soufre mouillable 2 kilos 50 sur les tomates de E1, oïdium', m('soufre mouillable', 2.5, 'kg', 'oïdium'), { produits: [SOUFRE], doses: [], cible: 'oïdium' }, false),
  cas('success 4, 2 litres hectare, thrips, tomates de E1 et fraises du tunnel deux', [m('success 4', 2, 'L/ha', 'thrips'), m('success 4', 2, 'L/ha', 'thrips', { espece: 'fraises', zone: 'Tunnel 2' })], { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', cultures: [S.sTomate, S.sFraise], fraisesPerennes: true }),
  cas('success 4, 2 litres hectare, thrips, E1 et tunnel 2 planche 1', [m('success 4', 2, 'L/ha', 'thrips', { espece: null }), m('success 4', 2, 'L/ha', 'thrips', { espece: null, zone: 'Tunnel 2', planches: ['1'] })], { produits: [S.success], doses: [[2, 'L/ha']], cible: 'thrips', cultures: [S.sTomate, S.sFraise] }),
  cas('traité les tomates de E1', m(null, null, null, null), { produits: [], doses: [], cible: '' }, false),
];

/** Un champ faux, comme un modèle qui complète de lui-même ; puis un champ absent. */
const FAUX: readonly Mots[] = [
  { dose: 0.2, doseUnite: 'L/ha' }, { dose: 25, doseUnite: 'kg' }, { dose: 2 }, { dose: 300, doseUnite: 'L' }, { dose: 2, doseUnite: 'kg/ha' }, { doseUnite: 'kg/ha' }, { doseUnite: 'g' }, { doseUnite: 'kg' }, { doseUnite: 'L/ha' }, { doseUnite: 'g/L' }, { surface: 999 }, { surface: 0.5 },
  { espece: 'radis' }, { espece: 'fraises' }, { espece: 'fraises', zone: 'Tunnel 2' }, { variete: 'Cœur de pigeon' }, { zone: 'Tunnel 2' }, { zone: 'Serre à légumes E' }, { planches: ['1'] }, { planches: ['3', '4'] }, { planches: ['2', '3'] }, { cote: 'droite', nombre: 1 }, { reste: true },
  { cible: 'cochenilles' }, { cible: 'traitement préventif' }, { operateur: 'Marcel' }, { produit: 'Decis Protech' }, { produit: 'Savon noir' }, { produit: 'Bouillie sulfocalcique' }, { produit: 'Success' },
];
const ABSENT: readonly Mots[] = ['espece', 'zone', 'planches', 'produit', 'dose', 'doseUnite', 'cible', 'operateur', 'surface'].map((c) => ({ [c]: null }));

let b: BancDicter;
let d: DonneesDictee;
beforeAll(async () => {
  b = await bancSaisies();
  const fiche = (pid: string, nom: string) => ajouterLigne(b, 'produit_phyto', { id: pid, ferme_id: FERME, nom_commercial: nom, numero_amm: null, substance_active: 'x', delai_avant_recolte_jours: 1, utilisable_en_bio: 1, dose_maximale: null });
  await fiche(SAVON, 'Savon noir');
  await fiche(SOUFRE, 'Soufre mouillable');
  await fiche(DECIS, 'Decis Protech');
  d = await lireDonnees(b.b.porte, FERME, JOUR, [JOUR]);
});
afterAll(() => {
  b.fermer();
});

/** Ce que « Valider » écrirait sans rien toucher ; null : bloqué. */
function ecrirait(phrase: string, modele: readonly Mots[]) {
  const r = verifierProposition({ actions: modele }, FERME_SERVEUR, { aujourdhui: JOUR, ici: null });
  if (!r.ok) throw new Error('hors schéma');
  let cle = 0;
  const lignes = preparerLignes(d, phrase, r.actions.map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle);
  const analyses = analyserTout({ d, aujourdhui: JOUR }, lignes);
  const bloque = analyses.some((a) => a.problemes.length > 0) || ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee: lignes, questions: [], aujourdhui: JOUR }).length > 0;
  return bloque ? null : analyses.flatMap((a) => a.ecritures.flatMap((e) => (e.sorte === 'traitement' ? [e.saisie] : [])));
}

function verifierInvariant(c: Cas, modele: readonly Mots[]): void {
  const ecrites = ecrirait(c.phrase, modele);
  if (ecrites !== null) {
    // Une culture ou une planche dite et oubliée resterait sans délai avant récolte.
    const [cultures, planches] = [ecrites.map((s) => (s.culture?.sorte === 'serie' ? s.culture.serieId : '')), ecrites.flatMap((s) => s.emplacementIds)];
    for (const x of c.dit.cultures ?? []) expect(cultures, `oubliée : ${c.phrase}`).toContain(x);
    for (const x of c.dit.planches ?? []) expect(planches, `oubliée : ${c.phrase}`).toContain(x);
  }
  for (const s of ecrites ?? []) {
    const quoi = `${c.phrase} ← ${JSON.stringify(modele.map(({ produit, dose, doseUnite, surface, cible, operateur }) => ({ produit, dose, doseUnite, surface, cible, operateur })))}`;
    expect(c.dit.produits, quoi).toContain(s.produit.id);
    expect(c.dit.doses, quoi).toContainEqual([s.dose.valeur, s.dose.unite]);
    expect(c.dit.cible, quoi).toBe(s.cible);
    expect(['', c.dit.operateur ?? ''], quoi).toContain(s.operateur);
    expect([...(c.dit.cultures ?? [S.sTomate]), ...(c.dit.fraisesPerennes === true ? ['sans série'] : [])], quoi).toContain(s.culture?.sorte === 'serie' ? s.culture.serieId : 'sans série');
    const permises = c.dit.planches ?? [D.planches[0], D.planches[1], ...((c.dit.cultures ?? []).includes(S.sFraise) ? [EMPLACEMENT.t2p01] : []), ...(c.dit.fraisesPerennes === true ? [EMPLACEMENT.t2p03] : [])];
    for (const e of s.emplacementIds) expect(permises, quoi).toContain(e);
    if (c.dit.parProduit !== undefined) expect(c.dit.parProduit[s.produit.id], quoi).toEqual([s.dose.valeur, s.dose.unite]);
    expect(c.dit.surface === undefined ? [48, 24] : [c.dit.surface], quoi).toContain(s.surfaceTraiteeM2);
  }
}

describe('T143b : rien n’entre au registre qui ne soit dit ou calculé', () => {
  it('au moins 25 phrases', () => {
    expect(CAS.length).toBeGreaterThanOrEqual(25);
  });
  it.each(CAS.map((c) => [c.phrase, c] as const))('« %s »', (_p, c) => {
    const juste = ecrirait(c.phrase, c.juste);
    expect(juste !== null, 'un tap, si le modèle est juste').toBe(c.unTap);
    verifierInvariant(c, c.juste);
    if (c.juste.length > 1) c.juste.forEach((_, i) => {
      verifierInvariant(c, c.juste.filter((_x, k) => k !== i));
    });
    for (const p of [...FAUX, ...ABSENT]) {
      c.juste.forEach((_, i) => {
        verifierInvariant(c, c.juste.map((x, k) => (k === i ? { ...x, ...p } : x)));
      });
      verifierInvariant(c, c.juste.map((x) => ({ ...x, ...p })));
    }
  });

  it('« sauf la planche 2 » et le modèle la compte quand même : retirée par le code', () => {
    const c = CAS.find((x) => x.phrase.includes('sauf'));
    expect(ecrirait(c?.phrase ?? '', [m('success 4', 2, 'L/ha', 'thrips')])?.map((s) => s.emplacementIds)).toEqual([[D.planches[0]]]);
  });
});
