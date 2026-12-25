/**
 * T157, relecture critique — une série dont l'arrachage a été noté AVANT T157 se range sans nouvelle saisie : le
 * téléphone range ses dates et les envoie seules ; le serveur ne les croit pas, mais recalcule la série. Et une
 * correction de plantation ou d'arrachage garde sa série. Exécution : DATABASE_URL.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decrireAvecBase } from './test/base-jetable.ts';
import { creerBanc, PREVU_DU, type Banc, type Ecriture } from './test/banc-dates-reelles.ts';

decrireAvecBase('T157')('T157 : recalcul demandé, série gardée', { timeout: 60_000 }, () => {
  let b: Banc;
  beforeAll(async () => {
    b = await creerBanc('t157_recalcul');
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });
  const patch = (o: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: 'occupation', id: o.id, donnees });

  it('dates seules reçues : ignorées, mais la série est recalculée depuis son journal ; rien d’autre ne bouge', async () => {
    const [P1, P2] = b.r.planches;
    const { s, occ } = await b.creerSerie();
    await b.accepter(b.gerant, [b.arracher(s, '2027-06-01', [P1, P2])]);
    // Comme avant T157 : l'événement est là, les dates n'ont jamais été rangées.
    await b.q('UPDATE occupation SET reel_du = NULL, reel_au = NULL WHERE serie_id = $1', [s.id]);
    const chez = await b.creerSerie(b.voisine, b.voisin);
    await b.accepter(b.voisin, [b.evenement(chez.s, 'realise', '2027-06-01', [b.voisine.planches[0]], { etape: 'arrachage', quantiteReelle: null }, {}, b.voisin)]);
    await b.q('UPDATE occupation SET reel_du = NULL, reel_au = NULL WHERE serie_id = $1', [chez.s.id]);
    await b.accepter(b.equipier, [patch(occ[0], { reel_du: '2027-01-01', reel_au: '2027-01-02' })]);
    expect([await b.reel(occ[0]), await b.reel(occ[1])]).toEqual([[PREVU_DU, '2027-06-01'], [PREVU_DU, '2027-06-01']]);
    expect((await b.envoyer(b.gerant, [patch(chez.occ[0], { reel_au: '2027-06-01' })])).length, 'autre ferme : refusé').toBe(1);
    expect(await b.reel(chez.occ[0])).toEqual([null, null]);
  });

  it('plantation ou arrachage corrigé, ou annulé, vers une autre série : refusé, rien ne bouge ; l’envoi suivant passe', async () => {
    const [P1] = b.r.planches;
    const { s, occ } = await b.creerSerie();
    const autre = await b.creerSerie();
    for (const [e, corrige] of [[b.planter(s, '2027-04-14', [P1]), '2027-04-15'], [b.arracher(s, '2027-06-01', [P1]), '2027-06-02']] as const) {
      await b.accepter(b.gerant, [e]);
      const avant = await b.reel(occ[0]);
      for (const sorte of ['correction', 'annulation'] as const) expect(await b.envoyer(b.gerant, [b.remplacer(e, sorte, { serie_id: autre.s.id })])).toHaveLength(1);
      expect([await b.reel(occ[0]), await b.reel(autre.occ[0])]).toEqual([avant, [null, null]]);
      await b.accepter(b.gerant, [b.remplacer(e, 'correction', { date: corrige })]);
    }
    expect(await b.reel(occ[0])).toEqual(['2027-04-15', '2027-06-02']);
  });

  it('« Jamais plantée » : série abandonnée et occupations supprimées en un lot ; annulé, tout revient', async () => {
    const { s, occ } = await b.creerSerie();
    const le = '2027-06-30T08:00:00.000Z';
    await b.accepter(b.gerant, [{ op: 'PATCH', table: 'serie', id: s.id, donnees: { statut: 'abandonnee' } }, ...occ.map((o) => patch(o, { supprime_le: le }))]);
    expect(await b.ligne('serie', s.id)).toMatchObject({ statut: 'abandonnee', supprime_le: null });
    await b.accepter(b.gerant, [{ op: 'PATCH', table: 'serie', id: s.id, donnees: { statut: 'prevue' } }, ...occ.map((o) => patch(o, { supprime_le: null }))]);
    expect(await b.ligne('occupation', occ[0].id)).toMatchObject({ supprime_le: null });
  });
});
