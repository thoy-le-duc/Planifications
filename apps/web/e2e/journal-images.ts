import type { Page } from '@playwright/test';

/**
 * T141 — ce que la page a fait pendant une mesure de temps qui échoue : les tâches longues et chaque image (rappel de
 * requestAnimationFrame), comptées depuis le départ de la mesure. Le relevé est passif (aucune image demandée en plus) et ne change
 * aucune borne ; il n'est écrit que si l'essai échoue.
 */
interface Releve {
  longues: { debut: number; duree: number }[];
  images: { debut: number; script: number }[];
  /** Range les tâches longues observées mais pas encore livrées à l'observateur. */
  vider: () => void;
}
type Fenetre = Window & { __journalImages?: Releve };

/** À appeler avant le premier `goto`. */
export async function journaliserImages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const releve: Releve = { longues: [], images: [], vider: () => undefined };
    (window as Fenetre).__journalImages = releve;
    const ranger = (entrees: PerformanceEntryList): void => {
      for (const e of entrees) releve.longues.push({ debut: e.startTime, duree: e.duration });
    };
    try {
      const observateur = new PerformanceObserver((liste) => {
        ranger(liste.getEntries());
      });
      observateur.observe({ type: 'longtask' });
      releve.vider = () => {
        ranger(observateur.takeRecords());
      };
    } catch {
      // navigateur sans tâches longues : seules les images sont relevées
    }
    const natif = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (rappel: FrameRequestCallback): number =>
      natif((t: number) => {
        const debut = performance.now();
        try {
          rappel(t);
        } finally {
          // Borné : le relevé ne grossit pas pendant tout un essai.
          if (releve.images.push({ debut, script: performance.now() - debut }) > 2_000) releve.images.splice(0, 1_000);
        }
      });
  });
}

/** La ligne à écrire pour une mesure partie à `depart` (ms, horloge de la page) et finie `duree` ms plus tard. */
export async function lireJournalImages(page: Page, depart: number, duree: number): Promise<string> {
  return page.evaluate(
    ([debut, fin]) => {
      const releve = (window as Fenetre).__journalImages;
      if (releve === undefined) return 'page non instrumentée';
      // Les tâches longues arrivent en différé : on vide la file avant de lire.
      releve.vider();
      const dans = (d: number, long: number): boolean => d + long >= debut && d <= fin;
      const taches = releve.longues.filter((t) => dans(t.debut, t.duree)).map((t) => `${(t.debut - debut).toFixed(0)}+${t.duree.toFixed(0)}`);
      const images = releve.images.filter((i) => dans(i.debut, i.script)).map((i) => `${(i.debut - debut).toFixed(0)}+${i.script.toFixed(1)}`);
      return `tâches longues (début+durée, ms) : ${taches.join(', ') || 'aucune'} ; images (début+script, ms) : ${images.join(', ') || 'aucune'}`;
    },
    // La tâche qui pose la marque finit après elle : on regarde un peu au-delà.
    [depart, depart + duree + 100] as const,
  );
}
