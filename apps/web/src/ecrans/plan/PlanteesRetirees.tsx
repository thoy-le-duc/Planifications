/**
 * T174 — sous le plan de Planches : une culture retirée par « Jamais plantée » et pourtant notée plantée. Une à la fois, avec
 * ce que « Rétablir la culture » rendra, et ne rendra pas. Chargé seulement si la ferme a des cultures abandonnées.
 */
import { Fragment, useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { phraseDUnite } from '../hors-sol/convertir.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import { lireRetirees, planchesEnClair, retablirCulture, SQL_RETIREES, type CultureRetiree } from './retirees.ts';

export interface ProprietesPlanteesRetirees {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly surNote: (note: ArrachageNote) => void;
}

/** Un code ne se coupe pas en fin de ligne (« T2- / P01 »). */
const Codes = ({ codes }: { readonly codes: readonly string[] }) =>
  planchesEnClair(codes)
    .split(/(?<=, )/)
    .map((c) => (
      <span key={c} className="plan-code">
        {c}
      </span>
    ));

export function PlanteesRetirees({ porte, fermeId, aujourdhui, surNote }: ProprietesPlanteesRetirees) {
  const [retirees, setRetirees] = useState<readonly CultureRetiree[]>([]);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let lecture = 0;
    const arreter = porte.surveiller({ sql: SQL_RETIREES, parametres: [fermeId], tables: ['serie', 'evenement', 'occupation', 'emplacement'] }, () => {
      const celle = ++lecture;
      lireRetirees(porte, fermeId, aujourdhui).then(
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
  }, [porte, fermeId, aujourdhui]);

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
        <strong>{c.libelle}</strong>, retirée. {c.preuve}.{' '}
        {c.reviennent.length === 0 ? (
          'Aucune planche à lui rendre.'
        ) : (
          <>
            Revient sur <Codes codes={c.reviennent} />
            {c.raisons.map((x) => (
              <Fragment key={x.raison}>
                , pas sur <Codes codes={x.codes} />, {x.raison}
              </Fragment>
            ))}
            .
          </>
        )}
        {c.reprises.slice(0, 2).map((r) => (
          <Fragment key={`${r.code}|${r.par}`}>
            {' '}
            <Codes codes={[r.code]} /> {r.aPartirDu === null ? 'porte ' : 'est prévue '}
            {/* Le deux-points ne commence jamais une ligne. */}
            <span className="plan-insecable">{r.aPartirDu === null ? 'maintenant :' : 'pour :'}</span> {r.par}
            {r.aPartirDu !== null && ` à partir du ${r.aPartirDu}`}.
          </Fragment>
        ))}
        {c.reprises.length > 2 && ` Et ${String(c.reprises.length - 2)} autres planches reprises.`}
        {autres > 0 && ` Encore ${String(autres)} culture${autres > 1 ? 's' : ''} dans ce cas.`}
      </p>
      <button type="button" disabled={occupe} onClick={rendre}>
        Rétablir la culture
      </button>
      {message !== null && <p role="alert">{message}</p>}
    </div>
  );
}
