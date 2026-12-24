/** T142 — quand la plantation a été faite : l'année seule suffit ; le jour exact s'il est connu. */
import { useId, useState } from 'react';
import { ANNEE_PLANTATION_MIN, datePlantationDe, type DatePlantation } from '@planif/core/plantation';

export interface ProprietesChampDate {
  readonly valeur: { readonly datePlantation: string; readonly precisionDate: string } | null;
  readonly aujourdhui: string;
  readonly classe: string;
  /** T154 : un jour exact à venir convient (une année seule, non). */
  readonly aVenir?: boolean;
  /** Null : pas (encore) une date possible. */
  readonly surDate: (d: DatePlantation | null) => void;
}

export function ChampDate({ valeur, aujourdhui, classe, aVenir = false, surDate }: ProprietesChampDate) {
  const [annee, setAnnee] = useState(valeur?.precisionDate === 'annee' ? valeur.datePlantation.slice(0, 4) : '');
  const [jour, setJour] = useState(valeur?.precisionDate === 'jour' ? valeur.datePlantation : '');
  const [idAnnee, idJour] = [useId(), useId()];
  const rendre = (d: DatePlantation | null): void => {
    surDate(d === null || (d.datePlantation > aujourdhui && !(aVenir && d.precisionDate === 'jour')) ? null : d);
  };
  return (
    <>
      <div className={classe}>
        <label htmlFor={idAnnee}>Année de plantation</label>
        <input
          id={idAnnee}
          type="number"
          inputMode="numeric"
          min={ANNEE_PLANTATION_MIN}
          max={aujourdhui.slice(0, 4)}
          placeholder="2019"
          value={annee}
          onChange={(e) => {
            setAnnee(e.target.value);
            setJour('');
            rendre(/^\d{4}$/.test(e.target.value) ? datePlantationDe({ annee: Number(e.target.value) }) : null);
          }}
        />
      </div>
      <div className={classe}>
        <label htmlFor={idJour}>Ou le jour exact, si vous le savez</label>
        <input
          id={idJour}
          type="date"
          max={aVenir ? undefined : aujourdhui}
          value={jour}
          onChange={(e) => {
            setJour(e.target.value);
            setAnnee('');
            rendre(datePlantationDe({ date: e.target.value }));
          }}
        />
      </div>
    </>
  );
}
