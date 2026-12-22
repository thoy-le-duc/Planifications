/**
 * T119 — la fiche d'une planche touchée dans la 3D : où l'on est, ce qui y pousse (ou « Libre » et
 * jusqu'à quand), ce qui vient après, ce qu'il faut prévoir (graines, plants), et « Planter ici ».
 * DOM seul (ni three ni fiber), chargée à la demande. Contrat : ./test/contrat-planche.ts.
 */
import { useEffect, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import type { Plan } from '../plan/calculs.ts';
import { lireBesoinsSerie, type BesoinsDeSerie } from '../serie/besoins-serie.ts';
import { dateCourte, semaineDe } from '../serie/calculs.ts';
import { contenuFiche, type CultureFiche } from './fiche-planche.ts';
import './fiche-planche.css';

export interface DemandePlantation {
  readonly emplacementId: string;
  /** 'AAAA-Www' : la semaine affichée. */
  readonly semaine: string;
  readonly saisonId: string;
}

/** Ce que la scène sait déjà de la culture dessinée (moteur de croissance) : son stade et sa récolte. */
export interface StadeAffiche {
  readonly stade: string;
  readonly recolte: { readonly phase: string };
}

export interface ProprietesFichePlanche {
  readonly porte: PorteDonnees;
  readonly plan: Plan;
  readonly plancheId: string;
  readonly semaine: number;
  readonly occupationId: string | null;
  readonly stade?: StadeAffiche | null | undefined;
  readonly surPlanter?: ((d: DemandePlantation) => void) | undefined;
  /** T105 : « Dicter ici » : l'onglet Dicter, avec cette planche. */
  readonly surDicter?: ((emplacementId: string) => void) | undefined;
  readonly surFermer: () => void;
}

const RECOLTES: Readonly<Record<string, string | undefined>> = { 'fruits-en-formation': 'Récolte proche', 'a-recolter': 'À récolter', 'fin-de-recolte': 'Dernières récoltes' };
const STADES: Readonly<Record<string, string | undefined>> = {
  levee: 'Levée',
  croissance: 'En croissance',
  pleine_production: 'Pleine production',
  fin: 'Fin de culture',
  debourrement: 'Débourrement',
  pleine_vegetation: 'En végétation',
  repos: 'Au repos',
};

/** « 5 avr. (S14) ». */
const quand = (date: string): string => `${dateCourte(date)} (S${semaineDe(date).slice(6)})`;
/** Une occupation sans fin prévue porte une date lointaine : on ne l'écrit pas. */
const finie = (au: string | null): au is string => au !== null && !au.startsWith('9999');

function periode(c: CultureFiche): string {
  const debut = c.etat === 'reel' ? `En place depuis le ${quand(c.du)}` : `Prévue à partir du ${quand(c.du)}`;
  return finie(c.au) ? `${debut}, jusqu’au ${quand(c.au)}` : debut;
}

export function FichePlanche({ porte, plan, plancheId, semaine, occupationId, stade, surPlanter, surDicter, surFermer }: ProprietesFichePlanche) {
  const contenu = contenuFiche(plan, plancheId, semaine, occupationId);
  // La culture à prévoir : celle de la planche si elle est encore prévue, sinon la suivante.
  const aPrevoir = [contenu?.actuelle, contenu?.suivante].find((c) => c?.etat === 'prevu' && c.serieId !== null) ?? null;
  const serieId = aPrevoir?.serieId ?? null;
  const [lus, setLus] = useState<{ readonly serieId: string; readonly besoins: BesoinsDeSerie } | null>(null);
  useEffect(() => {
    if (serieId === null) return undefined;
    let actif = true;
    lireBesoinsSerie(porte, serieId).then(
      (besoins) => {
        if (actif && besoins !== null) setLus({ serieId, besoins });
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : besoins illisibles', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, serieId, plan]);
  if (contenu === null) return null;
  const { actuelle, suivante, aussi } = contenu;
  const prevoir = lus !== null && lus.serieId === serieId ? lus.besoins : null;
  const etat = stade == null ? null : (RECOLTES[stade.recolte.phase] ?? STADES[stade.stade] ?? null);
  const lundi = plan.semaines[semaine]?.lundi;

  return (
    <section
      data-testid="fiche-planche"
      data-planche={plancheId}
      className="plan3d-fiche-planche"
      aria-label={`Planche ${contenu.code}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') surFermer();
      }}
    >
      <header className="fiche-tete">
        <h2>
          <strong>{contenu.code}</strong>
          <span>
            {contenu.zone} · {plan.semaines[semaine]?.libelle}
          </span>
        </h2>
        <button type="button" data-testid="fiche-fermer" className="fiche-fermer" aria-label="Fermer la fiche" onClick={surFermer}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div className="fiche-corps">
        {actuelle === null ? (
          <p data-testid="fiche-libre" className="fiche-libre">
            <strong>Libre</strong>
            <span>{suivante === null ? 'Rien de prévu jusqu’à la fin de la saison' : `jusqu’au ${quand(suivante.du)}`}</span>
          </p>
        ) : (
          <p data-testid="fiche-culture" className="fiche-culture">
            <strong>{actuelle.libelle}</strong>
            {etat !== null && <em>{etat}</em>}
            <span>{periode(actuelle)}</span>
            {aussi.length > 0 && <span>Aussi sur la planche : {aussi.map((c) => c.libelle).join(', ')}</span>}
          </p>
        )}
        {suivante !== null && (
          <p data-testid="fiche-suivante" className="fiche-suivante">
            Ensuite : <strong>{suivante.libelle}</strong> à partir du {quand(suivante.du)}
          </p>
        )}
        {aPrevoir !== null && prevoir !== null && (
          <div className="fiche-prevoir">
            <h3>
              À prévoir : {aPrevoir.libelle}
              {prevoir.nbEmplacements > 1 && <small> · toute la série, {prevoir.nbEmplacements} emplacements</small>}
            </h3>
            {prevoir.besoins.length > 0 && (
              <ul data-testid="fiche-besoins">
                {prevoir.besoins.map((b) => (
                  <li key={b.cle} data-testid="besoin" data-cle={b.cle} data-valeur={b.valeur}>
                    {b.texte}
                  </li>
                ))}
              </ul>
            )}
            {prevoir.manques.length > 0 && (
              <p data-testid="fiche-manque" className="fiche-manque">
                {prevoir.manques.join(' ')}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="fiche-actions">
        {surDicter !== undefined && (
          <button
            type="button"
            data-testid="fiche-dicter"
            className="fiche-dicter"
            onClick={() => {
              surDicter(plancheId);
            }}
          >
            Dicter ici
          </button>
        )}
        {surPlanter !== undefined && lundi !== undefined && (
          <button
            type="button"
            data-testid="planter-ici"
            className="fiche-planter"
            onClick={() => {
              surPlanter({ emplacementId: plancheId, semaine: semaineDe(lundi), saisonId: plan.saison.id });
            }}
          >
            Planter ici
          </button>
        )}
      </div>
    </section>
  );
}
