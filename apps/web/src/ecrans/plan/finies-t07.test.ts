/**
 * T157 — noter d'un coup les cultures finies de la ferme de T07, puis tout annuler : aucun arrachage actif ne reste en
 * base, aucune planche n'est libérée. Le jeu n'a rangé aucune date réelle : les deux premiers tours rangent celles des
 * séries qu'ils touchent, et le nombre de cultures finies s'y ajuste (mêmes nombres qu'au téléphone,
 * e2e/cultures-finies.e2e.ts). Une fois rangées, noter puis annuler rend exactement les mêmes cultures.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { arracherEnsemble } from './arrachages.ts';
import { chargerPlan, chargerSaisons, saisonParDefaut } from './calculs.ts';
import { culturesFinies } from './finies.ts';

const JOUR = '2026-12-25';
let base: BaseMemoire;
let porte: PorteDonnees;
let ferme: string;
beforeAll(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  const jeu = await remplirJeuT07(base);
  ferme = jeu.principale.fermeId;
  let instant = Date.parse(`${JOUR}T08:00:00Z`);
  porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: ferme as Id<'Ferme'>, maintenant: () => new Date(instant++) });
}, 120_000);
afterAll(() => {
  base.fermer();
});
const finies = async () => {
  const saison = saisonParDefaut(await chargerSaisons(porte, ferme), JOUR);
  if (saison === null) throw new Error('aucune saison');
  return culturesFinies((await chargerPlan(porte, ferme, { saison, aujourdhui: JOUR })).lignes);
};
const nombre = (sql: string) => base.lireDirect<{ n: number }>(sql, [ferme])[0]?.n;
/** Arrachages qu'aucune correction ni annulation ne remplace. */
const arrachagesActifs = () =>
  nombre(`SELECT count(*) AS n FROM evenement e WHERE e.ferme_id = ? AND e.type = 'realise' AND json_extract(e.detail, '$.etape') = 'arrachage' AND e.remplace_sorte IS NOT 'annulation'
    AND NOT EXISTS (SELECT 1 FROM evenement r WHERE r.remplace_evenement_id = e.id)`);
const planchesLiberees = () => nombre('SELECT count(*) AS n FROM occupation WHERE ferme_id = ? AND serie_id IS NOT NULL AND reel_au IS NOT NULL');

it('803, 701 puis 700 cultures : après chaque annulation, aucun arrachage actif ; une fois rangées, tout revient à l’identique', async () => {
  expect([arrachagesActifs(), planchesLiberees()]).toEqual([0, 0]);
  const reste: string[][] = [];
  for (const attendues of [803, 701, 700]) {
    const lot = await finies();
    expect(lot).toHaveLength(attendues);
    const note = await arracherEnsemble(porte, ferme, JOUR, lot.map((f) => ({ serieId: f.serieId, libelle: f.libelle, planches: f.planches, date: f.fin })));
    expect([note.notes, arrachagesActifs()]).toEqual([attendues, attendues]);
    expect(planchesLiberees()).toBeGreaterThan(0);
    await note.annuler();
    expect([arrachagesActifs(), planchesLiberees()]).toEqual([0, 0]);
    reste.push((await finies()).map((f) => f.cle));
  }
  expect(reste.map((r) => r.length)).toEqual([701, 700, 700]);
  expect(reste[2]).toEqual(reste[1]);
}, 180_000);
