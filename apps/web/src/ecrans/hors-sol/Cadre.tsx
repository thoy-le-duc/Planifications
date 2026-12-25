/**
 * T152 — le cadre des deux conversions (déclarer hors-sol, revenir en planche) : lire la ferme, écrire, puis
 * un bandeau pour annuler en entier. Par-dessus tout l'écran, 3D comprise.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { phraseDUnite } from './convertir.ts';
import type { Lire } from './donnees.ts';
import { FermeChangee, type ContexteHorsSol } from './ecritures.ts';
import '../serie/serie.css';
import './hors-sol.css';

export interface ProprietesConversion {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** Planche d'où l'on vient : cochée d'emblée, elle donne la zone. */
  readonly plancheId: string;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: () => string;
  readonly maintenant?: () => Date;
  /** Fermé sans rien écrire, ou bandeau refermé. */
  readonly surFermer: () => void;
}

export interface EtatCadre {
  readonly ctx: ContexteHorsSol;
  readonly message: string | null;
  readonly occupe: boolean;
  /** Écrit ; le bandeau dit `codes : dit`. `ecrire` rend de quoi annuler, null si cela ne s'annule pas. */
  readonly valider: (codes: readonly string[], dit: string, ecrire: () => Promise<(() => Promise<void>) | null>) => void;
}

const horloge = (): Date => new Date();
const phrase = (erreur: unknown): string | null => (erreur instanceof FermeChangee ? erreur.message : phraseDUnite(erreur));

interface Fait {
  readonly texte: string;
  /** Null : ne s'annule pas. */
  readonly annuler: (() => Promise<void>) | null;
}

export function ConversionEnPlace<D>({ porte, fermeId, aujourdhui = jourDuTelephone, maintenant = horloge, surFermer, titre: nom, surtitre, lire, children }: Omit<ProprietesConversion, 'plancheId'> & { readonly titre: string; readonly surtitre: string; readonly lire: (lire: Lire, fermeId: string, aujourdhui: string) => Promise<D>; readonly children: (donnees: D, etat: EtatCadre) => ReactNode }) {
  const [jour] = useState(aujourdhui);
  const ctx = useMemo<ContexteHorsSol>(() => ({ porte, fermeId, aujourdhui: jour, maintenant }), [porte, fermeId, jour, maintenant]);
  const [donnees, setDonnees] = useState<{ readonly lues: D } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [fait, setFait] = useState<Fait | null>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const idTitre = useId();

  useEffect(() => {
    let actif = true;
    lire((sql, p) => porte.lire(sql, p), fermeId, jour).then(
      (lues) => {
        if (actif) setDonnees({ lues });
      },
      (erreur: unknown) => {
        console.error('Hors-sol : ferme illisible', erreur);
        if (actif) setMessage('La ferme n’a pas pu se lire sur ce téléphone. Fermez, puis rouvrez cet écran.');
      },
    );
    return () => {
      actif = false;
    };
  }, [lire, porte, fermeId, jour]);
  useEffect(() => {
    titre.current?.focus();
  }, []);

  async function ecrire(codes: readonly string[], dit: string, action: Parameters<EtatCadre['valider']>[2]): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    try {
      const annuler = await action();
      const uniques = [...new Set(codes)];
      setFait({ texte: `${uniques.length > 4 ? `${String(uniques.length)} planches` : uniques.join(', ')} : ${dit}`, annuler });
    } catch (erreur) {
      console.error('Hors-sol : rien d’enregistré', erreur);
      setMessage(phrase(erreur) ?? 'Rien n’a été enregistré : ce téléphone a refusé l’écriture. Réessayez.');
    } finally {
      setOccupe(false);
    }
  }
  async function annuler(defaire: () => Promise<void>): Promise<void> {
    setOccupe(true);
    try {
      await defaire();
      surFermer();
    } catch (erreur) {
      console.error('Hors-sol : annulation impossible', erreur);
      const dite = phrase(erreur);
      setMessage(dite ?? 'Annulation impossible pour l’instant : rien n’a été défait. Réessayez.');
      if (dite !== null) setFait((f) => (f === null ? null : { ...f, annuler: null }));
      setOccupe(false);
    }
  }

  if (fait !== null) {
    const { annuler: defaire } = fait;
    return createPortal(
      <div data-testid="saisie-annulable" role="status" className="hors-sol-bandeau">
        <span>
          <strong>{message === null ? 'Enregistré' : 'Annulation impossible'}</strong> {message ?? fait.texte}
        </span>
        <div>
          {defaire !== null && (
            <button type="button" disabled={occupe} onClick={() => void annuler(defaire)}>
              Annuler
            </button>
          )}
          <button type="button" onClick={surFermer}>
            OK
          </button>
        </div>
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div
      className="serie-voile"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitre}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') surFermer();
      }}
    >
      <div className="serie">
        <header className="serie-tete">
          <span className="serie-surtitre">{surtitre}</span>
          <h2 id={idTitre} ref={titre} tabIndex={-1}>
            {nom}
          </h2>
        </header>
        {donnees === null ? (
          <>
            <div className="serie-corps">
              <p className="serie-vide">{message ?? 'Lecture de la ferme…'}</p>
            </div>
            <footer className="serie-pied">
              <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
                Fermer
              </button>
            </footer>
          </>
        ) : (
          children(donnees.lues, {
            ctx,
            message,
            occupe,
            valider: (codes, dit, action) => void ecrire(codes, dit, action),
          })
        )}
      </div>
    </div>,
    document.body,
  );
}
