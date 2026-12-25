/** Tests d'acceptation T143b (coupe A) — une série en plusieurs morceaux d'une planche : surfaces additionnées (formulaire et dictée). */
import { surfaceEmplacements } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { expect, it } from 'vitest';
import { creerBaseMemoire } from '../../../../../../packages/sync/src/test/base-memoire.ts';
import { EMPLACEMENT, ecrireFermeSerie, FERME, SERIE_LAITUE, UTILISATEUR } from '../../serie/test/ferme-serie.ts';
import { lireCulturesEnPlace } from './donnees.ts';

it('deux morceaux de 10 m et 12 m sur la même planche (0,8 m) : 17,6 m²', async () => {
  const base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeSerie(base);
  await base.execute('UPDATE occupation SET longueur_m = 10, position_m = 0 WHERE serie_id = ?', [SERIE_LAITUE]);
  await base.execute(
    `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, position_m, prevu_du, prevu_au) VALUES (?, ?, ?, ?, 12, 15, '2027-04-05', '2027-06-07')`,
    ['0192f0c1-1430-7000-8000-0000000009b1', FERME, EMPLACEMENT.t2p02, SERIE_LAITUE],
  );
  const porte = creerPorte(base, { utilisateurId: UTILISATEUR as never, fermeId: FERME as never, maintenant: () => new Date('2027-05-01T08:00:00Z') });
  const [culture] = (await lireCulturesEnPlace(porte, FERME, '2027-05-01')).filter((c) => c.cibleId === SERIE_LAITUE);
  expect(culture?.emplacements).toHaveLength(1);
  expect(surfaceEmplacements(culture?.emplacements ?? [])).toBe(17.6);
  base.fermer();
});
