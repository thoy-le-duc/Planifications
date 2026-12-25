/** T157 — « peut-être encore occupée », dit partout avec les mêmes mots : Planches, la 3D, planter, dicter. */
import { periodeOccupation, peutEtreEncoreLa, type Occupation } from '@planif/core';
import { jourDit } from '../../ui/jour-dit.ts';

/** Pourquoi : « fin prévue le 7 juin, arrachage pas noté ». */
export const pourquoiEncore = (c: { readonly au: string | null }, aujourdhui: string): string => `fin prévue le ${jourDit(c.au ?? '', aujourdhui)}, arrachage pas noté`;

/** Pour une planche choisie : « T2-P02 : Batavia peut-être encore en place (fin prévue le 7 juin, arrachage pas noté) » ; null : rien à dire. */
export function encoreSur(code: string, occupations: readonly { readonly occupation: Occupation; readonly libelle: string }[], periode: { readonly du: string; readonly au: string }, aujourdhui: string): string | null {
  const la = occupations.filter((o) => peutEtreEncoreLa(o.occupation, periode));
  const derniere = la.at(-1);
  if (derniere === undefined) return null;
  return `${code} : ${[...new Set(la.map((o) => o.libelle))].join(', ')} peut-être encore en place (${pourquoiEncore(periodeOccupation(derniere.occupation), aujourdhui)})`;
}
