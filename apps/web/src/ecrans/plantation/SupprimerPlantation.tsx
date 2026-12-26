/**
 * T142 — « Supprimer cette plantation » (détail de Planches), pour une erreur de saisie : la confirmation
 * nomme la culture et toutes ses planches ; annulable. Une plantation qui a une campagne n'est pas une
 * erreur de saisie : elle ne se supprime pas ici. T178 : ni si une récolte n'aurait plus de culture ; quand une
 * autre pérenne était là ce jour-là, la récolte lui reste, et la confirmation le dit.
 */
import { useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { dire, ecrireOuConvertir, type Converti } from '../hors-sol/convertir.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { lieuPlantation } from './calculs.ts';
import { lirePlantables } from './donnees.ts';
import { phraseGardees, phraseRecoltee, preparerSuppression } from './ecritures.ts';

export interface ProprietesSupprimerPlantation {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly plantationId: string;
  /** « Asperge, plantée en 2019 ». */
  readonly nom: string;
  readonly aujourdhui: string;
  readonly surSupprimee: (annuler: () => Promise<Converti | null>) => void;
  readonly surGarder: () => void;
}

/** Toutes les planches de la plantation, celles hors du plan affiché comprises : « Asperges · rangs R1, R2 ». */
async function lireLieu(porte: PorteDonnees, fermeId: string, plantationId: string, aujourdhui: string): Promise<string> {
  const { planches } = await lirePlantables(porte, fermeId, aujourdhui, await lireBibliotheque(porte, fermeId, aujourdhui));
  return lieuPlantation(planches.filter((p) => p.occupations.some(({ occupation: { occupant } }) => occupant.sorte === 'plantation' && occupant.plantationId === plantationId)));
}

export function SupprimerPlantation({ porte, fermeId, plantationId, nom, aujourdhui, surSupprimee, surGarder }: ProprietesSupprimerPlantation) {
  const [lieu, setLieu] = useState<string | null>(null);
  const [gardees, setGardees] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    let actif = true;
    porte
      .lire('SELECT id FROM campagne WHERE plantation_id = ? AND supprime_le IS NULL LIMIT 1', [plantationId])
      .then(async (campagnes) => {
        if (campagnes.length > 0) return null;
        const suppression = await preparerSuppression(porte, [plantationId]);
        if (actif) setGardees(phraseGardees(suppression.gardees, aujourdhui));
        return lireLieu(porte, fermeId, plantationId, aujourdhui);
      })
      .then(
        (l) => {
          if (!actif) return;
          if (l === null) setMessage('Cette plantation a une campagne de récolte : elle ne se supprime pas, ses récoltes seraient perdues. Si les plants ont été arrachés, touchez « Arracher ».');
          else setLieu(l);
        },
        (erreur: unknown) => {
          const recoltee = phraseRecoltee(erreur, aujourdhui);
          if (recoltee !== null) {
            if (actif) setMessage(recoltee);
            return;
          }
          console.error('Plantation : planches illisibles', erreur);
          if (actif) setMessage('Ce téléphone n’a pas répondu : fermez, puis réessayez.');
        },
      );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, plantationId, aujourdhui]);
  const supprimer = async (): Promise<void> => {
    setOccupe(true);
    setMessage(null);
    let retablir: Awaited<ReturnType<typeof preparerSuppression>>['retablir'];
    try {
      const suppression = await preparerSuppression(porte, [plantationId]);
      await porte.ecrireEnsemble(suppression.ordres);
      retablir = suppression.retablir;
    } catch (erreur) {
      console.error('Plantation : suppression impossible', erreur);
      const recoltee = phraseRecoltee(erreur, aujourdhui);
      if (recoltee !== null) setLieu(null);
      setMessage(recoltee ?? 'Rien n’a été supprimé : ce téléphone a refusé l’écriture. Réessayez.');
      setOccupe(false);
      return;
    }
    surSupprimee(async () => dire(await ecrireOuConvertir(porte, retablir())));
  };
  return (
    <>
      {message !== null && (
        <p role="alert" className="plan-detail-culture">
          {message}
        </p>
      )}
      {lieu !== null && (
        <div role="group" aria-label="Confirmer la suppression" data-testid="confirmer-suppression" className="plan-suppression">
          <p>
            Pour une erreur de saisie seulement : elle disparaît, passé compris. Si les plants ont été arrachés, gardez-la et touchez « Arracher ».
          </p>
          <p>
            Supprimer <strong>{nom}</strong> ? {lieu === '' ? 'Elle n’a plus de planche en service.' : `Ces planches seront libérées : ${lieu}.`}
          </p>
          {gardees !== null && <p data-testid="recoltes-gardees">{gardees}</p>}
          <button
            type="button"
            className="plan-modifier plan-supprimer"
            disabled={occupe}
            onClick={() => void supprimer()}
          >
            Supprimer
          </button>
          <button
            type="button"
            className="plan-modifier"
            disabled={occupe}
            onClick={surGarder}
          >
            Garder
          </button>
        </div>
      )}
    </>
  );
}
