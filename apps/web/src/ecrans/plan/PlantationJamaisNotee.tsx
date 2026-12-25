/**
 * T157 — « Arraché ? » touché, dans Planches ou en 3D, sur une culture finie que rien ne dit plantée : l'a-t-elle été ?
 * « Jamais plantée » la retire du plan, « Plantée, arrachée depuis » note l'arrachage à la date donnée. Rien ne s'écrit
 * avant la réponse. Chargé au besoin.
 */
import { useId, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { arracherEnsemble } from './arrachages.ts';
import type { ArrachageNote, PlancheDeSerie } from './arrachage-serie.ts';
import { gesteDit, libresDites } from './CulturesFinies.tsx';
import type { CultureFinie } from './finies.ts';

export interface ProprietesPlantationJamaisNotee {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly culture: PlancheDeSerie & Pick<CultureFinie, 'du' | 'fin'>;
  readonly surNote: (note: ArrachageNote | null) => void;
}

export function PlantationJamaisNotee({ porte, fermeId, aujourdhui, culture, surNote }: ProprietesPlantationJamaisNotee) {
  const id = useId();
  const [plantee, setPlantee] = useState(false);
  const [date, setDate] = useState(culture.fin);
  const [occupe, setOccupe] = useState(false);
  const [echec, setEchec] = useState(false);
  const ecrire = (jamais: boolean): void => {
    if (occupe) return;
    setOccupe(true);
    setEchec(false);
    const demandes = jamais ? [] : [{ serieId: culture.serieId, libelle: culture.libelle, planches: [{ id: culture.plancheId, code: culture.code }], date }];
    arracherEnsemble(porte, fermeId, aujourdhui, demandes, jamais ? [culture.serieId] : []).then(
      (fait) => {
        surNote(fait.notes + fait.retirees === 0 ? null : { titre: gesteDit(fait.notes, fait.retirees), texte: `${culture.libelle} · ${libresDites(fait)}`, annuler: fait.annuler });
      },
      (erreur: unknown) => {
        console.error('Réponse non enregistrée', erreur);
        setEchec(true);
        setOccupe(false);
      },
    );
  };
  return (
    <div className="plan-finies-corps plan-arrachage" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      <p>
        <strong>{culture.libelle}</strong> · {culture.code} : rien ne dit qu’elle a été plantée.
      </p>
      <button
        type="button"
        className="plan-modifier"
        disabled={occupe}
        onClick={() => {
          ecrire(true);
        }}
      >
        Jamais plantée
      </button>
      {plantee ? (
        <>
          <label htmlFor={id}>Date de l’arrachage</label>
          <input
            id={id}
            type="date"
            value={date}
            min={culture.du}
            max={aujourdhui}
            onChange={(e) => {
              if (e.target.value >= culture.du && e.target.value <= aujourdhui) setDate(e.target.value);
            }}
          />
          <button
            type="button"
            className="plan-modifier plan-arrache"
            disabled={occupe}
            onClick={() => {
              ecrire(false);
            }}
          >
            Noter l’arrachage
          </button>
        </>
      ) : (
        <button
          type="button"
          className="plan-modifier"
          disabled={occupe}
          onClick={() => {
            setPlantee(true);
          }}
        >
          Plantée, arrachée depuis
        </button>
      )}
      {echec && <p role="alert">Rien n’a été enregistré : réessayez.</p>}
    </div>
  );
}
