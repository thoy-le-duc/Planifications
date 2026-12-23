/** T105 — propriétés de l'écran « Dicter ». Contrat complet : packages/core/src/dictee/test/contrat.ts. */
import type { PorteDonnees } from '@planif/sync';
import type { DemandeDictee, ResultatDictee } from '../../../../../../packages/core/src/dictee/test/contrat.ts';

/** Clé de stockage de l'accord (envoi à DeepSeek), sur l'appareil. */
export const CLE_ACCORD = 'planif.dictee.accord';

export interface ProprietesEcranDicter {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly utilisateurId: string;
  readonly envoyer: (fermeId: string, demande: DemandeDictee) => Promise<ResultatDictee>;
  readonly ici?: { readonly id: string; readonly nom: string } | null;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: () => string;
  /** Défaut : localStorage. */
  readonly stockage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}
