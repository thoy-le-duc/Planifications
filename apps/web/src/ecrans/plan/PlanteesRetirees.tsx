/**
 * T174 — en tête de Planches : une culture retirée par « Jamais plantée » que le journal dit plantée. Une à la fois, avec
 * ce que « Rétablir la culture » rendra, et ne rendra pas. Chargé seulement si la ferme a des cultures abandonnées.
 */
import { useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { phraseDUnite } from '../hors-sol/convertir.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import { lireRetirees, manqueDit, planchesEnClair, retablirCulture, SQL_RETIREES, type CultureRetiree } from './retirees.ts';

export interface ProprietesPlanteesRetirees {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly surNote: (note: ArrachageNote) => void;
}

export function PlanteesRetirees({ porte, fermeId, surNote }: ProprietesPlanteesRetirees) {
  const [retirees, setRetirees] = useState<readonly CultureRetiree[]>([]);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let lecture = 0;
    const arreter = porte.surveiller({ sql: SQL_RETIREES, parametres: [fermeId], tables: ['serie', 'evenement', 'occupation', 'emplacement'] }, () => {
      const celle = ++lecture;
      lireRetirees(porte, fermeId).then(
        (l) => {
          if (celle === lecture) setRetirees(l);
        },
        (erreur: unknown) => {
          console.error('Cultures retirées illisibles', erreur);
        },
      );
    });
    return () => {
      lecture = -1;
      arreter();
    };
  }, [porte, fermeId]);

  const c = retirees[0];
  if (c === undefined) return null;
  const autres = retirees.length - 1;
  const rendre = (): void => {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    retablirCulture(porte, fermeId, c)
      .then(surNote, (erreur: unknown) => {
        console.error('Culture non rétablie', erreur);
        setMessage(phraseDUnite(erreur) ?? (erreur instanceof Error && erreur.name === 'SerieRefusee' ? `Pas rétablie : ${erreur.message}.` : 'La culture n’est pas rétablie en entier : réessayez.'));
      })
      .finally(() => {
        setOccupe(false);
      });
  };
  return (
    <div data-testid="plantee-retiree" className="plan-finies plan-retiree" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      <p>
        <strong>{c.libelle}</strong> : retirée du plan (« Jamais plantée »), mais le journal dit qu’elle a été plantée.{' '}
        {c.reviennent.length === 0 ? 'Rétablie, elle n’aurait plus de planche.' : `Elle retrouverait ${planchesEnClair(c.reviennent)}.`}
        {manqueDit(c.restent, false)}
        {autres > 0 && ` Et ${String(autres)} autre${autres > 1 ? 's' : ''} culture${autres > 1 ? 's' : ''} dans ce cas.`}
      </p>
      <button type="button" disabled={occupe} onClick={rendre}>
        Rétablir la culture
      </button>
      {message !== null && <p role="alert">{message}</p>}
    </div>
  );
}
