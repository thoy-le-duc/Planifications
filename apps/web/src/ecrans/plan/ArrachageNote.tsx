/**
 * T157 — l'arrachage noté d'une planche, dans le détail de sa barre : la date se corrige, la saisie s'annule.
 * Rien n'est effacé : une correction ou une annulation de plus au journal. Quand il ne libère pas la planche (récolte
 * notée après, aucune planche dite), le détail explique pourquoi. Chargé à la demande ; seul le journal de cette série
 * est lu, à l'ouverture.
 */
import { useEffect, useId, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { jourDit } from '../../ui/jour-dit.ts';
import { annulerArrachage, arrachageDansLeJournal, autresPlanches, daterArrachage } from './arrachage-serie.ts';

export interface ProprietesArrachageNote {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly serieId: string;
  readonly plancheId: string;
  /** Celle que le plan montre ; null : la planche compte comme occupée. */
  readonly date: string | null;
  /** Un arrachage ne vient pas avant la mise en place. */
  readonly depuis: string;
  readonly surFait: () => void;
}

export function ArrachageNote({ porte, fermeId, aujourdhui, serieId, plancheId, date: montree, depuis, surFait }: ProprietesArrachageNote) {
  const id = useId();
  const [note, setNote] = useState<Awaited<ReturnType<typeof arrachageDansLeJournal>> | null>(null);
  const [autres, setAutres] = useState<readonly string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    let actif = true;
    const lire = async (): Promise<void> => {
      const trouve = await arrachageDansLeJournal(porte, fermeId, serieId, plancheId);
      const codes = trouve.id === null ? [] : await autresPlanches(porte, fermeId, trouve.id, plancheId);
      if (!actif) return;
      setNote(trouve);
      setAutres(codes);
    };
    lire().catch((erreur: unknown) => {
      console.error('Arrachage illisible', erreur);
    });
    return () => {
      actif = false;
    };
    // `montree` : la date a changé sous le détail ouvert (synchro), la saisie aussi.
  }, [porte, fermeId, serieId, plancheId, montree]);

  const arrachageId = note?.id ?? null;
  const date = montree ?? note?.date ?? null;
  const ecrire = (action: (id: string) => Promise<boolean>): void => {
    if (occupe || arrachageId === null) return;
    setOccupe(true);
    setMessage(null);
    action(arrachageId)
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
  // Un arrachage sans planche ne se corrige pas d'ici : il est dit, et « Arraché ? » note celle-ci.
  if (date === null) return note?.doute === true ? <p className="plan-arrachage">Un arrachage est noté sans dire quelles planches : celle-ci compte encore comme occupée.</p> : null;
  return (
    <div className="plan-arrachage" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      {montree === null && note !== null && (
        <p>
          {note.doute
            ? `Arrachage noté le ${jourDit(date, aujourdhui)}, mais une récolte ou une mise en place est notée après : la planche compte encore comme occupée. Corrigez la date si besoin.`
            : `Arrachage déjà noté le ${jourDit(date, aujourdhui)}. Touchez « Arraché ? » pour libérer la planche.`}
        </p>
      )}
      <label htmlFor={id}>Date de l’arrachage</label>
      <input
        id={id}
        type="date"
        value={date}
        min={depuis}
        max={aujourdhui}
        disabled={occupe || arrachageId === null}
        onChange={(e) => {
          const choisie = e.target.value;
          if (choisie !== '' && choisie !== date && choisie >= depuis && choisie <= aujourdhui) ecrire((saisie) => daterArrachage(porte, fermeId, aujourdhui, saisie, choisie));
        }}
      />
      <button
        type="button"
        className="plan-modifier"
        disabled={occupe || arrachageId === null}
        onClick={() => {
          ecrire((saisie) => annulerArrachage(porte, fermeId, aujourdhui, saisie).then(() => true));
        }}
      >
        Annuler l’arrachage
      </button>
      {autres.length > 0 && <p>Noté en même temps sur {autres.slice(0, 6).join(', ')}{autres.length > 6 && ` et ${String(autres.length - 6)} autres`} : le changement vaut pour toutes.</p>}
      {message !== null && <p role="alert">{message}</p>}
    </div>
  );
}
