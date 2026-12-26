/**
 * T174, point 3 — « Jamais plantée » sur un téléphone, la plantation notée hors ligne sur un autre : le serveur accepte
 * les deux lots, dans les deux ordres d'arrivée, sans rien perdre ; « Rétablir la culture » passe ensuite et la série
 * reprend sa place avec sa date réelle. L'écran qui le signale : apps/web/src/ecrans/plan/arrachages-finitions.test.tsx.
 * Exécution : DATABASE_URL.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { decrireAvecBase } from './test/base-jetable.ts';
import { creerBanc, MAINTENANT, type Banc, type Ecriture } from './test/banc-dates-reelles.ts';

decrireAvecBase('T174')('T174 : « Jamais plantée » et la plantation du collègue', { timeout: 30_000 }, () => {
  let b: Banc;
  beforeAll(async () => {
    b = await creerBanc('t174');
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });

  const patch = (e: Ecriture, donnees: Record<string, unknown>): Ecriture => ({ op: 'PATCH', table: e.table, id: e.id, donnees });
  const statut = async (s: Ecriture) => (await b.ligne('serie', s.id))?.statut;
  const supprimees = async (occ: readonly Ecriture[]) => Promise.all(occ.map(async (o) => (await b.ligne('occupation', o.id))?.supprime_le != null));

  async function cas(ordre: 'retrait puis plantation' | 'plantation puis retrait') {
    const { s, occ } = await b.creerSerie();
    const [o1, o2] = occ;
    const retrait = [patch(s, { statut: 'abandonnee' }), patch(o1, { supprime_le: MAINTENANT.toISOString() }), patch(o2, { supprime_le: MAINTENANT.toISOString() })];
    const planter = b.planter(s, '2027-04-10', [b.r.planches[0], b.r.planches[1]], b.equipier);
    // Le collègue, hors ligne, a aussi rangé la date réelle de ses occupations.
    const plantation = [planter, patch(o1, { reel_du: '2027-04-10' }), patch(o2, { reel_du: '2027-04-10' })];
    const lots = [
      [b.gerant, retrait],
      [b.equipier, plantation],
    ] as const;
    for (const [qui, lot] of ordre === 'retrait puis plantation' ? lots : [lots[1], lots[0]]) await b.accepter(qui, lot);
    return { s, occ, planter };
  }

  it.each(['retrait puis plantation', 'plantation puis retrait'] as const)('%s : aucun refus, la plantation reste, et « Rétablir » rend la place', async (ordre) => {
    const { s, occ, planter } = await cas(ordre);
    expect([await statut(s), await supprimees(occ)]).toEqual(['abandonnee', [true, true]]);
    expect(await b.ligne('evenement', planter.id)).toBeDefined();
    await b.accepter(b.gerant, [patch(s, { statut: 'prevue' }), ...occ.map((o) => patch(o, { supprime_le: null }))]);
    expect([await statut(s), await supprimees(occ)]).toEqual(['prevue', [false, false]]);
    for (const o of occ) expect(await b.reel(o)).toEqual(['2027-04-10', null]);
    expect(await b.ligne('evenement', planter.id)).toBeDefined();
  });

  it('la ferme voisine ne peut ni rétablir ni toucher la série', async () => {
    const { s, occ } = await cas('retrait puis plantation');
    const refus = await b.envoyer(b.voisin, [patch(s, { statut: 'prevue' }), ...occ.map((o) => patch(o, { supprime_le: null }))]);
    expect(refus.length).toBeGreaterThan(0);
    expect([await statut(s), await supprimees(occ)]).toEqual(['abandonnee', [true, true]]);
  });
});
