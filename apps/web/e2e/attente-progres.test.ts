/**
 * T98 — attente d'un état stable plutôt qu'un délai fixe. Sous CPU ralenti ×4, une lecture de
 * 2 s peut en prendre davantage quand la machine est chargée : ce qui compte est qu'elle avance.
 *
 * ── Contrat (dans apps/web/e2e/outils.ts) ─────────────────────────────────────────────────────
 *
 *   attendreAvecProgres(options): Promise<void>
 *     options = {
 *       lire: () => Promise<{ fini: boolean; progres: string | number }>;  // état lu dans la page
 *       stagnationMs: number;   // échec si `progres` ne change pas pendant ce temps
 *       plafondMs: number;      // échec si l'attente totale dépasse ce temps, même en avançant
 *       intervalleMs: number;   // pause entre deux lectures
 *       maintenant?: () => number;               // horloge (ms), Date.now par défaut
 *       pause?: (ms: number) => Promise<void>;   // pause, setTimeout par défaut
 *     }
 *   Une lecture qui prend elle-même plus de la moitié de `stagnationMs` (page figée un moment : la
 *   lecture attend dans la file du fil principal) n'est pas une stagnation : le délai repart à
 *   zéro quand elle rend la main.
 *   Rend dès que `lire` annonce `fini`. Rejette avec un message qui contient « stagn » si le
 *   progrès n'a pas changé depuis `stagnationMs`, ou « plafond » si `plafondMs` est dépassé.
 */
import { describe, expect, it } from 'vitest';
import { attendreAvecProgres } from './outils.ts';

/** Horloge simulée : `pause` la fait avancer. */
function horloge() {
  let t = 0;
  return {
    maintenant: () => t,
    pause: (ms: number): Promise<void> => {
      t += ms;
      return Promise.resolve();
    },
  };
}

describe('T98 : attendreAvecProgres', () => {
  it('rend dès que l’état est fini', async () => {
    const h = horloge();
    let appels = 0;
    await attendreAvecProgres({
      lire: () => {
        appels += 1;
        return Promise.resolve({ fini: appels >= 3, progres: appels });
      },
      stagnationMs: 1_000,
      plafondMs: 10_000,
      intervalleMs: 100,
      ...h,
    });
    expect(appels).toBe(3);
  });

  it('une attente plus longue que la stagnation passe tant que le progrès avance', async () => {
    const h = horloge();
    let semaine = 0;
    await attendreAvecProgres({
      lire: () => {
        semaine += 1;
        return Promise.resolve({ fini: semaine > 40, progres: semaine });
      },
      stagnationMs: 1_000,
      plafondMs: 60_000,
      intervalleMs: 250,
      ...h,
    });
    expect(h.maintenant()).toBeGreaterThan(1_000);
  });

  it('le progrès ne change plus pendant la stagnation : échec', async () => {
    const h = horloge();
    await expect(
      attendreAvecProgres({
        lire: () => Promise.resolve({ fini: false, progres: 'figé' }),
        stagnationMs: 1_000,
        plafondMs: 60_000,
        intervalleMs: 250,
        ...h,
      }),
    ).rejects.toThrow(/stagn/i);
    expect(h.maintenant()).toBeLessThanOrEqual(1_250);
  });

  it('le plafond total est tenu même quand le progrès avance', async () => {
    const h = horloge();
    let n = 0;
    await expect(
      attendreAvecProgres({
        lire: () => {
          n += 1;
          return Promise.resolve({ fini: false, progres: n });
        },
        stagnationMs: 1_000,
        plafondMs: 5_000,
        intervalleMs: 250,
        ...h,
      }),
    ).rejects.toThrow(/plafond/i);
  });

  it('une lecture elle-même très lente (page figée un moment) ne compte pas comme une stagnation', async () => {
    const h = horloge();
    let appels = 0;
    await attendreAvecProgres({
      lire: async () => {
        appels += 1;
        // 2e lecture : la page est figée 20 s, puis rend le même état ; ensuite, elle avance.
        if (appels === 2) await h.pause(20_000);
        return { fini: appels >= 4, progres: appels <= 3 ? 'même' : appels };
      },
      stagnationMs: 15_000,
      plafondMs: 120_000,
      intervalleMs: 250,
      ...h,
    });
    expect(appels).toBe(4);
  });

  it('plusieurs lectures rapides sans progrès restent une stagnation', async () => {
    const h = horloge();
    let appels = 0;
    await expect(
      attendreAvecProgres({
        lire: async () => {
          appels += 1;
          await h.pause(10);
          return { fini: false, progres: 'même' };
        },
        stagnationMs: 1_000,
        plafondMs: 60_000,
        intervalleMs: 250,
        ...h,
      }),
    ).rejects.toThrow(/stagn/i);
    expect(appels).toBeGreaterThan(2);
  });
});
