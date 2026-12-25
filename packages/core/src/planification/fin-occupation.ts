/**
 * T157 — la fin d'une occupation, en SQL : la règle de `periodeOccupation`, UNE fois par base, pour toutes les
 * requêtes qui demandent si une culture est encore en place. Arrachée : ce jour-là. Série plantée plus tard que
 * prévu : sa fin recule d'autant. Sinon la fin prévue (DATE_SANS_FIN : sans fin). Les deux expressions sont
 * comparées à `periodeOccupation` par des tests (packages/sync/src/fin-occupation.test.ts, apps/api/src/sync/fin-occupation.integration.test.ts).
 *
 * `o` : alias de la table `occupation` dans la requête ; jamais une valeur reçue.
 */
export const finOccupationSqlite = (o: string): string =>
  `COALESCE(${o}.reel_au, CASE WHEN ${o}.serie_id IS NOT NULL AND ${o}.reel_du > ${o}.prevu_du AND ${o}.prevu_au < '9999' THEN date(${o}.prevu_au, '+' || CAST(julianday(${o}.reel_du) - julianday(${o}.prevu_du) AS INTEGER) || ' days') END, ${o}.prevu_au)`;

/** La même en Postgres (colonnes `date`). */
export const finOccupationPostgres = (o: string): string =>
  `COALESCE(${o}.reel_au, CASE WHEN ${o}.serie_id IS NOT NULL AND ${o}.reel_du > ${o}.prevu_du AND ${o}.prevu_au < DATE '9999-01-01' THEN ${o}.prevu_au + (${o}.reel_du - ${o}.prevu_du) END, ${o}.prevu_au)`;
