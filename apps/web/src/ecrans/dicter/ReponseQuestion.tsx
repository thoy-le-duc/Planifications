/**
 * T143 — la réponse à une question : une phrase courte en gros, le détail dessous, la planche dans la 3D,
 * et la lecture à voix haute sur un bouton (jamais seule). Tout vient de ./repondre.ts ; rien ne se valide ici.
 */
import { useEffect } from 'react';
import { EXEMPLES_QUESTIONS, type ReponseOutil } from '@planif/core/outils';
import type { PlancheAVoir } from './EcranDicter.tsx';

export interface ReponseAffichee {
  readonly cle: string;
  readonly outil: string;
  readonly reponse: ReponseOutil;
}

const SANS_SAISIE = 'Sans compter ce qui reste à valider dans cette phrase.';

/** Null : ce téléphone ne sait pas parler. */
function synthese(): SpeechSynthesis | null {
  const s = (globalThis as { readonly speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  return s === undefined || typeof SpeechSynthesisUtterance === 'undefined' ? null : s;
}

function direTout(voix: SpeechSynthesis, texte: string): void {
  const enonce = new SpeechSynthesisUtterance(texte);
  enonce.lang = 'fr-FR';
  // Un second appui recommence au début.
  voix.cancel();
  voix.speak(enonce);
}

/** « le 08/06 à 08 h 00 », à l'heure du téléphone ; null : jamais synchronisé. */
function dateDesDonnees(le: string | null): string {
  const d = le === null ? null : new Date(le);
  if (d === null || Number.isNaN(d.getTime())) return 'Ce téléphone n’est pas à jour : la date de sa dernière synchro n’est pas connue.';
  const deux = (n: number) => String(n).padStart(2, '0');
  return `Ce téléphone n’est pas à jour : données du ${deux(d.getDate())}/${deux(d.getMonth() + 1)} à ${String(d.getHours())}\u00a0h\u00a0${deux(d.getMinutes())}.`;
}

export function QuestionIncomprise({ phrase, detail }: { readonly phrase?: string; readonly detail?: readonly string[] }) {
  return (
    <div data-testid="question-incomprise" className="dicter-message">
      <p>
        <strong>{phrase ?? 'Je n’ai pas compris cette question.'}</strong>
      </p>
      {(detail ?? [`Vous pouvez demander : ${EXEMPLES_QUESTIONS.join(' ou ')}.`]).map((l) => (
        <p key={l}>{l}</p>
      ))}
    </div>
  );
}

export function ReponseQuestion({ affichee: { outil, reponse }, surVoir3d, sansSaisie }: { readonly affichee: ReponseAffichee; /** La même phrase porte une saisie pas encore validée. */ readonly sansSaisie: boolean; readonly surVoir3d: ((p: PlancheAVoir) => void) | undefined }) {
  const voix = synthese();
  // Écran quitté ou autre question : la lecture en cours s'arrête.
  useEffect(
    () => () => {
      synthese()?.cancel();
    },
    [],
  );
  if (!reponse.compris) return <QuestionIncomprise phrase={reponse.phrase} detail={reponse.detail} />;
  const dates = reponse.donneesDu === undefined ? null : dateDesDonnees(reponse.donneesDu);
  const [planche] = reponse.emplacementIds;
  return (
    <article data-testid="reponse-question" data-outil={outil} className="dicter-reponse">
      <p data-testid="reponse-phrase" className="dicter-reponse-phrase">
        {reponse.phrase}
      </p>
      {sansSaisie && (
        <p data-testid="reponse-sans-saisie" className="dicter-alerte">
          {SANS_SAISIE}
        </p>
      )}
      {dates !== null && (
        <p data-testid="reponse-date-donnees" className="dicter-alerte">
          {dates}
        </p>
      )}
      {reponse.detail.length > 0 && (
        <ul data-testid="reponse-detail">
          {reponse.detail.map((l, i) => (
            // Deux lignes peuvent se dire pareil (deux séries de la même culture).
            <li key={`${String(i)} ${l}`}>{l}</li>
          ))}
        </ul>
      )}
      <div className="dicter-choix">
        {surVoir3d !== undefined && planche !== undefined && (
          <button
            type="button"
            onClick={() => {
              surVoir3d({ emplacementId: planche, date: reponse.date });
            }}
          >
            Voir dans la 3D
          </button>
        )}
        {voix !== null && (
          <button
            type="button"
            onClick={() => {
              direTout(voix, [reponse.phrase, ...(sansSaisie ? [SANS_SAISIE] : []), ...(dates === null ? [] : [dates]), ...reponse.detail].join(' '));
            }}
          >
            Lire à voix haute
          </button>
        )}
      </div>
    </article>
  );
}
