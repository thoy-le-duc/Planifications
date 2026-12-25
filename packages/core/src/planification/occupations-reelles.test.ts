/**
 * Tests d'acceptation T157 — la place suit la vraie vie (docs/backlog/T157-place-reelle.md).
 *
 * ── Une seule fonction, exportée par @planif/core (index.ts) ─────────────────────────────────
 *
 * occupationsReelles({ occupations, journal, aujourdhui, closes? }) → occupations, mêmes ids, même
 *   ordre, chacune avec sa période réelle dans `reel` (à lire par `periodeOccupation`) et, au
 *   besoin, `aVerifier: true` (« peut-être encore occupée »). Pure : n'écrit rien, ne modifie pas
 *   son entrée, ne touche jamais à `prevuDu` / `prevuAu` (le prévu reste visible).
 *
 *   journal : les réalisés et récoltes BRUTS (corrections et annulations comprises) :
 *     { id, fermeId, serieId, type: 'realise' | 'recolte', etape: EtapeRealisee | null, date,
 *       horodatage, emplacementIds, remplaceSorte, remplaceEvenementId }
 *   closes : ids des séries terminées ou abandonnées (aucune réserve pour elles).
 *
 * Règles (séries seulement ; pérennes et couvertures inchangées) :
 *   - mise en place notée (plantation, semis direct) : remplace la date prévue ; la pépinière non ;
 *   - arrachage noté : la place est libre au plus tard le lendemain, sur les seules planches de la
 *     saisie (`emplacementIds`) ; saisie sans planche : rien n'est libéré sans réserve ;
 *   - fin prévue atteinte (au <= aujourd'hui) sans arrachage : `aVerifier` ;
 *   - récolte datée APRÈS l'arrachage : `aVerifier` (le plus sûr : quelque chose était encore là) ;
 *     datée avant, même notée après : sans effet ;
 *   - une saisie d'une autre ferme, d'une autre série, ou à la date illisible : sans effet.
 *
 * `placeLibre`, `bandePlanche`, `remplir` (cœur) : une occupation `aVerifier` n'est jamais rendue
 * libre sans le dire : soit la place reste prise, soit le résultat porte `aVerifier: true`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Emplacement, Occupation } from '../domaine/index.ts';
import { mesurer } from '../test/mesurer.ts';
import { detecterConflits } from './conflits.ts';
import { periodeOccupation } from './occupations.ts';
import { placeLibre } from './place-libre.ts';
import { bandePlanche, remplir } from './remplissage.ts';
import { alertesRotation } from './rotation.ts';

interface Saisie {
  id: string;
  fermeId: string;
  serieId: string;
  type: 'realise' | 'recolte';
  etape: string | null;
  date: string;
  horodatage: string;
  emplacementIds: readonly string[];
  remplaceSorte: 'correction' | 'annulation' | null;
  remplaceEvenementId: string | null;
}
type Reelle = Occupation & { readonly aVerifier?: boolean };
type Fonction = (e: { occupations: readonly Occupation[]; journal: readonly Saisie[]; aujourdhui: string; closes?: ReadonlySet<string> }) => readonly Reelle[];

let occupationsReelles: Fonction;
beforeAll(async () => {
  const m = (await import('../index.ts')) as unknown as Record<string, unknown>;
  occupationsReelles = (m.occupationsReelles ??
    (() => {
      throw new Error('T157 à créer : « occupationsReelles » dans @planif/core');
    })) as Fonction;
});

const planche = (id = 'p1', p: Record<string, unknown> = {}) =>
  ({ id, fermeId: 'f', supprimeLe: null, zoneId: 'z', code: id.toUpperCase(), sorte: 'planche', longueurM: 30, largeurM: 0.8, actifDu: '2020-01-01', actifAu: null, remplace: [], ...p }) as unknown as Emplacement;

/** Série prévue du 05/04/2027 au 07/06/2027, 30 m. */
const occ = (id = 'o1', emplacementId = 'p1', o: Record<string, unknown> = {}) =>
  ({
    id, fermeId: 'f', supprimeLe: null, emplacementId, occupant: { sorte: 'serie', serieId: 's' }, place: { unite: 'longueur', longueurM: 30 },
    positionM: null, prevuDu: '2027-04-05', prevuAu: '2027-06-07', reel: null, ...o,
  }) as unknown as Occupation;

let n = 0;
const saisie = (etape: string | null, date: string, s: Partial<Saisie> = {}): Saisie => {
  n += 1;
  return { id: `e${String(n).padStart(3, '0')}`, fermeId: 'f', serieId: 's', type: etape === null ? 'recolte' : 'realise', etape, date, horodatage: `2027-07-01T08:00:${String(n % 60).padStart(2, '0')}.000Z`, emplacementIds: ['p1', 'p2'], remplaceSorte: null, remplaceEvenementId: null, ...s };
};

const DEUX = () => [occ('o1', 'p1'), occ('o2', 'p2')];
const reelles = (journal: readonly Saisie[], aujourdhui = '2027-05-20', occupations: readonly Occupation[] = DEUX()) => occupationsReelles({ occupations, journal, aujourdhui });
const une = (journal: readonly Saisie[], aujourdhui = '2027-05-20'): Reelle => {
  const [o] = reelles(journal, aujourdhui, [occ()]);
  if (o === undefined) throw new Error('occupation perdue');
  return o;
};
const libre = (o: readonly Occupation[], du: string, au = du, id = 'p1') =>
  placeLibre(planche(id), o.filter((x) => x.emplacementId === id), { du, au }) as { libreCm: number; aVerifier?: boolean };
/** Jamais « 30 m libres » sans réserve. */
const jamaisLibreSansReserve = (r: { libreCm: number; aVerifier?: boolean }) => {
  expect(r.libreCm === 0 || r.aVerifier === true, `${String(r.libreCm)} cm dits libres sans réserve`).toBe(true);
};

describe('T157 : mise en place réelle', () => {
  it('planté 5 jours plus tôt : la place est prise dès le 31/03 ; le prévu reste', () => {
    const o = une([saisie('plantation', '2027-03-31')]);
    expect(periodeOccupation(o).du).toBe('2027-03-31');
    expect([o.prevuDu, o.prevuAu]).toEqual(['2027-04-05', '2027-06-07']);
    expect(libre([o], '2027-03-31').libreCm).toBe(0);
    expect(libre([o], '2027-03-30').libreCm).toBe(3000);
    // Une fin prévue avancée reste possible, jamais de plus de 5 jours.
    expect(libre([o], '2027-06-01').libreCm).toBe(0);
  });

  it('planté 5 jours plus tard : libre jusqu’au 09/04, occupée encore après la fin d’origine', () => {
    const o = une([saisie('plantation', '2027-04-10')], '2027-04-12');
    expect(periodeOccupation(o).du).toBe('2027-04-10');
    expect(libre([o], '2027-04-07').libreCm).toBe(3000);
    expect(libre([o], '2027-06-09').libreCm, 'la fin suit : jamais annoncée libre plus tôt').toBe(0);
  });

  it('semis direct noté : même règle ; la pépinière n’occupe rien', () => {
    expect(periodeOccupation(une([saisie('semis_direct', '2027-03-31')])).du).toBe('2027-03-31');
    expect(periodeOccupation(une([saisie('semis_pepiniere', '2027-02-01')])).du).toBe('2027-04-05');
  });

  it('récolte avant la mise en place prévue, sans mise en place notée : la culture est là', () => {
    expect(libre([une([saisie(null, '2027-04-02')])], '2027-04-02').libreCm).toBe(0);
  });
});

describe('T157 : arrachage noté', () => {
  it('arraché 20 jours plus tôt : libre le lendemain (19/05), sans réserve ; occupée la veille', () => {
    const o = une([saisie('arrachage', '2027-05-18')]);
    expect(['2027-05-18', '2027-05-19']).toContain(periodeOccupation(o).au);
    expect(o.prevuAu).toBe('2027-06-07');
    expect(libre([o], '2027-05-19', '2027-07-01')).toMatchObject({ libreCm: 3000 });
    expect(libre([o], '2027-05-19').aVerifier).not.toBe(true);
    expect(libre([o], '2027-05-17').libreCm).toBe(0);
  });

  it('plus de conflit avec ce qu’on plante le lendemain ; la bande le montre libre', () => {
    const [o] = reelles([saisie('arrachage', '2027-05-18')], '2027-05-20', [occ()]);
    const suivante = occ('n', 'p1', { occupant: { sorte: 'serie', serieId: 'autre' }, prevuDu: '2027-05-19', prevuAu: '2027-07-01' });
    expect(detecterConflits(planche(), [o as Occupation, suivante])).toEqual([]);
    expect(bandePlanche(planche(), [o as Occupation], '2027-05-19')).toMatchObject([{ sorte: 'libre', deCm: 0, aCm: 3000 }]);
  });

  it('une planche sur deux : l’autre reste occupée', () => {
    const o = reelles([saisie('arrachage', '2027-05-18', { emplacementIds: ['p1'] })]);
    expect(libre(o, '2027-05-19', '2027-05-19', 'p1').libreCm).toBe(3000);
    expect(libre(o, '2027-05-19', '2027-05-19', 'p2').libreCm).toBe(0);
    expect(periodeOccupation(o[1] as Occupation).au).toBe('2027-06-07');
  });

  it('puis l’autre planche, un autre jour : chacune sa date', () => {
    const o = reelles([saisie('arrachage', '2027-05-10', { emplacementIds: ['p1'] }), saisie('arrachage', '2027-05-18', { emplacementIds: ['p2'] })]);
    expect(libre(o, '2027-05-12', '2027-05-12', 'p1').libreCm).toBe(3000);
    expect(libre(o, '2027-05-12', '2027-05-12', 'p2').libreCm).toBe(0);
    expect(libre(o, '2027-05-19', '2027-05-19', 'p2').libreCm).toBe(3000);
  });

  it('arraché en retard : occupée jusqu’à l’arrachage, pas jusqu’à la fin prévue', () => {
    const o = une([saisie('arrachage', '2027-06-20')], '2027-06-25');
    expect(libre([o], '2027-06-15').libreCm).toBe(0);
    expect(libre([o], '2027-06-21')).toMatchObject({ libreCm: 3000 });
    expect(o.aVerifier).not.toBe(true);
  });

  it('arrachage annulé : l’occupation d’avant, à l’identique', () => {
    const a = saisie('arrachage', '2027-05-18');
    const annulation = saisie('arrachage', '2027-05-18', { remplaceSorte: 'annulation', remplaceEvenementId: a.id });
    expect(periodeOccupation(une([a, annulation]))).toEqual(periodeOccupation(une([])));
  });

  it('arrachage corrigé (date, puis planches) : la dernière correction seule compte', () => {
    const a = saisie('arrachage', '2027-05-18');
    const c = saisie('arrachage', '2027-05-25', { remplaceSorte: 'correction', remplaceEvenementId: a.id });
    expect(libre([une([a, c], '2027-05-26')], '2027-05-20').libreCm).toBe(0);
    expect(libre([une([a, c], '2027-05-26')], '2027-05-26').libreCm).toBe(3000);
    const c2 = saisie('arrachage', '2027-05-25', { remplaceSorte: 'correction', remplaceEvenementId: a.id, emplacementIds: ['p2'] });
    const o = reelles([a, c, c2], '2027-05-26');
    expect(libre(o, '2027-05-26', '2027-05-26', 'p1').libreCm).toBe(0);
  });

  it('récolte notée après l’arrachage mais datée d’avant : la place reste libre', () => {
    const o = une([saisie('arrachage', '2027-05-18'), saisie(null, '2027-05-17')]);
    expect(libre([o], '2027-05-20')).toMatchObject({ libreCm: 3000 });
    expect(o.aVerifier).not.toBe(true);
  });

  it('récolte datée après l’arrachage : plus « libre » sans réserve', () => {
    jamaisLibreSansReserve(libre([une([saisie('arrachage', '2027-05-18'), saisie(null, '2027-05-24')], '2027-05-25')], '2027-05-26'));
  });
});

describe('T157 : fin prévue dépassée sans arrachage', () => {
  it('peut-être encore occupée : jamais libre sans réserve, à partir du jour de la fin', () => {
    for (const aujourdhui of ['2027-06-07', '2027-06-08', '2027-09-01']) {
      const o = une([saisie('plantation', '2027-04-05')], aujourdhui);
      expect(o.aVerifier, aujourdhui).toBe(true);
      jamaisLibreSansReserve(libre([o], aujourdhui < '2027-06-10' ? '2027-06-10' : aujourdhui));
    }
  });

  it('même sans aucune saisie (jamais notée plantée)', () => {
    expect(une([], '2027-06-10').aVerifier).toBe(true);
  });

  it('pas encore dépassée : aucune réserve, la prévision vaut', () => {
    const o = une([], '2027-06-06');
    expect(o.aVerifier).not.toBe(true);
    expect(libre([o], '2027-06-07')).toMatchObject({ libreCm: 3000 });
  });

  it('série terminée ou abandonnée : aucune réserve', () => {
    const [o] = occupationsReelles({ occupations: [occ()], journal: [], aujourdhui: '2027-06-10', closes: new Set(['s']) });
    expect(o?.aVerifier).not.toBe(true);
  });

  it('bande et remplissage le disent aussi', () => {
    const o = [une([], '2027-06-10')];
    const bande = bandePlanche(planche(), o, '2027-06-10') as readonly { sorte: string; aVerifier?: boolean }[];
    expect(bande.filter((m) => m.sorte === 'libre' && m.aVerifier !== true)).toEqual([]);
    const r = remplir({ demandes: [{ cle: 'a', plants: 10 }], densite: { facon: 'rangs', rangs: 1, ecartementCm: 50 }, planches: [{ emplacement: planche(), occupations: o }], periode: { du: '2027-06-14', au: '2027-08-01' } });
    const reste = r.restes[0] as { aVerifier?: boolean } | undefined;
    expect(r.placements.length === 0 || reste?.aVerifier === true).toBe(true);
  });
});

describe('T157 : ce qui ne doit rien changer', () => {
  it('saisie d’une autre ferme ou d’une autre série : sans effet', () => {
    for (const s of [saisie('arrachage', '2027-05-18', { fermeId: 'voisine' }), saisie('arrachage', '2027-05-18', { serieId: 'autre' }), saisie('plantation', '2027-03-01', { fermeId: 'voisine' })]) {
      expect(periodeOccupation(une([s]))).toEqual({ du: '2027-04-05', au: '2027-06-07' });
    }
  });

  it('date illisible ou saisie sans planche : pas d’erreur, rien de libéré', () => {
    expect(libre([une([saisie('arrachage', 'hier')])], '2027-05-20').libreCm).toBe(0);
    const o = une([saisie('arrachage', '2027-05-18', { emplacementIds: [] })]);
    jamaisLibreSansReserve(libre([o], '2027-05-20'));
  });

  it('pérenne (T154) et couverture : inchangées, sans réserve ; dates réelles déjà notées gardées', () => {
    const perenne = occ('pl', 'p1', { occupant: { sorte: 'plantation', plantationId: 'x' }, prevuDu: '2019-01-01', prevuAu: '9999-12-31' });
    const arrachee = occ('pa', 'p1', { occupant: { sorte: 'plantation', plantationId: 'y' }, prevuDu: '2019-01-01', prevuAu: '9999-12-31', reel: { du: '2019-01-01', au: '2027-03-01' } });
    const bache = occ('c', 'p1', { occupant: { sorte: 'couverture', evenementId: 'ev' } });
    const r = reelles([saisie('arrachage', '2027-05-18')], '2027-09-01', [perenne, arrachee, bache]);
    expect(r.map(periodeOccupation)).toEqual([perenne, arrachee, bache].map(periodeOccupation));
    expect(r.filter((o) => o.aVerifier === true)).toEqual([]);
    const notee = occ('k', 'p1', { reel: { du: '2027-04-01', au: null } });
    expect(periodeOccupation(reelles([], '2027-05-01', [notee])[0] as Occupation).du).toBe('2027-04-01');
  });

  it('entrée non modifiée, ids et ordre gardés ; gouttière : les pains se libèrent', () => {
    const entree = [occ('o2', 'g', { place: { unite: 'places', nombrePlaces: 14 } }), occ('o1', 'p1')];
    const avant = JSON.stringify(entree);
    const r = reelles([saisie('arrachage', '2027-05-18', { emplacementIds: ['g'] })], '2027-05-20', entree);
    expect(JSON.stringify(entree)).toBe(avant);
    expect(r.map((o) => o.id)).toEqual(['o2', 'o1']);
    const g = planche('g', { sorte: 'gouttiere', longueurM: 20, nombrePains: 20, nombrePlaces: null });
    expect(placeLibre(g, [r[0] as Occupation], { du: '2027-05-19', au: '2027-05-19' })).toMatchObject({ unite: 'places', libre: 20 });
  });

  it('grande ferme : 3 000 occupations et 10 000 saisies en moins de 100 ms', () => {
    const occupations = Array.from({ length: 3000 }, (_, i) => occ(`o${String(i)}`, `p${String(i % 400)}`, { occupant: { sorte: 'serie', serieId: `s${String(i)}` } }));
    const journal = Array.from({ length: 10_000 }, (_, i) => saisie(i % 2 === 0 ? 'plantation' : null, '2027-04-05', { serieId: `s${String(i % 3000)}`, emplacementIds: [`p${String((i % 3000) % 400)}`] }));
    const { mediane, detail, resultat } = mesurer(() => occupationsReelles({ occupations, journal, aujourdhui: '2027-05-01' }), { echauffement: 3, borneMs: 100 });
    expect(resultat).toHaveLength(3000);
    expect(mediane, detail).toBeLessThan(100);
  });
});

describe('T157 : la rotation suit les dates réelles', () => {
  it('prévue jusqu’en janvier 2027, arrachée en décembre 2026 : l’année retenue est 2026', () => {
    const chou = occ('h', 'p1', { prevuDu: '2026-10-01', prevuAu: '2027-01-15' });
    const [o] = reelles([saisie('arrachage', '2026-12-20', { emplacementIds: ['p1'] })], '2027-02-01', [chou]);
    const alertes = (occupation: Occupation) =>
      alertesRotation(
        { espece: { id: 'e' as never, familleId: 'fa' as never, delaisRetour: { minimalAns: 4, conseilleAns: 4 } }, famille: null },
        { id: 'p1' as never, zoneId: 'z' as never, remplace: [] },
        2030,
        { occupations: [{ occupation, especeId: 'e' as never, familleId: 'fa' as never }], assolements: [], saisons: [] },
        { zones: [{ id: 'z' as never, zoneParenteId: null }], emplacements: [{ id: 'p1' as never, zoneId: 'z' as never, remplace: [] }] },
      );
    expect(alertes(chou), 'd’après le prévu : écart de 3 ans').not.toEqual([]);
    expect(alertes(o as Occupation), 'd’après le réel : écart de 4 ans').toEqual([]);
  });
});
