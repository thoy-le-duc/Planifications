/** T168 — récolté sur prévu, dans le détail d'une série. Chargé à l'ouverture du détail, pas avant. */
import { useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { lireRecolteSerie, type RecolteSerie as Lue } from '../recoltes/lecture.ts';

export interface ProprietesRecolteSerie {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly serieId: string;
}

export default function RecolteSerie({ porte, fermeId, serieId }: ProprietesRecolteSerie) {
  const [lue, setLue] = useState<Lue | null>(null);
  useEffect(() => {
    let actif = true;
    lireRecolteSerie(porte, fermeId, serieId).then(
      (l) => {
        if (actif) setLue(l);
      },
      (e: unknown) => {
        console.error('Récolte illisible', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, serieId]);
  if (lue === null) return null;
  return (
    <div data-testid="recolte-serie">
      <p>
        <strong>Récolte : </strong>
        {lue.lignes.length === 0 ? 'rien de noté' : lue.lignes.join(' · ')}
      </p>
      {lue.sansRendement && <p>Attendu : rendement à renseigner dans l’itinéraire.</p>}
    </div>
  );
}
