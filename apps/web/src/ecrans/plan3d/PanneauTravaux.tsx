/**
 * Vue 3D (T37) — panneau « Travaux du jour » : les travaux de l'écran Aujourd'hui, numérotés,
 * pour que les ouvriers se repèrent. Composant de présentation : il ne lit ni n'écrit rien ; le
 * tap d'une ligne et « Suivant » appellent `surChoisir(rang)`, la vue fait voler la caméra.
 * Repliable (au téléphone, en bas de l'écran) ; « Suivant » reste visible replié. T37b : une zone
 * vivante annonce le travail actif (l'ouvrier qui ne regarde pas l'écran l'entend), et un message
 * dit quand la lecture des travaux a échoué.
 */
import { useEffect, useState } from 'react';
import { travailSuivant, type Travail3d } from './choix-travail.ts';
import { useFicheUnique } from './fiche-unique.ts';

export interface ProprietesPanneauTravaux3d {
  readonly travaux: readonly Travail3d[];
  /** Rang du travail mis en évidence, ou null. */
  readonly actif: number | null;
  readonly surChoisir: (rang: number) => void;
  /** Replié à l'ouverture (T114 : par défaut, replié au téléphone, ouvert ailleurs). */
  readonly replieDepart?: boolean;
  /** La lecture des travaux a échoué (T37b) : un message le dit, même sans travaux. */
  readonly erreur?: boolean;
}

/** Phrase du panneau quand la lecture des travaux échoue. */
export const TEXTE_ERREUR_TRAVAUX = 'Impossible de lire les travaux du jour';

/** Le téléphone : la largeur où la vue 3D passe en barre fine (même seuil que la feuille CSS). */
function surTelephone(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1023px)').matches;
}

export function PanneauTravaux3d({ travaux, actif, surChoisir, replieDepart, erreur = false }: ProprietesPanneauTravaux3d) {
  const [telephone, setTelephone] = useState(surTelephone);
  /** Le choix de l'utilisateur (tap sur la flèche) : il prime sur le réglage par défaut, rotation comprise. */
  const [choix, setChoix] = useState<boolean | null>(null);
  const replie = choix ?? replieDepart ?? telephone;
  // Rotation, redimensionnement : le réglage par défaut suit l'écran (tant que l'utilisateur n'a pas choisi).
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const requete = window.matchMedia('(max-width: 1023px)');
    const surChangement = () => {
      setTelephone(requete.matches);
    };
    requete.addEventListener('change', surChangement);
    return () => {
      requete.removeEventListener('change', surChangement);
    };
  }, []);
  // T119 : déplié, il ferme la fiche ouverte ; une fiche qui s'ouvre le replie.
  useFicheUnique('travaux', !replie, () => {
    setChoix(true);
  });
  if (travaux.length === 0 && !erreur) return null;
  const suivant = travailSuivant(travaux, actif);
  const annonce = actif === null ? '' : (travaux.find((t) => t.rang === actif)?.texte ?? '');
  return (
    <section data-testid="travaux-du-jour-3d" role="region" aria-label="Travaux du jour" data-nombre={travaux.length} data-replie={replie ? 'oui' : 'non'} data-actif={actif === null ? '' : String(actif)} className="plan3d-travaux">
      <div className="plan3d-travaux-tete">
        <h2 className="plan3d-travaux-titre">{replie && travaux.length > 0 ? `${String(travaux.length)} travaux aujourd’hui` : 'Travaux du jour'}</h2>
        <button
          type="button"
          data-testid="travail-suivant-3d"
          className="plan3d-travaux-bouton plan3d-travaux-suivant"
          aria-label="Suivant"
          disabled={suivant === null}
          onClick={() => {
            if (suivant !== null) surChoisir(suivant);
          }}
        >
          Suivant
        </button>
        <button
          type="button"
          data-testid="travaux-replier-3d"
          className="plan3d-travaux-bouton plan3d-travaux-replier"
          aria-expanded={!replie}
          aria-label={replie ? 'Déplier les travaux du jour' : 'Replier les travaux du jour'}
          onClick={() => {
            setChoix(!replie);
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: replie ? 'rotate(180deg)' : undefined }}>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>
      {erreur && (
        <p data-testid="travaux-erreur-3d" role="alert" className="plan3d-travaux-erreur">
          {TEXTE_ERREUR_TRAVAUX}
        </p>
      )}
      {/* Présente dès le premier rendu : un lecteur d'écran n'annonce que le texte d'une zone qui existait déjà. */}
      <p data-testid="travail-annonce-3d" aria-live="polite" className="plan3d-annonce">
        {annonce}
      </p>
      <ul data-testid="travaux-liste-3d" role="list" className="plan3d-travaux-liste" hidden={replie}>
        {travaux.map((t) => (
          <li key={t.cle} data-testid="travail-3d" data-rang={t.rang} data-cle={t.cle} data-planche={t.planche ?? ''} aria-current={t.rang === actif ? 'true' : undefined} className={t.enRetard ? 'plan3d-travail plan3d-travail-retard' : 'plan3d-travail'}>
            <button
              type="button"
              data-testid="aller-travail-3d"
              className="plan3d-travaux-bouton plan3d-travail-aller"
              disabled={t.planche === null}
              onClick={() => {
                surChoisir(t.rang);
              }}
            >
              {t.texte}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
