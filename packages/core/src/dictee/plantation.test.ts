/**
 * Tests d'acceptation T142 — la dictée d'une plantation pérenne, vérifiée par le cœur.
 *
 * ── En plus du contrat de T105 (./test/contrat.ts) ──────────────────────────────────────────
 *
 * ActionModele : clés facultatives `annee` (entier de 1900 à 2100), `cote` ('droite' | 'gauche'),
 * `nombre` (entier ≥ 1), `reste` (booléen). Hors bornes ou autre type : 'hors_schema'.
 * FermeDictee : especes[].perenne ; emplacements[].surPlan ({ x, y, capDeg } | null, repère de la
 * ferme) et .occupee (plantation en place). Les rangs (sorte 'rang') y sont.
 * ActionProposee d'une espèce PÉRENNE plantée : `plantation: { precisionDate, datePlantation,
 * zoneId, groupe }` (groupe de `choisirPlanches`), `date` = datePlantation, `emplacementIds` = les
 * planches retenues ; problèmes 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches'
 * (alors emplacementIds vide, pour TOUS les groupes de la zone). « Le reste » se calcule sur toute
 * la phrase. Une espèce annuelle n'a pas de `plantation` : rien ne change pour elle.
 */
import { beforeAll, describe, expect, it } from 'vitest';

type Action = Readonly<Record<string, unknown>>;
interface Proposee {
  readonly type: string;
  readonly especeId: string | null;
  readonly emplacementIds: readonly string[];
  readonly date: string;
  readonly problemes: readonly string[];
  readonly plantation?: { readonly precisionDate: string; readonly datePlantation: string; readonly zoneId: string; readonly groupe: unknown };
}
type Resultat = { readonly ok: true; readonly actions: readonly Proposee[] } | { readonly ok: false; readonly erreur: string };

const CHEMIN = './index.ts';
let verifier: (brut: unknown, ferme: unknown, contexte: unknown) => Resultat;
beforeAll(async () => {
  verifier = ((await import(/* @vite-ignore */ CHEMIN)) as { verifierProposition: typeof verifier }).verifierProposition;
});

const nom = (i: number) => `r${String(i).padStart(2, '0')}`;
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => nom(de + i));

interface Options {
  readonly n?: number;
  readonly cap?: number;
  readonly occupees?: readonly number[];
  readonly nonPlacees?: readonly number[];
}
function ferme(o: Options = {}) {
  return {
    zones: [{ id: 'asp', nom: 'Asperges' }, { id: 't', nom: 'Tunnel' }],
    emplacements: [
      ...Array.from({ length: o.n ?? 20 }, (_, k) => k + 1).map((i) => ({
        id: nom(i),
        zoneId: 'asp',
        code: `R${String(i)}`,
        surPlan: o.nonPlacees?.includes(i) === true ? null : { x: 1.5 * i, y: 0, capDeg: o.cap ?? 0 },
        occupee: o.occupees?.includes(i) === true,
      })),
      { id: 't1', zoneId: 't', code: 'P1', surPlan: null, occupee: false },
    ],
    especes: [
      { id: 'asperge', nom: 'Asperge', perenne: true },
      { id: 'tomate', nom: 'Tomate', perenne: false },
    ],
    varietes: [],
    itineraires: [{ especeId: 'tomate', varieteId: null, rangsParPlanche: 1 }],
  };
}

function proposer(actions: readonly Action[], o: Options = {}): readonly Proposee[] {
  const r = verifier({ actions }, ferme(o), { aujourdhui: '2026-12-24', ici: null });
  expect(r.ok, r.ok ? '' : r.erreur).toBe(true);
  return r.ok ? r.actions : [];
}
const asperge = (p: Action): Action => ({ type: 'planter', espece: 'asperge', zone: 'Asperges', ...p });
/** « Les 13 rangs à droite ont été plantés en 2019, les rangs restants en 2022 ». */
const EXEMPLE = [asperge({ cote: 'droite', nombre: 13, annee: 2019, temps: 'passe' }), asperge({ reste: true, annee: 2022, temps: 'passe' })];

describe('T142 dictée : l’exemple de la règle 3', () => {
  it('8 à 20 en 2019, 1 à 7 en 2022, sans aucun problème (pas d’itinéraire exigé)', () => {
    const [a, b] = proposer(EXEMPLE);
    expect([a?.emplacementIds, a?.date, a?.problemes]).toEqual([suite(8, 20), '2019-01-01', []]);
    expect([b?.emplacementIds, b?.date, b?.problemes]).toEqual([suite(1, 7), '2022-01-01', []]);
    expect(a?.plantation).toMatchObject({ precisionDate: 'annee', datePlantation: '2019-01-01', zoneId: 'asp', groupe: { sorte: 'cote', cote: 'droite', nombre: 13 } });
    expect(b?.plantation).toMatchObject({ precisionDate: 'annee', datePlantation: '2022-01-01', zoneId: 'asp', groupe: { sorte: 'reste' } });
  });
  it('le reste n’inclut pas une planche déjà occupée par une plantation en place', () => {
    const [, b] = proposer(EXEMPLE, { occupees: [2] });
    expect(b?.emplacementIds).toEqual([nom(1), ...suite(3, 7)]);
  });
  it('rangs est-ouest : la question est posée, pour les deux groupes', () => {
    const p = proposer(EXEMPLE, { cap: 90 });
    expect(p.map((a) => [a.emplacementIds, a.problemes])).toEqual([[[], ['rangs_est_ouest']], [[], ['rangs_est_ouest']]]);
  });
  it('planche non placée : signalée, rien de choisi', () => {
    const p = proposer(EXEMPLE, { nonPlacees: [15] });
    expect(p.map((a) => [a.emplacementIds, a.problemes])).toEqual([[[], ['planches_non_placees']], [[], ['planches_non_placees']]]);
  });
  it('10 rangs seulement : « les 13 à droite » ne prend rien', () => {
    const p = proposer(EXEMPLE, { n: 10 });
    expect(p.map((a) => [a.emplacementIds, a.problemes])).toEqual([[[], ['trop_peu_de_planches']], [[], ['trop_peu_de_planches']]]);
  });
  it('rangs désignés par leur numéro, sans itinéraire : jamais « rangs_sans_planche » pour une pérenne', () => {
    const [a] = proposer([asperge({ rangs: [1, 2], annee: 2019 })]);
    expect([a?.emplacementIds, a?.problemes]).toEqual([[nom(1), nom(2)], []]);
  });
  it('toute la zone ; date complète dite par un jour : précision « jour »', () => {
    const [a] = proposer([asperge({ decalageJours: -10, temps: 'passe' })]);
    expect(a?.emplacementIds).toHaveLength(20);
    expect(a?.plantation).toMatchObject({ precisionDate: 'jour', datePlantation: '2026-12-14' });
  });
  it('une annuelle n’a pas de `plantation`', () => {
    const [a] = proposer([{ type: 'planter', espece: 'tomate', zone: 'Tunnel' }]);
    expect(a?.emplacementIds).toEqual(['t1']);
    expect(a?.plantation).toBeUndefined();
  });
  it.each([{ annee: 1700 }, { annee: '2019' }, { cote: 'haut' }, { nombre: 0 }, { nombre: 1.5 }, { reste: 'oui' }])('hors schéma : %o, tout est rejeté', (p) => {
    expect(verifier({ actions: [asperge(p)] }, ferme(), { aujourdhui: '2026-12-24', ici: null })).toEqual({ ok: false, erreur: 'hors_schema' });
  });
});
