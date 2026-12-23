/**
 * T122c — les gestes à hauteur d'homme, purs. Un doigt : de côté, il tourne la tête (et la penche) ;
 * vers le haut ou le bas, il fait avancer ou reculer, et marcher tant qu'il est tenu. Deux doigts
 * vers le haut, ou qui s'écartent, avancent. Sous le seuil, c'est un tap : rien ne bouge.
 * Contrat : ./test/contrat-allee.ts.
 */
export interface Mouvement {
  /** Mètres vers l'avant (négatif : à reculons). */
  readonly avance: number;
  /** Radians à ajouter au cap et à l'inclinaison. */
  readonly tourne: number;
  readonly penche: number;
}

export interface GesteAPied {
  pose: (id: number, x: number, y: number, seuil: number) => void;
  bouge: (id: number, x: number, y: number) => Mouvement | null;
  /** Le doigt se lève ; vrai : c'était un tap. */
  leve: (id: number) => boolean;
  annule: () => void;
  /** Mètres à faire à cette image (`dtS` secondes après la précédente) : ce que le doigt a demandé et la marche, plafonnés. */
  image: (dtS: number) => number;
  /** Vitesse (m/s) tant que le doigt reste loin de son départ, après un glissé vers le haut ou le bas. */
  readonly vitesse: number;
}

/** Le décor suit le doigt : un écran de téléphone de large vaut un quart de tour. */
const RADIANS_PAR_PX = 0.004;
/** En marchant, le même doigt oriente, deux fois moins : on ne vire pas sans le vouloir. */
const PART_EN_MARCHE = 0.5;
const METRES_PAR_PX = 0.012;
/** Doigt tenu : au-delà de cette distance (px), on marche, d'autant plus vite qu'il est loin ; à reculons, moins vite. */
const REPOS_PX = 40;
const VITESSE_PAR_PX = 0.02;
const VITESSE_MAX = 2.2;
const VITESSE_RECUL = 1.2;
/** Un coup de doigt n'est pas un bond : au plus cette allure (m/s), et cette avance gardée en réserve (m). */
const ALLURE_MAX = 7;
const RESERVE_MAX_M = 1.5;
/** Une image très en retard compte pour celle-ci. */
const IMAGE_MAX_S = 0.05;

const borne = (v: number, max: number): number => Math.min(max, Math.max(-max, v));

export function creerGeste(): GesteAPied {
  const doigts = new Map<number, { x: number; y: number }>();
  /** `fini` : deux doigts ont été posés, ou le geste est annulé ; plus rien jusqu'à ce que tous soient levés. */
  let mode: 'attente' | 'tete' | 'marche' | 'deux' | 'fini' = 'attente';
  let depart = { x: 0, y: 0, seuil: 0 };
  let vitesse = 0;
  /** Ce que le doigt a demandé et qui n'est pas encore fait ; perdu quand il se lève. */
  let reste = 0;
  const demander = (m: Mouvement): Mouvement => {
    reste = borne(reste + m.avance, RESERVE_MAX_M);
    return m;
  };
  const arreter = (): void => {
    vitesse = 0;
    reste = 0;
  };
  const ecart = (): number => {
    const [a, b] = [...doigts.values()];
    return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
  };
  return {
    get vitesse() {
      return vitesse;
    },
    pose(id, x, y, seuil) {
      if (doigts.size === 0) {
        mode = 'attente';
        depart = { x, y, seuil };
      }
      doigts.set(id, { x, y });
      if (doigts.size > 1) mode = doigts.size === 2 && mode !== 'fini' ? 'deux' : 'fini';
      arreter();
    },
    bouge(id, x, y) {
      const d = doigts.get(id);
      if (d === undefined || mode === 'fini') return null;
      if (mode === 'deux') {
        const avant = ecart();
        const dy = y - d.y;
        d.x = x;
        d.y = y;
        // Chaque doigt compte pour moitié : les deux ensemble avancent comme un seul.
        return demander({ avance: ((ecart() - avant - dy) / 2) * METRES_PAR_PX, tourne: 0, penche: 0 });
      }
      if (mode === 'attente') {
        const [dx, dy] = [x - depart.x, y - depart.y];
        if (Math.hypot(dx, dy) <= depart.seuil) return null;
        mode = Math.abs(dy) > Math.abs(dx) ? 'marche' : 'tete';
        // Le geste part d'ici : la vue ne saute pas du seuil franchi.
        d.x = x;
        d.y = y;
        depart = { ...depart, x, y };
        return null;
      }
      const [dx, dy] = [x - d.x, y - d.y];
      d.x = x;
      d.y = y;
      if (mode === 'tete') return { avance: 0, tourne: dx * RADIANS_PAR_PX, penche: dy * RADIANS_PAR_PX };
      const loin = depart.y - y;
      const v = Math.max(0, Math.abs(loin) - REPOS_PX) * VITESSE_PAR_PX;
      vitesse = loin > 0 ? Math.min(VITESSE_MAX, v) : -Math.min(VITESSE_RECUL, v);
      return demander({ avance: -dy * METRES_PAR_PX, tourne: dx * RADIANS_PAR_PX * PART_EN_MARCHE, penche: 0 });
    },
    leve(id) {
      if (!doigts.delete(id)) return false;
      const tap = mode === 'attente';
      arreter();
      mode = 'fini';
      return tap;
    },
    annule() {
      doigts.clear();
      arreter();
      mode = 'fini';
    },
    image(dtS) {
      const dt = Math.min(IMAGE_MAX_S, dtS);
      const part = borne(reste, ALLURE_MAX * dt);
      reste -= part;
      return borne(part + vitesse * dt, ALLURE_MAX * dt);
    },
  };
}
