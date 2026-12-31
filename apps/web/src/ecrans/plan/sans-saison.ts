/** T190 — aucune saison ne couvre aujourd'hui : ce que Planches et la 3D en disent. */
import type { SaisonPlan } from './calculs.ts';

export interface AvisSansSaison {
  readonly texte: string;
  /** La saison affichée est finie : l'écran montre sa fin, et aucune série ne s'y range d'office. */
  readonly finie: boolean;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function enClair(date: string): string {
  const [annee = '', mois, jour] = date.split('-');
  return `${Number(jour) === 1 ? '1er' : String(Number(jour))} ${MOIS[Number(mois) - 1] ?? ''} ${annee}`;
}

export function avisSansSaison(saisons: readonly SaisonPlan[], affichee: SaisonPlan | null, jour: string): AvisSansSaison | null {
  if (affichee === null || saisons.some((s) => s.debut <= jour && jour <= s.fin)) return null;
  const annee = jour.slice(0, 4);
  const manque = saisons.some((s) => s.debut.slice(0, 4) <= annee && annee <= s.fin.slice(0, 4)) ? 'Aucune saison ne couvre aujourd’hui.' : `Aucune saison pour ${annee}.`;
  const finie = affichee.fin < jour;
  const montree = finie ? `, terminée le ${enClair(affichee.fin)}` : affichee.debut > jour ? `, qui commence le ${enClair(affichee.debut)}` : '';
  return { texte: `${manque} Saison ${affichee.nom} affichée${montree}.`, finie };
}

/** « Planter » depuis la 3D : d'une saison finie, rien de la semaine montrée ne va au formulaire (il ouvre à la semaine du jour). */
export function demandeSansPasse<D extends { readonly emplacementId: string; readonly saisonId?: string }>(d: D, finie: boolean): D | { readonly emplacementId: string } {
  return finie ? { emplacementId: d.emplacementId } : d;
}
