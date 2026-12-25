/**
 * T157 — l'arrachage noté d'une planche, dans le détail de sa barre : la date se corrige, la saisie s'annule.
 * Rien n'est effacé : une correction ou une annulation de plus au journal. Chargé à la demande.
 */
import { useEffect, useId, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { annulerArrachage, autresPlanches, daterArrachage } from './arrachage-serie.ts';

export interface ProprietesArrachageNote {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly plancheId: string;
  readonly arrachageId: string;
  readonly date: string;
  /** Un arrachage ne vient pas avant la mise en place. */
  readonly depuis: string;
  readonly surFait: () => void;
}

export function ArrachageNote({ porte, fermeId, aujourdhui, plancheId, arrachageId, date, depuis, surFait }: ProprietesArrachageNote) {
  const id = useId();
  const [autres, setAutres] = useState<readonly string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    let actif = true;
    autresPlanches(porte, fermeId, arrachageId, plancheId).then(
      (codes) => {
        if (actif) setAutres(codes);
      },
      (erreur: unknown) => {
        console.error('Arrachage illisible', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, arrachageId, plancheId]);

  const ecrire = (action: () => Promise<boolean>): void => {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    action()
      .then(
        (fait) => {
          if (fait) surFait();
          else setMessage('Cet arrachage a changé entre-temps : fermez, puis rouvrez.');
        },
        (erreur: unknown) => {
          console.error('Arrachage non modifié', erreur);
          setMessage('Rien n’a été enregistré : réessayez.');
        },
      )
      .finally(() => {
        setOccupe(false);
      });
  };
  return (
    <div className="plan-arrachage" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      <label htmlFor={id}>Date de l’arrachage</label>
      <input
        id={id}
        type="date"
        value={date}
        min={depuis}
        max={aujourdhui}
        disabled={occupe}
        onChange={(e) => {
          const choisie = e.target.value;
          if (choisie !== '' && choisie !== date && choisie >= depuis && choisie <= aujourdhui) ecrire(() => daterArrachage(porte, fermeId, aujourdhui, arrachageId, choisie));
        }}
      />
      <button
        type="button"
        className="plan-modifier"
        disabled={occupe}
        onClick={() => {
          ecrire(() => annulerArrachage(porte, fermeId, aujourdhui, arrachageId).then(() => true));
        }}
      >
        Annuler l’arrachage
      </button>
      {autres.length > 0 && <p>Noté en même temps sur {autres.slice(0, 6).join(', ')}{autres.length > 6 && ` et ${String(autres.length - 6)} autres`} : le changement vaut pour toutes.</p>}
      {message !== null && <p role="alert">{message}</p>}
    </div>
  );
}
