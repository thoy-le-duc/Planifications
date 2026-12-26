/** T185 — le jour du traitement, en haut de la liste des cultures : aujourd'hui sans rien toucher, hier en un tap. */
import { useState } from 'react';
import { ajouterJours, estDateValide, jourMois, type DateCalendaire } from '@planif/core';

/** Un jour qu'on peut choisir : une vraie date, jamais après aujourd'hui (le registre note ce qui est fait). */
export const jourPermis = (v: string, aujourdhui: string): boolean => /^2\d{3}-\d{2}-\d{2}$/.test(v) && estDateValide(v) && v <= aujourdhui;

interface Proprietes {
  readonly jour: string;
  readonly aujourdhui: string;
  readonly surChoisir: (jour: string) => void;
}

export function JourDuTraitement({ jour, aujourdhui, surChoisir }: Proprietes) {
  const hier = ajouterJours(aujourdhui as DateCalendaire, -1);
  const autre = jour !== aujourdhui && jour !== hier;
  /** Ce que porte le champ pendant la frappe, sinon null : une date vide ou à venir n'est jamais retenue. */
  const [saisi, setSaisi] = useState<string | null>(null);
  /** Une date à venir tapée : refusée, et c'est dit jusqu'au prochain choix. */
  const [refus, setRefus] = useState<string | null>(null);
  const bouton = (libelle: string, valeur: string) => (
    <button
      type="button"
      className="auj-jour-choix"
      aria-pressed={jour === valeur}
      onClick={() => {
        setSaisi(null);
        setRefus(null);
        surChoisir(valeur);
      }}
    >
      {libelle}
    </button>
  );
  return (
    <div data-testid="jour-traitement" role="group" aria-label="Jour du traitement" className="auj-jour">
      {bouton('Aujourd’hui', aujourdhui)}
      {bouton('Hier', hier)}
      {/* Le champ de date couvre la case : un seul tap ouvre le calendrier du téléphone. */}
      <label className={`auj-jour-choix${autre ? ' auj-jour-choisi' : ''}`}>
        <span aria-hidden="true">{autre ? `${jourMois(jour)}${jour.slice(0, 4) === aujourdhui.slice(0, 4) ? '' : `/${jour.slice(0, 4)}`}` : 'Autre jour'}</span>
        <input
          type="date"
          aria-label="Autre jour"
          max={aujourdhui}
          value={saisi ?? (autre ? jour : '')}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              // Navigateur sans showPicker : le champ s'ouvre comme d'habitude.
            }
          }}
          onChange={(e) => {
            const v = e.target.value;
            setSaisi(v);
            setRefus(v > aujourdhui && estDateValide(v) ? v : null);
            if (jourPermis(v, aujourdhui)) surChoisir(v);
          }}
          onBlur={() => {
            setSaisi(null);
          }}
        />
      </label>
      {refus !== null && (
        <p data-testid="jour-refuse" role="alert" className="parc-erreur auj-jour-refus">
          Le {jourMois(refus)} est à venir : un traitement se note une fois fait.
        </p>
      )}
    </div>
  );
}
