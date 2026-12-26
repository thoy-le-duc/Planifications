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
}

const BOUTON = { minHeight: 48, padding: '0 20px' } as const;

/** « Garder 3,9 kg/m pour l'an prochain ? » : rien ne s'écrit sans le tap, et le tap s'annule. */
function Proposer({ porte, fermeId, serieId, aujourdhui }: ProprietesRecolteSerie) {
  const [proposition, setProposition] = useState<Proposition | null>(null);
  const [garde, setGarde] = useState<Garde | null>(null);
  const [echec, setEchec] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [tour, setTour] = useState(0);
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
  }, [porte, fermeId, serieId, aujourdhui, tour]);

  const faire = (action: () => Promise<void>) => {
    setOccupe(true);
    setEchec(false);
    action()
      .catch((e: unknown) => {
        console.error('Rendement non enregistré', e);
        setEchec(true);
      })
      .finally(() => {
        setOccupe(false);
      });
  };
  const ctx = { porte, fermeId, maintenant: () => new Date() };
  return (
    <>
      {garde !== null ? (
        <p>
          {garde.texte}{' '}
          <button
            type="button"
            style={BOUTON}
            disabled={occupe}
            onClick={() => {
              faire(async () => {
                await garde.annuler();
                setGarde(null);
                setTour((n) => n + 1);
              });
            }}
          >
            Annuler
          </button>
        </p>
      ) : proposition === null ? null : (
        <p>
          {proposition.texte}{' '}
          <button
            type="button"
            style={BOUTON}
            disabled={occupe}
            onClick={() => {
              faire(async () => {
                setGarde(await garderRendement(ctx, proposition, aujourdhui));
              });
            }}
          >
            Garder
          </button>
        </p>
      )}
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
      <Proposer {...props} />
    </div>
  );
}
