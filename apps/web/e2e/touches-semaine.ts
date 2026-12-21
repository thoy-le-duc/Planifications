/**
 * T116 — flèches du curseur de semaine pour les tests e2e, indépendantes du jour d'exécution : le curseur
 * démarre sur la semaine du jour, qui peut être la première ou la dernière de la saison (21 décembre 2026 :
 * dernière), où une flèche vers l'extérieur ne change rien.
 */
export type ToucheSemaine = 'ArrowRight' | 'ArrowLeft';

/** Garde chaque flèche souhaitée si elle fait bouger le curseur (de 0 à `derniere`), sinon prend l'inverse. */
export function touchesSemaine(depart: number, derniere: number, souhaitees: readonly ToucheSemaine[]): ToucheSemaine[] {
  if (derniere < 1) throw new Error('le plan n’a qu’une semaine : le curseur ne peut pas bouger');
  let position = depart;
  return souhaitees.map((t) => {
    const pas = t === 'ArrowRight' ? 1 : -1;
    const ok = position + pas >= 0 && position + pas <= derniere;
    const choisie: ToucheSemaine = ok ? t : t === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
    position += choisie === 'ArrowRight' ? 1 : -1;
    return choisie;
  });
}
