/**
 * T190 — une série va dans la saison qui contient sa mise en place : le lundi d'une semaine proposée dans une
 * saison ne doit pas précéder son début. Ici et non dans ecrans/serie/ : Planches ne charge pas le formulaire.
 */
import { ajouterJours, lundiDeSemaine, semaineIso, type DateCalendaire } from '@planif/core';

/** La semaine montrée à cheval sur le début de la saison devient la première entière ; les autres restent. */
export function semaineDansLaSaison(semaine: string, debut: string): string {
  const lu = /^(\d{4})-W(\d{2})$/.exec(semaine);
  if (lu === null || debut === '' || lundiDeSemaine(Number(lu[1]), Number(lu[2])) >= debut) return semaine;
  // Première semaine dont le lundi est dans la saison : celle du début, ou la suivante.
  const s = semaineIso(debut as DateCalendaire);
  const premiere = lundiDeSemaine(s.annee, s.semaine) >= debut ? s : semaineIso(ajouterJours(debut as DateCalendaire, 7));
  return `${String(premiere.annee)}-W${String(premiere.semaine).padStart(2, '0')}`;
}
