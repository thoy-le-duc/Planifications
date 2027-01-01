/**
 * T117 (règle 2) — les calques de la vue 3D : Noms, Travaux, Vannes, Arrosage et chauffage. À l'ouverture, aucun ; T118 : sauf
 * « Circulation » (véhicules décoratifs), cochée par défaut ;
 * le choix est retenu sur l'appareil (stockage local). Tout accès au stockage est protégé : indisponible, plein ou
 * rempli d'autre chose, on retombe sur « rien d'affiché » sans jamais lever d'exception. Contrat : ./calques.test.ts.
 */
export interface Calques {
  readonly noms: boolean;
  readonly travaux: boolean;
  readonly vannes: boolean;
  readonly arrosage: boolean;
  /** T118 : les véhicules qui circulent. Cochée par défaut ; décochée, aucun véhicule ni animation. */
  readonly circulation: boolean;
  /** T122a : les planches à la couleur de leur famille de cultures. Décochée par défaut (ou absente) : la ferme a ses couleurs naturelles. */
  readonly familles?: boolean;
}

export const CALQUES_VIDES: Calques = { noms: false, travaux: false, vannes: false, arrosage: false, circulation: true };

export interface StockageCalques {
  readonly getItem: (cle: string) => string | null;
  readonly setItem: (cle: string, valeur: string) => void;
}

export const CLE_CALQUES = 'planif.plan3d.calques';

function stockageLocal(): StockageCalques | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Les calques retenus (ou aucun) ; une valeur qui n'est pas un booléen compte pour « éteint ». */
export function lireCalques(stockage: StockageCalques | null = stockageLocal()): Calques {
  try {
    const brut = stockage?.getItem(CLE_CALQUES) ?? null;
    if (brut === null) return { ...CALQUES_VIDES };
    const lu: unknown = JSON.parse(brut);
    if (typeof lu !== 'object' || lu === null || Array.isArray(lu)) return { ...CALQUES_VIDES };
    const v = lu as Readonly<Record<string, unknown>>;
    return { noms: v.noms === true, travaux: v.travaux === true, vannes: v.vannes === true, arrosage: v.arrosage === true, circulation: v.circulation !== false, ...(v.familles === true ? { familles: true } : {}) };
  } catch {
    return { ...CALQUES_VIDES };
  }
}

/** Retient le choix ; sans effet si le stockage refuse. */
export function ecrireCalques(calques: Calques, stockage: StockageCalques | null = stockageLocal()): void {
  try {
    stockage?.setItem(CLE_CALQUES, JSON.stringify(calques));
  } catch {
    // Stockage indisponible : le choix vaut pour cette ouverture seulement.
  }
}
