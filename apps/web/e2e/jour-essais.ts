/**
 * T190 — un essai ne dépend pas du jour où il tourne. La ferme de T07 a des saisons à dates fixes (2022 à 2026), la
 * ferme du jour et la démo se calculent depuis la date : ouverts à la date réelle, des essais cassaient à partir du
 * 4 janvier 2027. Ceux-là se jouent au jour des essais, dans la page comme dans Node (même constante).
 * Gardé par ./garde-fou-jour.test.ts.
 */
import type { Page } from '@playwright/test';

/**
 * Mi-décembre (S51), saison 2026 en cours : proche de ce que la CI mesurait en décembre. Ce n'est PAS le pire cas : aux
 * dernières semaines de la saison, le vol de caméra dessine plus de plants (43 600 triangles au plus le 31 décembre,
 * 33 000 ici, borne 55 000). La mesure en pleine saison reste à faire à part (ticket T190, « Mesures »).
 */
export const JOUR_ESSAIS = '2026-12-16';

/**
 * Décale l'horloge de la page au jour des essais (midi) : seul `Date` est touché, le temps avance, et les minuteries
 * comme `performance` restent celles du navigateur (les mesures ne changent pas). À appeler avant `page.goto`.
 */
export async function figerJour(page: Page, jour: string = JOUR_ESSAIS): Promise<void> {
  const decalage = new Date(`${jour}T12:00:00`).getTime() - Date.now();
  await page.addInitScript((d) => {
    // Appelée deux fois sur la même page, l'horloge ne se décale qu'une fois.
    const marque = globalThis as { __jourFige?: true };
    if (marque.__jourFige === true) return;
    marque.__jourFige = true;
    const Reelle = Date;
    class Decalee extends Reelle {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(Reelle.now() + d);
        else super(...(args as [number]));
      }
      static override now(): number {
        return Reelle.now() + d;
      }
    }
    globalThis.Date = Decalee as unknown as DateConstructor;
  }, decalage);
}
