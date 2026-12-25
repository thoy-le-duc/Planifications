/**
 * T157 — noter d'un coup les cultures finies de la ferme de T07, puis tout annuler : aucun arrachage actif ne reste en
 * base, aucune planche n'est libérée. Le premier tour range d'après leurs saisies
 * les séries qu'il touche, et le nombre de cultures finies s'y ajuste ; ensuite, noter puis annuler rend exactement les
 * mêmes. Mêmes nombres qu'au téléphone (e2e/cultures-finies.e2e.ts).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { arracherEnsemble } from './arrachages.ts';
import { chargerPlan, chargerSaisons, saisonParDefaut } from './calculs.ts';
import { culturesFinies } from './finies.ts';
import { trierFinies } from './finies-journal.ts';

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

it('969 puis 694 arrachages : après chaque annulation, aucun actif ; une fois rangées, tout revient à l’identique', async () => {
  expect([arrachagesActifs(), planchesLiberees()]).toEqual([0, 0]);
  const reste: string[][] = [];
  for (const [attendues, aPart] of [[969, 9], [694, 7]] as const) {
    const { plantees, jamais, dejaNotees } = await trierFinies(porte, ferme, JOUR, await finies());
    // Relecture critique, B1 : les cultures dont rien ne dit qu'elles ont été plantées ne sont jamais du lot.
    expect([plantees.length, jamais.length, dejaNotees.length]).toEqual([attendues, aPart, 0]);
    const note = await arracherEnsemble(porte, ferme, JOUR, plantees.map((f) => ({ serieId: f.serieId, libelle: f.libelle, planches: f.planches, date: f.date })));
    expect([note.notes, arrachagesActifs()]).toEqual([attendues, attendues]);
    // B2 : aucune date proposée n'est contredite par une récolte : chaque planche notée se libère.
    expect(planchesLiberees()).toBe(plantees.reduce((n, f) => n + f.planches.length, 0));
    expect(note.libres).toBeLessThan(note.planches);
    await note.annuler();
    expect([arrachagesActifs(), planchesLiberees()]).toEqual([0, 0]);
    reste.push((await trierFinies(porte, ferme, JOUR, await finies())).plantees.map((f) => f.cle));
  }
  expect(reste.map((r) => r.length)).toEqual([694, 694]);
  expect(reste[1]).toEqual(reste[0]);
}, 240_000);
