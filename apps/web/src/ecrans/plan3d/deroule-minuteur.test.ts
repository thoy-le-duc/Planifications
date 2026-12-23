/**
 * T132 — un minuteur qui sonne un rien trop tôt (les navigateurs arrondissent leurs horloges) ne retarde pas une semaine d'un tour
 * entier : elle passe à son échéance. Avant, elle attendait la suivante, et les deux s'annonçaient dans la même image.
 */
import { expect, it } from 'vitest';
import { piloterLecture } from './deroule.ts';

it('T132 : réveil à 249,9 ms pour 250, l’échéance passe pendant le rappel : la semaine suit aussitôt', () => {
  // Chaque lecture de l'horloge avance de 0,2 ms.
  let t = 0;
  let suivant: { readonly rappel: () => void; readonly delai: number } | null = null;
  const semaines: number[] = [];
  piloterLecture({
    horloge: {
      maintenant: () => (t += 0.2),
      programmer: (rappel, delai) => {
        suivant = { rappel, delai };
        return () => undefined;
      },
    },
    semaine: 0,
    nbSemaines: 20,
    vitesse: 4,
    surSemaine: (s) => semaines.push(s),
    surFin: () => undefined,
  });
  const lire = (): { readonly rappel: () => void; readonly delai: number } => suivant ?? { rappel: () => undefined, delai: Number.NaN };
  // Départ lu à 0,2 ms : l'échéance de la semaine 1 est à 250,2 ms ; le rappel lit 250,1 ms, puis l'horloge la dépasse.
  t = 249.9;
  lire().rappel();
  expect(semaines).toEqual([]);
  expect(lire().delai).toBeLessThan(1);
  lire().rappel();
  expect(semaines).toEqual([1]);
});
