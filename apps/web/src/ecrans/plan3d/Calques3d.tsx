/**
 * T117 (règle 2) — le seul bouton de la scène : « Afficher », petit, dans un coin. Il ouvre une liste à cocher
 * (Noms, Travaux, Vannes, Arrosage et chauffage, T118 : Circulation, T122a : Familles) ; à l'ouverture rien n'est coché, sauf « Circulation » :
 * la ferme est seule à l'écran, avec ses véhicules.
 * Présentation seule : la vue donne les calques et retient le choix. La liste offre deux emplacements où se rangent
 * le bouton « Irrigation » (Vannes) et le filtre « Serres » (Arrosage et chauffage), à la place des coins qu'ils
 * occupaient. Contrat : calques-3d.test.tsx.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import type { Calques } from './calques.ts';
import './calques3d.css';

export interface EmplacementsCalques {
  readonly vannes: HTMLElement | null;
  readonly etat: HTMLElement | null;
}

export interface ProprietesCalques3d {
  readonly calques: Calques;
  readonly surChange: (calques: Calques) => void;
  readonly surEmplacements?: (e: EmplacementsCalques) => void;
}

const LIGNES: readonly { readonly cle: keyof Calques; readonly libelle: string; readonly emplacement?: 'vannes' | 'etat' }[] = [
  { cle: 'noms', libelle: 'Noms' },
  { cle: 'travaux', libelle: 'Travaux' },
  { cle: 'vannes', libelle: 'Vannes', emplacement: 'vannes' },
  { cle: 'arrosage', libelle: 'Arrosage et chauffage', emplacement: 'etat' },
  { cle: 'circulation', libelle: 'Circulation' },
  { cle: 'familles', libelle: 'Familles' },
];

export function Calques3d({ calques, surChange, surEmplacements }: ProprietesCalques3d): ReactElement {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const bouton = useRef<HTMLButtonElement>(null);
  const [vannes, setVannes] = useState<HTMLElement | null>(null);
  const [etat, setEtat] = useState<HTMLElement | null>(null);
  useEffect(() => {
    surEmplacements?.({ vannes, etat });
  }, [vannes, etat, surEmplacements]);
  return (
    <div className="plan3d-calques">
      <button ref={bouton} type="button" data-testid="afficher-3d" className="plan3d-afficher" aria-expanded={ouvert} aria-controls={id} onClick={() => { setOuvert((o) => !o); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3 3 8l9 5 9-5z" />
          <path d="m3 13 9 5 9-5" />
        </svg>
        Afficher
      </button>
      {ouvert && (
        <div
          id={id}
          data-testid="calques-3d"
          role="group"
          aria-label="Afficher sur la ferme"
          className="plan3d-calques-liste"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOuvert(false);
            bouton.current?.focus();
          }}
        >
          {/* T122a : « Familles » n'est proposée que si la vue donne ce calque. */}
          {LIGNES.filter((l) => calques[l.cle] !== undefined).map((l) => (
            <div key={l.cle} className="plan3d-calque-groupe">
              <label className="plan3d-calque">
                <input
                  type="checkbox"
                  checked={calques[l.cle] === true}
                  onChange={() => {
                    surChange({ ...calques, [l.cle]: !calques[l.cle] });
                  }}
                />
                <span>{l.libelle}</span>
              </label>
              {l.emplacement !== undefined && <div data-testid={`emplacement-${l.emplacement}-3d`} ref={l.emplacement === 'vannes' ? setVannes : setEtat} className="plan3d-calque-outil" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
