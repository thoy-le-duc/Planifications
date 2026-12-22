/**
 * T105 — « Valider » : les écritures d'une dictée, par les chemins existants seulement (série de T12,
 * « Fait » et récolte de T13), source 'voix'. Une écriture refusée défait les précédentes : tout ou rien.
 */
import type { PorteDonnees } from '@planif/sync';
import { annulerSaisie, evenementDuJournal, marquerFait, marquerTravailFait, noterRecolte, SaisiePlusEnVigueur, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import type { Culture } from '../aujourdhui/calculs.ts';
import { creerSerie, supprimerSerieCreee } from '../serie/ecritures.ts';
import type { Ecriture } from './analyse.ts';

export interface EcrituresLigne {
  readonly date: string;
  readonly ecritures: readonly Ecriture[];
}

type Defaire = () => Promise<unknown>;

/** Écrit tout ; rend de quoi tout défaire (dans l'ordre inverse). Rejette sans rien laisser derrière. */
export async function ecrireDictee(porte: PorteDonnees, fermeId: string, lignes: readonly EcrituresLigne[]): Promise<() => Promise<void>> {
  const pile: Defaire[] = [];
  const series = { porte, fermeId, maintenant: () => new Date() };
  const annulerTout = async (): Promise<void> => {
    for (let defaire = pile.at(-1); defaire !== undefined; defaire = pile.at(-1)) {
      await defaire();
      pile.pop();
    }
  };
  try {
    for (const { date, ecritures } of lignes) {
      const ctx: ContexteEcriture = { porte, fermeId, aujourdhui: date, source: 'voix' };
      const noter = async (saisie: Promise<string>): Promise<void> => {
        const id = await saisie;
        pile.push(async () => {
          const ev = await evenementDuJournal(ctx, id);
          if (ev === null) return;
          await annulerSaisie(ctx, ev).catch((e: unknown) => {
            // Déjà annulée ailleurs : c'est ce qu'on voulait.
            if (!(e instanceof SaisiePlusEnVigueur)) throw e;
          });
        });
      };
      for (const e of ecritures) {
        switch (e.sorte) {
          case 'serie': {
            const rotationAcceptee = e.rotation === null ? null : JSON.stringify({ famille: e.rotation.famille, delai_ans: e.rotation.delaiAns, le: new Date().toISOString() });
            const id = await creerSerie(series, { ...e.serie, rotationAcceptee });
            pile.push(() => supprimerSerieCreee(series, id));
            if (e.etape !== null) {
              const culture = { ...e.culture, cible: { sorte: 'serie', serieId: id }, cibleId: id } as Culture;
              await noter(marquerFait(ctx, culture, e.etape));
            }
            break;
          }
          case 'fait':
            await noter(marquerFait(ctx, e.culture, e.etape));
            break;
          case 'recolte':
            await noter(noterRecolte(ctx, e.culture, e.quantite, e.unite, e.note));
            break;
          case 'travail': {
            const { tache, culture } = e.tache;
            if (tache.etape === 'travail') await noter(marquerTravailFait(ctx, culture, tache.travail, tache.datePrevue));
            else if (tache.etape !== 'debut_recolte') await noter(marquerFait(ctx, culture, tache.etape));
            break;
          }
        }
      }
    }
  } catch (erreur) {
    await annulerTout();
    throw erreur;
  }
  return annulerTout;
}
