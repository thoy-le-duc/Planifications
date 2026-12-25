/**
 * T157 — le journal de toute la ferme, lu dans l'index, dit la même chose que chaque saisie ouverte une à une :
 * journaux tirés au hasard (graine fixe), corrections, annulations et changements de série compris. Et il
 * n'ouvre presque rien : la base n'est pas tenue pendant qu'un « Fait » attend.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { occupationsReelles, type EtapeRealisee, type Id, type Occupation } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { lireJournalDeFerme, lireJournalDesPlanches, lireJournalReel } from './journal-reel.ts';

const FERME = 'f1';
let base: BaseMemoire;
let porte: PorteDonnees;
beforeEach(() => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  porte = creerPorte(base, { utilisateurId: 'u' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
});
afterEach(() => {
  base.fermer();
});

/** Suite pseudo-aléatoire (mulberry32). */
function hasard(graine: number): () => number {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SERIES = Array.from({ length: 30 }, (_, i) => ({ id: `s${String(i)}`, planches: i % 3 === 0 ? [`p${String(i)}`, `q${String(i)}`] : [`p${String(i % 12)}`] }));
/** `annee` : 2020, séries anciennes ; 2099, encore d'actualité. */
const occupations = (annee: number): Occupation[] =>
  SERIES.flatMap(({ id, planches }) =>
    planches.map((p) => ({ id: `${id}-${p}`, fermeId: FERME, supprimeLe: null, emplacementId: p, occupant: { sorte: 'serie', serieId: id }, place: { unite: 'longueur', longueurM: 30 }, positionM: null, prevuDu: `${String(annee)}-04-05`, prevuAu: `${String(annee)}-06-07`, reel: null }) as unknown as Occupation),
  );

function remplir(graine: number, annee: number, fermeId = FERME): void {
  const alea = hasard(graine);
  const parmi = <T,>(l: readonly T[]): T => l[Math.floor(alea() * l.length)] as T;
  const ecrits: { id: string; serie: (typeof SERIES)[number]; type: string }[] = [];
  for (let i = 0; i < 160; i++) {
    const visee = alea() < 0.3 && ecrits.length > 0 ? parmi(ecrits) : null;
    const serie = visee === null || alea() < 0.1 ? parmi(SERIES) : visee.serie;
    const type = visee?.type ?? parmi(['realise', 'realise', 'recolte']);
    const etape = parmi(['plantation', 'semis_pepiniere', 'arrachage', 'arrachage']);
    // L'appli note une plantation ou une récolte sur toutes les planches, un arrachage sur une ou plusieurs.
    const planches = serie.planches.length === 1 || type === 'recolte' || etape !== 'arrachage' ? serie.planches : parmi([serie.planches, serie.planches.slice(0, 1), serie.planches.slice(1)]);
    const id = `${fermeId}-e${String(i).padStart(3, '0')}`;
    base.recevoir(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, serie_id, emplacement_ids, detail, remplace_sorte, remplace_evenement_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, fermeId, type, `${String(annee)}-0${String(3 + Math.floor(alea() * 5))}-${String(10 + Math.floor(alea() * 18))}`, `${String(annee)}-08-01T08:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`, serie.id, JSON.stringify(planches), JSON.stringify(type === 'realise' ? { etape } : { quantite: 1 }), visee === null ? null : alea() < 0.6 ? 'correction' : 'annulation', visee?.id ?? null],
    );
    ecrits.push({ id, serie, type });
  }
}
const lignes = (o: readonly Occupation[]) => o.map((x) => ({ serie_id: x.occupant.sorte === 'serie' ? x.occupant.serieId : null, emplacement_id: x.emplacementId, prevu_au: x.prevuAu }));

describe('T157 : le journal de la ferme, lu dans l’index', () => {
  it.each([2020, 2099])('mêmes périodes et mêmes réserves que chaque saisie ouverte (séries de %i)', async (annee) => {
    for (let graine = 1; graine <= 25; graine++) {
      base.fermer();
      base = creerBaseMemoire(SCHEMA_LOCAL);
      porte = creerPorte(base, { utilisateurId: 'u' as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
      remplir(graine, annee);
      remplir(graine + 100, annee, 'voisine');
      const o = occupations(annee);
      const calcul = (saisies: Parameters<typeof occupationsReelles>[0]['journal']) =>
        occupationsReelles({ occupations: o, journal: saisies, aujourdhui: `${String(annee)}-07-15` }).map((x) => ({ id: x.id, reel: x.reel, arracheeLe: x.arracheeLe, aVerifier: x.aVerifier }));
      const ouvert = await lireJournalReel(porte, FERME, SERIES.map((s) => s.id));
      const brut = base
        .lireDirect<Record<'id' | 'serie_id' | 'type' | 'date' | 'horodatage' | 'detail' | 'emplacement_ids', string> & { remplace_sorte: 'correction' | 'annulation' | null; remplace_evenement_id: string | null }>('SELECT * FROM evenement WHERE ferme_id = ?', [FERME])
        .map((e) => ({ id: e.id, fermeId: FERME, serieId: e.serie_id, type: e.type === 'recolte' ? ('recolte' as const) : ('realise' as const), etape: (JSON.parse(e.detail) as { etape?: EtapeRealisee }).etape ?? null, date: e.date, horodatage: e.horodatage, emplacementIds: JSON.parse(e.emplacement_ids) as string[], remplaceSorte: e.remplace_sorte, remplaceEvenementId: e.remplace_evenement_id }));
      const ferme = await lireJournalDeFerme(porte, FERME, lignes(o));
      for (const x of o) base.recevoir('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id) VALUES (?, ?, ?, ?)', [x.id, FERME, x.emplacementId, x.occupant.sorte === 'serie' ? x.occupant.serieId : null]);
      const planches = [...new Set(o.map((x) => x.emplacementId))];
      const parLots = await lireJournalDesPlanches(porte, FERME, [planches.slice(0, 5), planches.slice(5)]);
      expect(calcul(parLots.saisies), `quelques planches, graine ${String(graine)}`).toEqual(calcul(brut));
      expect(calcul(ouvert.saisies), `quelques séries, graine ${String(graine)}`).toEqual(calcul(brut));
      expect(calcul(ferme.saisies), `toute la ferme, graine ${String(graine)}`).toEqual(calcul(brut));
    }
  });

  it('séries anciennes, sans correction : aucune saisie ouverte ; deux lectures égales ont la même clé', async () => {
    base.recevoir(`INSERT INTO evenement (id, ferme_id, type, date, horodatage, serie_id, emplacement_ids, detail) VALUES ('e1', ?, 'realise', '2020-05-18', '2020-05-18T08:00:00Z', 's1', '["p1"]', '{"etape":"arrachage"}')`, [FERME]);
    const o = occupations(2020);
    const a = await lireJournalDeFerme(porte, FERME, lignes(o));
    expect(a.saisies.map((s) => [s.id.startsWith('~'), s.serieId, s.date, s.emplacementIds])).toEqual([[true, 's1', '2020-05-18', ['p1']]]);
    expect((await lireJournalDeFerme(porte, FERME, lignes(o))).cle).toBe(a.cle);
  });

  it('par planches : le journal de leurs séries, sans attendre les occupations ; jamais celui de la voisine ni d’une occupation supprimée', async () => {
    remplir(7, 2099);
    remplir(8, 2099, 'voisine');
    const occuper = (id: string, ferme: string, planche: string, serie: string, supprime: string | null) => {
      base.recevoir('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, supprime_le) VALUES (?, ?, ?, ?, ?)', [id, ferme, planche, serie, supprime]);
    };
    occuper('o1', FERME, 'p1', 's1', null);
    occuper('o2', FERME, 'q3', 's3', null);
    occuper('o3', FERME, 'p1', 's4', '2099-01-01T00:00:00Z');
    occuper('o4', 'voisine', 'p1', 's5', null);
    occuper('o5', FERME, 'p9', 's6', null);
    const { saisies } = await lireJournalDesPlanches(porte, FERME, [['p1', 'p9'], ['q3', 'p1']]);
    // Rien des autres séries, sauf la saisie que vise une correction (remplir en croise une sur dix).
    const visees = new Set(saisies.map((x) => x.remplaceEvenementId));
    for (const x of saisies) if (!visees.has(x.id)) expect(['s1', 's3', 's6']).toContain(x.serieId);
    expect(saisies.length).toBeGreaterThan(5);
    expect(saisies.filter((x) => !x.id.startsWith('~')).every((x) => x.id.startsWith(FERME))).toBe(true);
    expect(new Set(saisies.map((x) => x.id)).size).toBe(saisies.length);
    expect((await lireJournalDesPlanches(porte, FERME, [])).saisies).toEqual([]);
  });
});
