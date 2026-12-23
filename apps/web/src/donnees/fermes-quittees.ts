/**
 * Fermes quittées (T125) : la synchro retire leurs lignes de la base du téléphone ; ce module efface
 * ce que le stockage local en gardait à côté (./cles-par-ferme.ts). Contrat : fermes-quittees.test.ts.
 *
 * Jamais sur un doute, car une phrase dictée pas encore validée n'existe que là : il faut la synchro à
 * jour, la ferme absente de la base du téléphone, ET absente de la réponse du serveur (GET /moi). Une
 * liste pas encore arrivée, vide par erreur ou un téléphone hors ligne n'effacent rien ; on réessaie
 * à la prochaine synchro.
 */
import { effacerFerme, fermesRangees, type StockageFermes } from './cles-par-ferme.ts';

export interface OptionsFermesQuittees {
  readonly stockage: StockageFermes;
  readonly utilisateurId: string;
  /** Première synchro finie et service connecté, à l'instant de l'appel. */
  readonly synchronise: () => boolean;
  readonly fermesDeLaBase: () => Promise<readonly string[]>;
  /** Fermes du compte d'après le serveur ; null sans réponse sûre. */
  readonly fermesDuServeur: () => Promise<readonly string[] | null>;
}

export async function effacerFermesQuittees(o: OptionsFermesQuittees): Promise<void> {
  const absentes = async (): Promise<readonly string[]> => {
    const rangees = fermesRangees(o.stockage, o.utilisateurId);
    if (rangees.length === 0) return [];
    const deLaBase = await o.fermesDeLaBase();
    return rangees.filter((f) => !deLaBase.includes(f));
  };
  if (!o.synchronise() || (await absentes()).length === 0) return;
  const duServeur = await o.fermesDuServeur();
  if (duServeur === null) return;
  // Relues après la réponse : une ferme a pu arriver, la synchro se perdre.
  const quittees = (await absentes()).filter((f) => !duServeur.includes(f));
  if (!o.synchronise()) return;
  for (const f of quittees) effacerFerme(o.stockage, o.utilisateurId, f);
}
