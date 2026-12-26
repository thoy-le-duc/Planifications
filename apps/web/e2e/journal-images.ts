import type { Page } from '@playwright/test';

/**
 * T141 — ce que la page a fait pendant une mesure de temps qui échoue : les tâches longues et chaque image (rappel de
 * requestAnimationFrame), comptées depuis le départ de la mesure. Le relevé est passif (aucune image demandée en plus) et ne change
 * aucune borne ; il n'est écrit que si l'essai échoue.
 *
 * T180 — en plus : les images longues selon le navigateur (« long animation frame » : quel script, et à quel moment le rendu commence ;
 * une image longue sans script est une attente de la carte graphique ou un ramasse-miettes), les programmes WebGL compilés ou liés,
 * ce que la vue annonce de neuf (`data-*` de la vue et de la toile : un travail d'ouverture qui arrive) et l'âge de la vue prête.
 * Et, à chaque clic sur la vue prête, le temps que met la carte graphique à finir ce qu'elle avait déjà reçu (une barrière, qui n'attend
 * rien et ne demande aucune image), avec les images des 600 ms d'avant : une file encore pleine au clic, ou non.
 */
interface Releve {
  longues: { debut: number; duree: number }[];
  images: { debut: number; script: number }[];
  /** T180 : images longues, compilations WebGL et annonces de la vue, datées. */
  faits: { debut: number; duree: number; quoi: string }[];
  /** T180 : quand la vue s'est dite prête, la dernière fois. */
  pret: number | null;
  /** Range les tâches longues observées mais pas encore livrées à l'observateur. */
  vider: () => void;
}
type Fenetre = Window & { __journalImages?: Releve };

/** À appeler avant le premier `goto`. */
export async function journaliserImages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const releve: Releve = { longues: [], images: [], faits: [], pret: null, vider: () => undefined };
    const noter = (debut: number, duree: number, quoi: string): void => {
      if (releve.faits.push({ debut, duree, quoi }) > 2_000) releve.faits.splice(0, 1_000);
    };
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
    interface ImageLongue extends PerformanceEntry {
      readonly renderStart: number;
      readonly scripts: readonly { readonly invoker: string; readonly duration: number; readonly sourceCharPosition: number }[];
    }
    const rangerImages = (entrees: PerformanceEntryList): void => {
      for (const e of entrees as unknown as ImageLongue[]) {
        const scripts = e.scripts.map((s) => `${s.invoker}@${String(s.sourceCharPosition)} ${s.duration.toFixed(0)}`).join(' + ');
        const rendu = e.renderStart > 0 ? (e.renderStart - e.startTime).toFixed(0) : '?';
        noter(e.startTime, e.duration, `image longue (rendu à ${rendu} ; ${scripts || 'sans script'})`);
      }
    };
    try {
      const images = new PerformanceObserver((liste) => {
        rangerImages(liste.getEntries());
      });
      images.observe({ type: 'long-animation-frame' });
      const avant = releve.vider;
      releve.vider = () => {
        avant();
        rangerImages(images.takeRecords());
      };
    } catch {
      // navigateur sans images longues
    }
    // Seuls les appels rares sont chronométrés (compilation, liaison et sa lecture) : aucun appel de dessin.
    if (typeof WebGL2RenderingContext !== 'undefined') {
      const gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const nom of ['compileShader', 'linkProgram', 'getProgramParameter']) {
        const appel = gl[nom];
        if (appel === undefined) continue;
        gl[nom] = function (this: unknown, ...a: unknown[]): unknown {
          const debut = performance.now();
          const retour = appel.apply(this, a);
          noter(debut, performance.now() - debut, nom);
          return retour;
        };
      }
    }
    // La caméra, le compte des images et la position d'un véhicule changent à chaque image : ils ne disent rien.
    const bavards = new Set(['data-rendus', 'data-camera', 'data-vehicule']);
    new MutationObserver((changements) => {
      for (const c of changements) {
        const e = c.target as Element;
        const nom = c.attributeName ?? '';
        const lu = e.getAttribute('data-testid') ?? '';
        if (!nom.startsWith('data-') || bavards.has(nom) || (lu !== 'vue-3d' && lu !== 'toile-3d')) continue;
        const entiere = e.getAttribute(nom) ?? '';
        // Réécrit à l'identique : rien de neuf.
        if (entiere === c.oldValue) continue;
        const valeur = entiere.slice(0, 20);
        if (nom === 'data-etat' && valeur === 'pret') releve.pret = performance.now();
        noter(performance.now(), 0, `${nom}=${valeur}`);
      }
    }).observe(document, { subtree: true, attributes: true, attributeOldValue: true });
    document.addEventListener(
      'click',
      () => {
        // Vue prête seulement : le contexte de la toile existe, cet appel ne fait que le relire.
        const toile = document.querySelector<HTMLCanvasElement>('[data-testid="vue-3d"][data-etat="pret"] [data-testid="toile-3d"]');
        const contexte = toile?.getContext('webgl2');
        const barriere = contexte?.fenceSync(contexte.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!contexte || !barriere) return;
        contexte.flush();
        const fait = { debut: performance.now(), duree: 0, quoi: 'file graphique au clic, pas encore vide' };
        releve.faits.push(fait);
        const voir = (): void => {
          fait.duree = performance.now() - fait.debut;
          if (contexte.clientWaitSync(barriere, 0, 0) === contexte.TIMEOUT_EXPIRED) {
            setTimeout(voir, 4);
            return;
          }
          fait.quoi = 'file graphique du clic vidée';
          contexte.deleteSync(barriere);
        };
        setTimeout(voir, 4);
      },
      { capture: true },
    );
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
      const images = releve.images.filter((i) => i.debut + i.script >= debut - 600 && i.debut <= fin).map((i) => `${(i.debut - debut).toFixed(0)}+${i.script.toFixed(1)}`);
      const faits = releve.faits.filter((f) => dans(f.debut, f.duree)).map((f) => `${(f.debut - debut).toFixed(0)}+${f.duree.toFixed(0)} ${f.quoi}`);
      const age = releve.pret === null ? 'jamais' : `depuis ${(debut - releve.pret).toFixed(0)} ms`;
      return `vue prête ${age} ; tâches longues (début+durée, ms) : ${taches.join(', ') || 'aucune'} ; images, dès 600 ms avant (début+script, ms) : ${images.join(', ') || 'aucune'} ; faits : ${faits.slice(0, 40).join(', ') || 'aucun'}`;
    },
    // La tâche qui pose la marque finit après elle : on regarde un peu au-delà.
    [depart, depart + duree + 100] as const,
  );
}
