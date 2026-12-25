/**
 * T157 (critique) — le serveur fait foi sur les dates réelles des séries. Exécution : DATABASE_URL.
 *
 * Contrat (POST /sync/upload, docs/backlog/T157-place-reelle.md) :
 *   - en fin de lot, chaque série touchée (événement, occupation) est recalculée depuis TOUS ses événements en
 *     vigueur, par la règle du cœur ; le résultat se range dans `occupation.reel_du` / `reel_au` ;
 *   - `reel_du` = mise en place notée (à défaut, pour un arrachage, la date prévue) ; `reel_au` = arrachage NOTÉ
 *     seulement : jamais de fin calculée par le décalage, qui se calcule à la lecture ;
 *   - les `reel_du` / `reel_au` reçus pour une occupation de série sont ignorés, sans refus ;
 *   - doute (récolte après l'arrachage, arrachage sans planche) : `reel_au` vide ;
 *   - pérennes, couvertures, séries sans aucun événement, autres fermes : jamais touchées.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decrireAvecBase } from './test/base-jetable.ts';
import { creerBanc, PREVU_AU, PREVU_DU, type Banc, type Ecriture } from './test/banc-dates-reelles.ts';

decrireAvecBase('T157')('T157 : POST /sync/upload range les dates réelles', { timeout: 60_000 }, () => {
  let b: Banc;
  let P1 = '';
  let P2 = '';
  beforeAll(async () => {
    b = await creerBanc('t157_dates');
    [P1, P2] = b.r.planches;
  }, 120_000);
  afterAll(async () => {
    await b.base.supprimer();
  });

  describe('noter', () => {
    it('plantation en avance, puis en retard : reel_du suit, reel_au reste vide (le décalage se lit)', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s, '2027-04-07', [P1, P2])]);
      expect(await b.reel(occ[0])).toEqual(['2027-04-07', null]);
      expect(await b.reel(occ[1])).toEqual(['2027-04-07', null]);
      const { s: s2, occ: occ2 } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s2, '2027-04-17', [P1, P2])]);
      expect(await b.reel(occ2[0])).toEqual(['2027-04-17', null]);
      expect(await b.ligne('occupation', occ2[0].id)).toMatchObject({ prevu_du: PREVU_DU, prevu_au: PREVU_AU });
    });

    it('arrachage partiel par un ancien téléphone (l’événement seul) : sa planche, ce jour-là ; l’autre reste', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1])]);
      expect(await b.reel(occ[0])).toEqual([PREVU_DU, '2027-05-18']);
      expect(await b.reel(occ[1])).toEqual([null, null]);
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-25', [P2])]);
      expect(await b.reel(occ[0])).toEqual([PREVU_DU, '2027-05-18']);
      expect(await b.reel(occ[1])).toEqual([PREVU_DU, '2027-05-25']);
    });

    it('arrachage avant la date prévue, sans plantation notée : reel_du ne dépasse jamais reel_au', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.arracher(s, '2027-04-02', [P1])]);
      expect(await b.reel(occ[0])).toEqual(['2027-04-02', '2027-04-02']);
    });

    it('la série créée et notée dans le même lot, l’événement avant les occupations : recalcul en fin de lot', async () => {
      const s = b.serie();
      const o = b.occupation(s, P1);
      await b.accepter(b.gerant, [s, b.planter(s, '2027-04-09', [P1]), o]);
      expect(await b.reel(o)).toEqual(['2027-04-09', null]);
    });
  });

  describe('le téléphone n’a pas le dernier mot', () => {
    it('des reel_* faux ou incohérents, en PUT comme en PATCH : ignorés, sans refus', async () => {
      const s = b.serie();
      const o1 = b.occupation(s, P1, { reel_du: '2027-01-01', reel_au: '2027-01-02' });
      const o2 = b.occupation(s, P2, { reel_du: null, reel_au: '2027-01-02' });
      await b.accepter(b.gerant, [s, o1, o2]);
      expect([await b.reel(o1), await b.reel(o2)]).toEqual([[null, null], [null, null]]);
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: o1.id, donnees: { reel_du: '2027-04-01', reel_au: '2027-04-03' } }]);
      expect(await b.reel(o1)).toEqual([null, null]);
      // Avec l'événement : celui-ci seul compte, quoi que le téléphone ait calculé.
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1]), { op: 'PATCH', table: 'occupation', id: o1.id, donnees: { reel_du: '2027-05-01', reel_au: '2027-05-02' } }]);
      expect(await b.reel(o1)).toEqual([PREVU_DU, '2027-05-18']);
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: o1.id, donnees: { reel_au: null, reel_du: null } }]);
      expect(await b.reel(o1), 'un PATCH seul ne défait pas non plus').toEqual([PREVU_DU, '2027-05-18']);
    });

    it('réponse perdue : le lot renvoyé, même avec des reel_* d’avant, n’est pas refusé et ne change rien', async () => {
      const s = b.serie();
      const o = b.occupation(s, P1);
      const e = b.planter(s, '2027-04-09', [P1]);
      await b.accepter(b.gerant, [s, o, e]);
      expect(await b.reel(o)).toEqual(['2027-04-09', null]);
      const avant = await b.ligne('occupation', o.id);
      await b.accepter(b.gerant, [s, o, e]);
      await b.accepter(b.gerant, [s, { ...o, donnees: { ...o.donnees, reel_du: '2027-04-09' } }, e]);
      await b.accepter(b.gerant, [s, o]);
      expect(await b.ligne('occupation', o.id)).toEqual(avant);
    });

    it('une occupation supprimée par un autre téléphone : l’arrachage noté hors ligne arrive quand même', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: occ[1].id, donnees: { supprime_le: '2027-05-01T08:00:00.000Z' } }]);
      const e = b.arracher(s, '2027-05-18', [P1, P2], b.equipier);
      await b.accepter(b.equipier, [e, { op: 'PATCH', table: 'occupation', id: occ[1].id, donnees: { reel_du: PREVU_DU, reel_au: '2027-05-18' } }]);
      expect(await b.ligne('evenement', e.id)).toBeDefined();
      expect(await b.reel(occ[0])).toEqual([PREVU_DU, '2027-05-18']);
      expect(await b.reel(occ[1]), 'supprimée : pas touchée').toEqual([null, null]);
    });
  });

  describe('deux téléphones', () => {
    it.each(['a puis b', 'b puis a'])('même planche notée deux fois, dans les deux ordres (%s) : le premier jour compte', async (ordre) => {
      const { s, occ } = await b.creerSerie();
      const a = b.arracher(s, '2027-05-10', [P1]);
      const c = b.arracher(s, '2027-05-18', [P1, P2], b.equipier);
      for (const [qui, e] of ordre === 'a puis b' ? ([[b.gerant, a], [b.equipier, c]] as const) : ([[b.equipier, c], [b.gerant, a]] as const)) await b.accepter(qui, [e]);
      expect(await b.reel(occ[0])).toEqual([PREVU_DU, '2027-05-10']);
      expect(await b.reel(occ[1])).toEqual([PREVU_DU, '2027-05-18']);
    });

    it('en même temps, une planche chacun : aucune n’efface l’autre (10 essais)', async () => {
      for (let i = 0; i < 10; i++) {
        const { s, occ } = await b.creerSerie();
        await Promise.all([b.accepter(b.gerant, [b.arracher(s, '2027-05-10', [P1])]), b.accepter(b.equipier, [b.arracher(s, '2027-05-12', [P2], b.equipier)])]);
        expect([await b.reel(occ[0]), await b.reel(occ[1])], `essai ${String(i)}`).toEqual([[PREVU_DU, '2027-05-10'], [PREVU_DU, '2027-05-12']]);
      }
    });
  });

  describe('corriger, annuler', () => {
    it('la date et les planches corrigées, puis annulé : reel_au suit, puis se vide ; la plantation reste', async () => {
      const { s, occ } = await b.creerSerie();
      const pose = b.planter(s, '2027-04-09', [P1, P2]);
      const a = b.arracher(s, '2027-05-18', [P1]);
      await b.accepter(b.gerant, [pose, a]);
      const c = b.remplacer(a, 'correction', { date: '2027-05-12', emplacement_ids: JSON.stringify([P2]) });
      await b.accepter(b.gerant, [c]);
      expect([await b.reel(occ[0]), await b.reel(occ[1])]).toEqual([['2027-04-09', null], ['2027-04-09', '2027-05-12']]);
      await b.accepter(b.gerant, [b.remplacer(c, 'annulation')]);
      expect(await b.reel(occ[1])).toEqual(['2027-04-09', null]);
    });

    it('toutes les saisies de la série annulées : reel_du et reel_au se vident', async () => {
      const { s, occ } = await b.creerSerie();
      const pose = b.planter(s, '2027-04-09', [P1]);
      await b.accepter(b.gerant, [pose]);
      expect(await b.reel(occ[0])).toEqual(['2027-04-09', null]);
      await b.accepter(b.gerant, [b.remplacer(pose, 'annulation')]);
      expect(await b.reel(occ[0])).toEqual([null, null]);
    });
  });

  describe('occupation ajoutée, déplacée, supprimée', () => {
    it('ajoutée après la saisie : elle prend ses dates ; déplacée : la plantation la suit, pas l’arrachage de l’ancienne planche', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s, '2027-04-09', [P1, P2])]);
      const ajoutee = b.occupation(s, b.r.planches[2]);
      await b.accepter(b.gerant, [ajoutee]);
      expect((await b.reel(ajoutee))[0]).toBe('2027-04-09');
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1])]);
      expect(await b.reel(occ[0])).toEqual(['2027-04-09', '2027-05-18']);
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: occ[0].id, donnees: { emplacement_id: b.r.planches[3] } }]);
      expect(await b.reel(occ[0]), 'sur sa nouvelle planche').toEqual(['2027-04-09', null]);
    });

    it('supprimée puis rétablie : recalculée au rétablissement', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: occ[1].id, donnees: { supprime_le: '2027-05-01T08:00:00.000Z' } }]);
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P2])]);
      await b.accepter(b.gerant, [{ op: 'PATCH', table: 'occupation', id: occ[1].id, donnees: { supprime_le: null } }]);
      expect(await b.reel(occ[1])).toEqual([PREVU_DU, '2027-05-18']);
    });
  });

  describe('doute : la planche reste occupée', () => {
    it('récolte datée après l’arrachage : reel_au se vide ; la récolte annulée : il revient', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1, P2])]);
      expect((await b.reel(occ[0]))[1]).toBe('2027-05-18');
      const recolte = b.recolter(s, '2027-05-20', [P1, P2]);
      await b.accepter(b.gerant, [recolte]);
      expect([(await b.reel(occ[0]))[1], (await b.reel(occ[1]))[1]]).toEqual([null, null]);
      await b.accepter(b.gerant, [b.remplacer(recolte, 'annulation')]);
      expect((await b.reel(occ[0]))[1]).toBe('2027-05-18');
    });

    it('arrachage sans planche : rien n’est libéré', async () => {
      const { s, occ } = await b.creerSerie();
      await b.accepter(b.gerant, [b.planter(s, '2027-04-09', [P1, P2]), b.arracher(s, '2027-05-18', [])]);
      expect([await b.reel(occ[0]), await b.reel(occ[1])]).toEqual([['2027-04-09', null], ['2027-04-09', null]]);
    });
  });

  describe('ce qui n’est jamais touché', () => {
    it('pérenne, couverture et série sans saisie restent identiques quand la voisine de planche est recalculée', async () => {
      const { s, occ } = await b.creerSerie();
      // Une plantation pérenne et sa campagne, une couverture, et une série sans aucune saisie aux dates réelles héritées.
      const plantation: Ecriture = { op: 'PUT', table: 'plantation', id: randomUUID(), donnees: { ferme_id: b.r.ferme, espece_id: b.r.espece, variete_id: null, date_plantation: '2024-04-01', precision_date: 'jour', nombre_plants: null, date_arrachage: null } };
      const perenne: Ecriture = { op: 'PUT', table: 'occupation', id: randomUUID(), donnees: { ferme_id: b.r.ferme, emplacement_id: P1, serie_id: null, plantation_id: plantation.id, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2024-04-01', prevu_au: '9999-12-31', reel_du: '2024-04-01', reel_au: null } };
      await b.accepter(b.gerant, [plantation, perenne]);
      const campagne = randomUUID();
      await b.q(`INSERT INTO campagne (id, ferme_id, plantation_id, annee) VALUES ($1, $2, $3, 2027)`, [campagne, b.r.ferme, plantation.id]);
      const bachage = b.evenement(s, 'realise', '2027-03-01', [P1], { etape: 'preparation', quantiteReelle: null });
      await b.q(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, emplacement_ids, detail, photos) VALUES ($1, $2, $3, '2027-03-01', '2027-03-01T08:00:00Z', 'intervention', 'tap', $4, $5, '{}')`, [bachage.id, b.r.ferme, b.gerant, [P1], JSON.stringify({ categorie: 'couverture', type: 'Bâche', outil: null, dureeOccupationJours: 60 })]);
      const couverture = randomUUID();
      await b.q(`INSERT INTO occupation (id, ferme_id, emplacement_id, evenement_id, longueur_m, prevu_du, prevu_au) VALUES ($1, $2, $3, $4, 30, '2027-03-01', '2027-04-01')`, [couverture, b.r.ferme, P1, bachage.id]);
      const { occ: muette } = await b.creerSerie();
      await b.q(`UPDATE occupation SET reel_du = '2027-04-01', reel_au = '2027-04-30' WHERE id = $1`, [muette[0].id]);

      const temoins = async () => Promise.all([perenne.id, couverture, muette[0].id, muette[1].id].map((id) => b.ligne('occupation', id)));
      const avant = await temoins();
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1, P2]), b.evenement(s, 'recolte', '2027-05-01', [P1], { quantite: 3, unite: 'piece', categorie: null }, { serie_id: null, campagne_id: campagne })]);
      expect((await b.reel(occ[0]))[1]).toBe('2027-05-18');
      expect(await temoins()).toEqual(avant);
    });

    it('autre ferme : ses séries ne bougent pas, ses saisies ne changent rien ici, la référencer est refusé', async () => {
      const chez = await b.creerSerie(b.voisine, b.voisin);
      const [V1, V2] = b.voisine.planches;
      const avant = [await b.ligne('occupation', chez.occ[0].id), await b.ligne('occupation', chez.occ[1].id)];
      // Un équipier d'ici vise la série voisine, sous notre ferme puis sous la sienne : refusé.
      for (const ferme_id of [b.r.ferme, b.voisine.ferme]) {
        const e = b.arracher(chez.s, '2027-05-18', [V1, V2]);
        const refus = await b.envoyer(b.gerant, [{ ...e, donnees: { ...e.donnees, ferme_id } }]);
        expect(refus).toHaveLength(1);
      }
      const { s, occ } = await b.creerSerie();
      expect((await b.envoyer(b.gerant, [b.arracher(s, '2027-05-18', [V1])])).length, 'planche voisine').toBe(1);
      // Une ligne d'une autre ferme qui désignerait notre série (donnée forcée en base) : ignorée.
      await b.q(`INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES ($1, $2, $3, '2027-05-02', '2027-05-02T08:00:00Z', 'realise', 'tap', $4, $5, $6, '{}')`, [randomUUID(), b.voisine.ferme, b.voisin, s.id, [P1, P2], JSON.stringify({ etape: 'arrachage', quantiteReelle: null })]);
      await b.accepter(b.gerant, [b.arracher(s, '2027-05-18', [P1])]);
      expect([await b.reel(occ[0]), await b.reel(occ[1])]).toEqual([[PREVU_DU, '2027-05-18'], [null, null]]);
      expect([await b.ligne('occupation', chez.occ[0].id), await b.ligne('occupation', chez.occ[1].id)]).toEqual(avant);
    });
  });
});
