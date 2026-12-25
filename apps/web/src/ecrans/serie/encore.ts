/** T157 — « peut-être encore occupée », dit partout avec les mêmes mots : Planches, la 3D, planter, dicter. */
import { periodeOccupation, peutEtreEncoreLa, type Occupation } from '@planif/core';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 7 juin » ; l'année en plus quand ce n'est pas celle de `reference`. */
export function jourDit(date: string, reference: string): string {
  const [a = '', m, j] = date.split('-');
  return `${Number(j) === 1 ? '1er' : String(Number(j))} ${MOIS[Number(m) - 1] ?? ''}${reference.startsWith(a) ? '' : ` ${a}`}`;
}

/** Pourquoi : « fin prévue le 7 juin, arrachage pas noté ». */
export const pourquoiEncore = (c: { readonly au: string | null; readonly arracheeLe?: string }, aujourdhui: string): string =>
  c.arracheeLe === undefined ? `fin prévue le ${jourDit(c.au ?? '', aujourdhui)}, arrachage pas noté` : `arrachage noté le ${jourDit(c.arracheeLe, aujourdhui)}, mais une récolte est notée après`;

/** Pour une planche choisie : « T2-P02 : Batavia peut-être encore en place (fin prévue le 7 juin, arrachage pas noté) » ; null : rien à dire. */
export function encoreSur(code: string, occupations: readonly { readonly occupation: Occupation; readonly libelle: string }[], periode: { readonly du: string; readonly au: string }, aujourdhui: string): string | null {
  const la = occupations.filter((o) => peutEtreEncoreLa(o.occupation, periode));
  const derniere = la.at(-1);
  if (derniere === undefined) return null;
  const { au } = periodeOccupation(derniere.occupation);
  const { arracheeLe } = derniere.occupation;
  return `${code} : ${[...new Set(la.map((o) => o.libelle))].join(', ')} peut-être encore en place (${pourquoiEncore({ au, ...(arracheeLe === undefined ? {} : { arracheeLe }) }, aujourdhui)})`;
}
