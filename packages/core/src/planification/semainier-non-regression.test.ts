/**
 * T129 — non-régression du semainier : accélérer le calcul sans changer un seul résultat.
 * Les attendus ont été relevés sur le calcul d'avant l'accélération, puis écrits ici.
 * Une ligne par tâche, dans l'ordre rendu :
 *   « date étape|type#indice cible emplacements [R<jours de retard>] [<minutes>min] ».
 */
import { describe, expect, it } from 'vitest';
import { dateDepuisJourAbsolu, jourAbsolu, semaineIso } from '../dates/index.ts';
import type { DateCalendaire } from '../dates/index.ts';
import type { DatesPrevuesSerie, Id, TravailPrevu } from '../domaine/index.ts';
import { PLAFONDS_TRAVAUX } from '../saisies/travaux.ts';
import { semainier } from './semainier.ts';
import type { CampagneSemainier, EmplacementConcerne, InterventionRealisee, RealisesSemainier, SerieSemainier, TacheSemainier } from './semainier.ts';

const d = (s: string): DateCalendaire => s as DateCalendaire;
const emp = (zone: string, code: string): EmplacementConcerne => ({ id: code as Id<'Emplacement'>, code, zone });
const P9 = emp('Tunnel 2', 'T2-P9');
const P10 = emp('Tunnel 2', 'T2-P10');
const Q1 = emp('Tunnel 10', 'T10-P1');

function travail(t: Partial<TravailPrevu> & Pick<TravailPrevu, 'type' | 'decalageJours'>): TravailPrevu {
  return { categorie: 'entretien', repere: 'mise_en_place', repetition: null, outil: null, produit: null, tempsEstime: null, ...t };
}
const tous = (n: number, repereFin: 'debut_recolte' | 'fin_recolte' = 'fin_recolte') => ({ tousLesJours: n, repereFin });

function dates(miseEnPlace: string, debutRecolte: string, finRecolte: string, semisPepiniere?: string): DatesPrevuesSerie {
  return {
    ...(semisPepiniere === undefined ? {} : { semisPepiniere: d(semisPepiniere) }),
    miseEnPlace: d(miseEnPlace),
    debutRecolte: d(debutRecolte),
    finRecolte: d(finRecolte),
  };
}

function serie(id: string, datesPrevues: DatesPrevuesSerie, autres: Partial<SerieSemainier> = {}): SerieSemainier {
  return {
    id: id as Id<'Serie'>,
    statut: 'en_cours',
    mode: 'plant_maison',
    culture: 'Laitue',
    variete: null,
    datesPrevues,
    taille: { unite: 'longueur', longueurM: 50 },
    emplacements: [P10, P9],
    ...autres,
  };
}

const fait = (date: string, type: string, occurrenceVisee?: string): InterventionRealisee => ({
  date: d(date),
  categorie: 'entretien',
  type,
  ...(occurrenceVisee === undefined ? {} : { occurrenceVisee: d(occurrenceVisee) }),
});

function realises(
  interventions: Record<string, InterventionRealisee[]> = {},
  series: Record<string, Record<string, DateCalendaire>> = {},
): RealisesSemainier {
  const parSerie = <T>(o: Record<string, T>): Map<Id<'Serie'>, T> => new Map(Object.entries(o).map(([id, v]) => [id as Id<'Serie'>, v]));
  return { series: parSerie(series), campagnes: new Map(), interventions: parSerie(interventions) };
}

function ligne(t: TacheSemainier): string {
  const cible = t.cible.sorte === 'serie' ? t.cible.serieId : t.cible.campagneId;
  const quoi = t.etape === 'travail' ? `${t.travail.type}#${String(t.travail.indice)}` : t.etape;
  const retard = t.enRetard ? ` R${String(t.joursDeRetard)}` : '';
  const temps = t.etape === 'travail' && t.tempsEstimeMinutes !== null ? ` ${String(t.tempsEstimeMinutes)}min` : '';
  return `${t.datePrevue} ${quoi} ${cible} ${t.emplacements.map((e) => e.code).join(',') || '-'}${retard}${temps}`;
}

describe('T129 : le semainier rend les mêmes résultats', () => {
  it('semaine 53 et passage d’année : répétitions tous les 1, 3 et 7 jours, retards, travaux faits', () => {
    const travaux = [
      travail({ type: 'voile', decalageJours: 0, repetition: tous(1), tempsEstime: { minutes: 2, par: 'planche' } }),
      travail({ type: 'arrosage', decalageJours: 0, repetition: tous(3), tempsEstime: { minutes: 29, par: 'cent_metres' } }),
      travail({ type: 'tour', decalageJours: 2, repetition: tous(7) }),
      travail({ type: 'compost', decalageJours: -21 }),
    ];
    const periode = dates('2026-12-14', '2027-01-11', '2027-01-25', '2026-11-16');
    const series = [serie('a', periode, { travauxPrevus: travaux }), serie('b', periode, { travauxPrevus: travaux, emplacements: [Q1] })];
    const r = realises(
      {
        a: [fait('2026-12-24', 'voile'), fait('2026-12-30', 'arrosage', '2026-12-26'), fait('2026-11-23', 'compost')],
        b: [fait('2027-01-01', 'voile'), fait('2026-12-19', 'tour')],
      },
      { a: { miseEnPlace: d('2026-12-14') } },
    );
    expect(semainier({ annee: 2026, semaine: 53 }, series, [], r, d('2026-12-30')).map(ligne)).toMatchInlineSnapshot(`
      [
        "2026-11-16 semis_pepiniere b T10-P1 R44",
        "2026-11-23 compost#3 b T10-P1 R37",
        "2026-12-23 tour#2 a T2-P9,T2-P10 R7",
        "2026-12-23 tour#2 b T10-P1 R7",
        "2026-12-29 voile#0 a T2-P9,T2-P10 R1 4min",
        "2026-12-29 arrosage#1 a T2-P9,T2-P10 R1 15min",
        "2026-12-29 arrosage#1 b T10-P1 R1 15min",
        "2026-12-30 voile#0 a T2-P9,T2-P10 4min",
        "2026-12-30 tour#2 a T2-P9,T2-P10",
        "2026-12-30 tour#2 b T10-P1",
        "2026-12-31 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-01 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-01 arrosage#1 a T2-P9,T2-P10 15min",
        "2027-01-01 arrosage#1 b T10-P1 15min",
        "2027-01-02 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-02 voile#0 b T10-P1 2min",
        "2027-01-03 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-03 voile#0 b T10-P1 2min",
      ]
    `);
    expect(semainier({ annee: 2027, semaine: 1 }, series, [], r, d('2026-12-30')).map(ligne)).toMatchInlineSnapshot(`
      [
        "2026-11-16 semis_pepiniere b T10-P1 R44",
        "2026-11-23 compost#3 b T10-P1 R37",
        "2026-12-23 tour#2 a T2-P9,T2-P10 R7",
        "2026-12-23 tour#2 b T10-P1 R7",
        "2026-12-29 voile#0 a T2-P9,T2-P10 R1 4min",
        "2026-12-29 arrosage#1 a T2-P9,T2-P10 R1 15min",
        "2026-12-29 arrosage#1 b T10-P1 R1 15min",
        "2027-01-04 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-04 arrosage#1 a T2-P9,T2-P10 15min",
        "2027-01-04 voile#0 b T10-P1 2min",
        "2027-01-04 arrosage#1 b T10-P1 15min",
        "2027-01-05 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-05 voile#0 b T10-P1 2min",
        "2027-01-06 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-06 tour#2 a T2-P9,T2-P10",
        "2027-01-06 voile#0 b T10-P1 2min",
        "2027-01-06 tour#2 b T10-P1",
        "2027-01-07 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-07 arrosage#1 a T2-P9,T2-P10 15min",
        "2027-01-07 voile#0 b T10-P1 2min",
        "2027-01-07 arrosage#1 b T10-P1 15min",
        "2027-01-08 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-08 voile#0 b T10-P1 2min",
        "2027-01-09 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-09 voile#0 b T10-P1 2min",
        "2027-01-10 voile#0 a T2-P9,T2-P10 4min",
        "2027-01-10 arrosage#1 a T2-P9,T2-P10 15min",
        "2027-01-10 voile#0 b T10-P1 2min",
        "2027-01-10 arrosage#1 b T10-P1 15min",
      ]
    `);
  });

  it('plafond d’occurrences : les premières seulement, la dernière reste en retard', () => {
    const series = [serie('p', dates('2027-01-04', '2027-02-01', '2035-01-01'), { travauxPrevus: [travail({ type: 'arrosage', decalageJours: 0, repetition: tous(1) })] })];
    const fin = dateDepuisJourAbsolu(jourAbsolu(d('2027-01-04')) + PLAFONDS_TRAVAUX.occurrences - 1);
    const { annee, semaine } = semaineIso(fin);
    const aLaFin = semainier({ annee, semaine }, series, [], realises(), fin).map(ligne);
    expect([fin, ...aLaFin]).toMatchInlineSnapshot(`
      [
        "2029-09-29",
        "2027-01-04 plantation p T2-P9,T2-P10 R999",
        "2029-09-28 arrosage#0 p T2-P9,T2-P10 R1",
        "2029-09-29 arrosage#0 p T2-P9,T2-P10",
      ]
    `);
    expect(semainier({ annee: 2034, semaine: 10 }, series, [], realises(), d('2034-03-08')).map(ligne)).toMatchInlineSnapshot(`
      [
        "2027-01-04 plantation p T2-P9,T2-P10 R2620",
        "2029-09-29 arrosage#0 p T2-P9,T2-P10 R1621",
      ]
    `);
    expect(semainier({ annee: 2026, semaine: 40 }, series, [], realises(), d('2026-10-01'))).toEqual([]);
  });

  it('ordre des tâches : zones et planches en ordre naturel, sans emplacement en dernier, étapes, travaux, campagnes', () => {
    const semer = travail({ type: 'preparer', decalageJours: 0 });
    const jour = dates('2027-05-10', '2027-06-07', '2027-06-21');
    const series = [
      serie('z-sans', jour, { emplacements: [] }),
      serie('y-sans', jour, { emplacements: [], travauxPrevus: [semer] }),
      serie('dix', jour, { emplacements: [P10] }),
      serie('neuf', jour, { emplacements: [P9, P9], travauxPrevus: [semer, travail({ type: 'binage', decalageJours: 0, tempsEstime: { minutes: 7, par: 'planche' } })] }),
      serie('zero-neuf', jour, { emplacements: [emp('Tunnel 2', 'T2-P09')] }),
      serie('loin', jour, { emplacements: [Q1, P10], mode: 'semis_direct' }),
      serie('arrache', dates('2027-03-01', '2027-04-01', '2027-05-10'), { emplacements: [P9] }),
      serie('vieux', dates('2027-02-01', '2027-03-01', '2027-04-01', '2027-01-04'), { emplacements: [Q1], statut: 'prevue' }),
      serie('fini', jour, { statut: 'terminee' as SerieSemainier['statut'] }),
    ];
    const campagnes: CampagneSemainier[] = [
      { id: 'kiwi' as Id<'Campagne'>, culture: 'Kiwi', variete: null, debutRecoltePrevu: d('2027-05-10'), finRecoltePrevue: d('2027-06-01'), nombrePlants: 4, emplacements: [P9] },
      { id: 'asperge' as Id<'Campagne'>, culture: 'Asperge', variete: null, debutRecoltePrevu: d('2027-04-01'), finRecoltePrevue: d('2027-05-01'), nombrePlants: 4, emplacements: [P9] },
    ];
    expect(semainier({ annee: 2027, semaine: 19 }, series, campagnes, realises(), d('2027-05-10')).map(ligne)).toMatchInlineSnapshot(`
      [
        "2027-01-04 semis_pepiniere vieux T10-P1 R126",
        "2027-03-01 plantation arrache T2-P9 R70",
        "2027-05-10 arrachage arrache T2-P9",
        "2027-05-10 preparer#0 neuf T2-P9,T2-P9",
        "2027-05-10 binage#1 neuf T2-P9,T2-P9 7min",
        "2027-05-10 plantation neuf T2-P9,T2-P9",
        "2027-05-10 plantation zero-neuf T2-P09",
        "2027-05-10 debut_recolte kiwi T2-P9",
        "2027-05-10 plantation dix T2-P10",
        "2027-05-10 semis_direct loin T2-P10,T10-P1",
        "2027-05-10 preparer#0 y-sans -",
        "2027-05-10 plantation y-sans -",
        "2027-05-10 plantation z-sans -",
      ]
    `);
  });

  it('réalisés : dates recalées, occurrences caduques, semis pépinière d’un semis direct ignoré', () => {
    const travaux = [
      travail({ type: 'grelinette', decalageJours: -10 }),
      travail({ type: 'desherbage', decalageJours: -7, repetition: tous(7, 'debut_recolte') }),
    ];
    const series = [
      serie('r', dates('2027-05-03', '2027-05-31', '2027-06-14'), { travauxPrevus: travaux, mode: 'semis_direct' }),
    ];
    const r = realises({}, { r: { semisPepiniere: d('2027-04-01'), miseEnPlace: d('2027-05-07') } });
    expect(semainier({ annee: 2027, semaine: 20 }, series, [], r, d('2027-05-19')).map(ligne)).toMatchInlineSnapshot(`
      [
        "2027-05-14 desherbage#1 r T2-P9,T2-P10 R5",
        "2027-05-21 desherbage#1 r T2-P9,T2-P10",
      ]
    `);
  });

  it('aucune mémoire entre deux appels : des données modifiées donnent le nouveau résultat', () => {
    const emplacement = { id: 'm' as Id<'Emplacement'>, code: 'T2-P1', zone: 'Tunnel 2' };
    const prevues = { ...dates('2027-05-10', '2027-06-07', '2027-06-21') };
    const series = [serie('m', prevues, { emplacements: [emplacement] }), serie('n', prevues, { emplacements: [P9] })];
    const appel = () => semainier({ annee: 2027, semaine: 19 }, series, [], realises(), d('2027-05-10')).map(ligne);
    expect(appel()).toEqual(['2027-05-10 plantation m T2-P1', '2027-05-10 plantation n T2-P9']);
    emplacement.code = 'T2-P12';
    prevues.miseEnPlace = d('2027-05-11');
    expect(appel()).toEqual(['2027-05-11 plantation n T2-P9', '2027-05-11 plantation m T2-P12']);
  });
});
