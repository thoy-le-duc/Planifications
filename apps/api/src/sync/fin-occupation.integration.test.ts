/**
 * T157 — la fin d'une occupation en Postgres est exactement celle du cœur ; le hors-sol (T152) s'en sert ; et ce que
 * les tests d'acceptation (dates-reelles.integration.test.ts) ne fixent pas du lot. Exécution : DATABASE_URL.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DATE_SANS_FIN, finOccupationPostgres, periodeOccupation, type DateCalendaire, type Id } from '@planif/core';
import { decrireAvecBase } from './test/base-jetable.ts';
import { creerBanc, PREVU_DU, type Banc } from './test/banc-dates-reelles.ts';

const CAS: readonly (readonly [nom: string, serie: boolean, prevuDu: string, prevuAu: string, du: string | null, au: string | null, fin: string])[] = [
  ['rien de noté', true, '2027-04-05', '2027-06-07', null, null, '2027-06-07'],
  ['5 jours en retard', true, '2027-04-05', '2027-06-07', '2027-04-10', null, '2027-06-12'],
  ['en avance', true, '2027-04-05', '2027-06-07', '2027-03-31', null, '2027-06-07'],
  ['à cheval sur un 29 février et une année', true, '2027-12-20', '2028-02-25', '2027-12-27', null, '2028-03-03'],
  ['en retard, arrachée', true, '2027-04-05', '2027-06-07', '2027-04-10', '2027-05-18', '2027-05-18'],
  ['pérenne : pas de report', false, '2027-04-05', '2028-06-07', '2027-04-10', null, '2028-06-07'],
  ['série sans fin', true, '2024-04-01', DATE_SANS_FIN, '2024-04-05', null, DATE_SANS_FIN],
];

decrireAvecBase('T157')('T157 : fin d’une occupation, côté serveur', { timeout: 60_000 }, () => {
  let b: Banc;
  beforeAll(async () => {
    b = await creerBanc('t157_fin');
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });

  it.each(CAS)('%s : Postgres et le cœur d’accord', async (_nom, serie, prevuDu, prevuAu, du, au, fin) => {
    const r = await b.q<{ fin: string }>(`SELECT (${finOccupationPostgres('o')})::text AS fin FROM (SELECT $1::uuid AS serie_id, $2::date AS prevu_du, $3::date AS prevu_au, $4::date AS reel_du, $5::date AS reel_au) o`, [serie ? randomUUID() : null, prevuDu, prevuAu, du, au]);
    expect(r.rows[0]?.fin).toBe(fin);
    const coeur = periodeOccupation({
      occupant: serie ? { sorte: 'serie', serieId: 's' as Id<'Serie'> } : { sorte: 'plantation', plantationId: 'p' as Id<'Plantation'> },
      prevuDu: prevuDu as DateCalendaire,
      prevuAu: prevuAu as DateCalendaire,
      reel: du === null ? null : { du: du as DateCalendaire, au: au as DateCalendaire | null },
    });
    expect(coeur.au ?? DATE_SANS_FIN).toBe(fin);
  });

  it('hors-sol : plantée en retard, encore là le jour du serveur, la culture en mètres retient la planche ; à l’heure, non', async () => {
    // Prévue du 12/04 au 14/06 ; le serveur est au 01/07.
    const enGouttiere = (id: string) => b.envoyer(b.gerant, [{ op: 'PATCH', table: 'emplacement', id, donnees: { sorte: 'gouttiere', nombre_pains: 30 } }]);
    const [, , P3, P4] = b.r.planches;
    for (const [planche, plantee, refus] of [[P3, '2027-05-20', 1], [P4, PREVU_DU, 0]] as const) {
      const s = b.serie();
      await b.accepter(b.gerant, [s, b.occupation(s, planche), b.planter(s, plantee, [planche])]);
      expect(await enGouttiere(planche), plantee).toHaveLength(refus);
    }
  });

  describe('le lot', () => {
    it('dates réelles seules sur une occupation inconnue (sa création a été refusée) : la saisie passe quand même', async () => {
      const { s, occ } = await b.creerSerie();
      const [P1] = b.r.planches;
      const e = b.arracher(s, '2027-05-18', [P1]);
      await b.accepter(b.gerant, [e, { op: 'PATCH', table: 'occupation', id: randomUUID(), donnees: { reel_du: PREVU_DU, reel_au: '2027-05-18' } }]);
      expect(await b.reel(occ[0])).toEqual([PREVU_DU, '2027-05-18']);
    });

    it('occupation déplacée ET dates fausses dans le même PATCH : la planche change, les dates se calculent', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s, '2027-04-09', [...b.r.planches.slice(0, 2)])]);
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: occ[0].id, donnees: { emplacement_id: b.r.planches[1], longueur_m: 10, reel_du: '2026-01-01', reel_au: '2026-01-02' } }]);
      expect(await b.ligne('occupation', occ[0].id)).toMatchObject({ emplacement_id: b.r.planches[1], reel_du: '2027-04-09', reel_au: null });
    });

    it('occupation passée à une autre série, sans saisie : elle n’emporte pas les dates de l’ancienne', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s, '2027-04-09', [b.r.planches[0]])]);
      const autre = b.serie();
      await b.accepter(b.gerant, [autre, { op: 'PATCH', table: 'occupation', id: occ[0].id, donnees: { serie_id: autre.id } }]);
      expect(await b.reel(occ[0])).toEqual([null, null]);
    });

    it('chaque changement est historisé, au nom de l’auteur de la saisie ; un recalcul sans effet n’écrit rien', async () => {
      const { s, occ } = await b.creerSerie();
      const historique = async () => (await b.q<{ operation: string; auteur_id: string; avant: { reel_au: string | null }; apres: { reel_au: string | null } }>(`SELECT operation, auteur_id::text, avant, apres FROM modification WHERE ligne_id = $1 ORDER BY horodatage, id`, [occ[0].id])).rows;
      const depart = (await historique()).length;
      await b.accepter(b.equipier, [b.arracher(s, '2027-05-18', [b.r.planches[0]], b.equipier)]);
      const apres = (await historique()).slice(depart);
      expect(apres).toMatchObject([{ operation: 'modification', auteur_id: b.equipier, avant: { reel_au: null }, apres: { reel_au: '2027-05-18' } }]);
      await b.accepter(b.gerant, [b.recolter(s, '2027-05-01', [b.r.planches[0]])]);
      expect(await historique()).toHaveLength(depart + 1);
    });
  });
});
