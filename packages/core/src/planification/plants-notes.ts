/**
 * T144 — les plants dits, gardés avec la série dans la clé `plantsNotes` de ses paramètres : combien, combien
 * n'ont pas trouvé de place, et la densité tapée quand l'itinéraire ne la dit pas. Une clé en plus de
 * l'instantané, que le serveur et les téléphones d'avant gardent sans la lire. Pur. Contrat : ./plants-notes.test.ts.
 */
export interface PlantsNotes {
  /** Plants dits, ceux sans place compris ; null : les planches ont changé depuis, le nombre ne vaut plus. */
  readonly nombre: number | null;
  readonly sansPlace: number;
  readonly rangs?: number;
  readonly ecartementCm?: number;
  readonly plantsParPain?: number;
}

type Objet = Readonly<Record<string, unknown>>;
const objet = (v: unknown): Objet | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Objet) : null);
const positif = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const entier = (v: unknown): v is number => positif(v) && Number.isInteger(v);

export function lirePlantsNotes(parametres: unknown): PlantsNotes | null {
  const n = objet(objet(parametres)?.plantsNotes);
  if (n === null || !(n.nombre === null || entier(n.nombre)) || !(n.sansPlace === 0 || entier(n.sansPlace))) return null;
  return {
    nombre: n.nombre,
    sansPlace: n.sansPlace,
    ...(entier(n.rangs) ? { rangs: n.rangs } : {}),
    ...(positif(n.ecartementCm) ? { ecartementCm: n.ecartementCm } : {}),
    ...(entier(n.plantsParPain) ? { plantsParPain: n.plantsParPain } : {}),
  };
}

/** Le texte JSON des paramètres avec ces notes ; null : sans. Un texte illisible revient tel quel. */
export function noterPlants(parametresTexte: string, notes: PlantsNotes | null): string {
  let lus: Objet | null;
  try {
    lus = objet(JSON.parse(parametresTexte));
  } catch {
    return parametresTexte;
  }
  if (lus === null || (notes === null && lus.plantsNotes === undefined)) return parametresTexte;
  const reste = Object.fromEntries(Object.entries(lus).filter(([cle]) => cle !== 'plantsNotes'));
  return JSON.stringify(notes === null ? reste : { ...reste, plantsNotes: notes });
}

/** L'itinéraire recopié sur une série existante : elle garde ses plants. */
export function reporterPlantsNotes(nouveau: string, avant: string): string {
  let notes: PlantsNotes | null = null;
  try {
    notes = lirePlantsNotes(JSON.parse(avant));
  } catch {
    // Paramètres d'avant illisibles : rien à reporter.
  }
  return notes === null ? nouveau : noterPlants(nouveau, notes);
}

/**
 * Les paramètres pour compter les plants : la densité tapée complète ce que l'itinéraire ne dit pas. Un semis
 * à la volée ou au mètre garde la sienne, qui compte les grammes ou les graines.
 */
export function avecDensiteNotee<T extends Objet>(parametres: T): T {
  const notes = lirePlantsNotes(parametres);
  if (notes === null) return parametres;
  const d = objet(parametres.densite) ?? {};
  if (d.facon === 'contenants') return notes.plantsParPain === undefined || entier(d.trousParContenant) ? parametres : { ...parametres, densite: { facon: 'contenants', trousParContenant: notes.plantsParPain } };
  if (parametres.mode === 'semis_direct' && d.facon !== 'ecartement') return parametres;
  if (notes.rangs === undefined && notes.ecartementCm === undefined) return parametres;
  return {
    ...parametres,
    densite: {
      ...d,
      facon: 'ecartement',
      rangsParPlanche: entier(d.rangsParPlanche) ? d.rangsParPlanche : notes.rangs,
      ecartementSurRangCm: positif(d.ecartementSurRangCm) ? d.ecartementSurRangCm : notes.ecartementCm,
    },
  };
}
