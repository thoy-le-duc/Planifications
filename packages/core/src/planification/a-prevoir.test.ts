/**
 * T120 — « À prévoir » : les semis et plantations d'une période, et le total par culture et
 * variété. Quantités en entiers (T05) ; grammes (dixièmes), graines et plants ne se mélangent
 * jamais ; une série dont une donnée manque est listée à part, jamais comptée zéro.
 */
import { describe, expect, it } from 'vitest';
import type { DateCalendaire } from '../dates/index.ts';
import type { Id } from '../domaine/index.ts';
import { aPrevoir, type SerieAPrevoir } from './a-prevoir.ts';
import type { ItineraireBesoins } from './besoins.ts';

const jour = (d: string) => d as DateCalendaire;
const avril = { du: jour('2027-04-01'), au: jour('2027-04-30') };

/** Semis direct au mètre : 1 rang, 101 graines au mètre, sur 1 m → 101 graines ; PMG 1,234 g → ⌈1,246…⌉ = 2 dg. */
const carotte = (pmgMg: number | null): ItineraireBesoins => ({
  mode: 'semis_direct',
  facon: 'metre_lineaire',
  densite: { facon: 'metre_lineaire', rangsParPlanche: 1, grainesParMetre: 101 },
  margeSecurite: 0,
  pmgMg,
});

const tomate: ItineraireBesoins = {
  mode: 'plant_maison',
  densite: { facon: 'ecartement', rangsParPlanche: 1, ecartementSurRangCm: 50 },
  grainesParMotte: 1,
  plantsParMotte: 1,
  germination: 100,
  pertePepiniere: 0,
  alveolesParPlaque: null,
  margeSecurite: 10,
  pmgMg: 3000,
};

let n = 0;
function serie(partiel: Partial<SerieAPrevoir>): SerieAPrevoir {
  n += 1;
  return {
    serieId: `s${String(n)}` as Id<'Serie'>,
    especeId: 'carotte' as Id<'Espece'>,
    varieteId: 'nantaise' as Id<'Variete'>,
    mode: 'semis_direct',
    itineraire: carotte(1234),
    etendue: 100,
    semisPepiniere: null,
    miseEnPlace: jour('2027-04-12'),
    faites: new Set(),
    ...partiel,
  };
}

describe('aPrevoir', () => {
  it('additionne deux séries de carottes de la période, chaque poids arrondi comme T05 (4 dg, pas 3)', () => {
    const r = aPrevoir([serie({}), serie({ miseEnPlace: jour('2027-04-26') })], avril);
    expect(r.operations.map((o) => [o.sorte, o.date, o.semaine.semaine, o.graines, o.poidsDg])).toEqual([
      ['semis_direct', '2027-04-12', 15, 101, 2],
      ['semis_direct', '2027-04-26', 17, 101, 2],
    ]);
    expect(r.totaux).toEqual([{ especeId: 'carotte', varieteId: 'nantaise', poidsDg: 4, graines: 202, series: 2, incompletes: 0 }]);
  });

  it('les bornes de la période sont comprises, le reste est hors liste', () => {
    const r = aPrevoir(
      ['2027-03-31', '2027-04-01', '2027-04-30', '2027-05-01'].map((d) => serie({ miseEnPlace: jour(d) })),
      avril,
    );
    expect(r.operations.map((o) => o.date)).toEqual(['2027-04-01', '2027-04-30']);
  });

  it('passage du 31 décembre : la semaine 53 de 2026 reste en décembre, janvier commence au 1er', () => {
    const series = ['2026-12-31', '2027-01-01'].map((d) => serie({ miseEnPlace: jour(d) }));
    const decembre = aPrevoir(series, { du: jour('2026-12-01'), au: jour('2026-12-31') });
    expect(decembre.operations.map((o) => [o.date, o.semaine])).toEqual([['2026-12-31', { annee: 2026, semaine: 53 }]]);
    const janvier = aPrevoir(series, { du: jour('2027-01-01'), au: jour('2027-01-31') });
    expect(janvier.operations.map((o) => [o.date, o.semaine])).toEqual([['2027-01-01', { annee: 2026, semaine: 53 }]]);
  });

  it('plant maison : le semis en pépinière (graines, grammes) et la plantation (plants) sont deux lignes, jamais additionnées', () => {
    const s = serie({
      especeId: 'tomate' as Id<'Espece'>,
      varieteId: null,
      mode: 'plant_maison',
      itineraire: tomate,
      etendue: 1000,
      semisPepiniere: jour('2027-04-02'),
      miseEnPlace: jour('2027-04-28'),
    });
    const r = aPrevoir([s], avril);
    // 1 000 cm ÷ 50 = 20 mottes en place, 22 avec la marge ; 22 graines × 3 mg = 66 mg → 1 dg.
    expect(r.operations.map((o) => [o.sorte, o.graines, o.poidsDg, o.plants])).toEqual([
      ['semis_pepiniere', 22, 1, undefined],
      ['plantation', undefined, undefined, 22],
    ]);
    expect(r.totaux).toEqual([{ especeId: 'tomate', varieteId: null, poidsDg: 1, graines: 22, plants: 22, series: 1, incompletes: 0 }]);
  });

  it('plants achetés : le total est ce qu’il faut commander', () => {
    const r = aPrevoir(
      [serie({ mode: 'plant_achete', itineraire: { mode: 'plant_achete', densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 50 }, margeSecurite: 10 }, etendue: 1000 })],
      avril,
    );
    expect(r.operations.map((o) => [o.sorte, o.plants])).toEqual([['plantation', 44]]);
  });

  it('une série sans itinéraire ou sans longueur est listée à part, jamais comptée zéro', () => {
    const r = aPrevoir([serie({}), serie({ itineraire: null }), serie({ etendue: 0 })], avril);
    expect(r.totaux).toEqual([{ especeId: 'carotte', varieteId: 'nantaise', poidsDg: 2, graines: 101, series: 1, incompletes: 2 }]);
    expect(r.incompletes.map((o) => o.manque)).toEqual(['quantite', 'quantite']);
    expect(r.operations.filter((o) => o.manque === null)).toHaveLength(1);
    expect(r.incompletes.every((o) => o.graines === undefined && o.poidsDg === undefined && o.plants === undefined)).toBe(true);
  });

  it('aucune série complète : le total ne donne aucun chiffre', () => {
    const r = aPrevoir([serie({ itineraire: null })], avril);
    expect(r.totaux).toEqual([{ especeId: 'carotte', varieteId: 'nantaise', series: 0, incompletes: 1 }]);
  });

  it('poids inconnu : les graines sont comptées, aucun total en grammes (il serait trop faible)', () => {
    const r = aPrevoir([serie({}), serie({ itineraire: carotte(null) })], avril);
    expect(r.totaux).toEqual([{ especeId: 'carotte', varieteId: 'nantaise', graines: 202, series: 2, incompletes: 0 }]);
  });

  it('ce qui est déjà semé ou planté n’est plus à prévoir', () => {
    const r = aPrevoir(
      [serie({ faites: new Set(['semis_direct']) }), serie({ mode: 'plant_maison', itineraire: tomate, semisPepiniere: jour('2027-04-02'), faites: new Set(['semis_pepiniere']) })],
      avril,
    );
    expect(r.operations.map((o) => o.sorte)).toEqual(['plantation']);
    expect(r.faites).toBe(2);
  });
});
