/** T168 — récolté sur prévu, dans le détail d'une série. Chargé à l'ouverture du détail, pas avant. */
import { useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { garderRendement, lireProposition, type Garde, type Proposition } from '../recoltes/garder.ts';
import { lireRecolteSerie, type RecolteSerie as Lue } from '../recoltes/lecture.ts';

export interface ProprietesRecolteSerie {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly serieId: string;
  readonly aujourdhui: string;
  /** Le rendement vient d'être gardé : l'écran offre « Annuler ». Null : la série n'est pas modifiable ici. */
  readonly surGarde: ((garde: Garde) => void) | null;
}

/** « Garder 3,9 kg/m pour l'an prochain ? » : rien ne s'écrit sans le tap ; « Annuler » est au bandeau. */
function Proposer({ porte, fermeId, serieId, aujourdhui, surGarde }: ProprietesRecolteSerie & { readonly surGarde: (garde: Garde) => void }) {
  const [proposition, setProposition] = useState<Proposition | null>(null);
  const [echec, setEchec] = useState(false);
  const [occupe, setOccupe] = useState(false);
  useEffect(() => {
    let actif = true;
    lireProposition(porte, fermeId, serieId, aujourdhui).then(
      (p) => {
        if (actif) setProposition(p);
      },
      (e: unknown) => {
        console.error('Proposition illisible', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, serieId, aujourdhui]);
  if (proposition === null) return null;
  const garder = () => {
    setOccupe(true);
    setEchec(false);
    garderRendement({ porte, fermeId, maintenant: () => new Date() }, proposition, aujourdhui).then(surGarde, (e: unknown) => {
      console.error('Rendement non enregistré', e);
      setEchec(true);
      setOccupe(false);
    });
  };
  return (
    <>
      <p>{proposition.texte}</p>
      <button type="button" className="plan-garder" disabled={occupe} onClick={garder}>
        Garder
      </button>
      {echec && <p role="alert">Rien n’a été enregistré.</p>}
    </>
  );
}

export default function RecolteSerie(props: ProprietesRecolteSerie) {
  const { porte, fermeId, serieId } = props;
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
      {props.surGarde !== null && <Proposer {...props} surGarde={props.surGarde} />}
    </div>
  );
}
