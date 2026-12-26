/**
 * T185 — la carte d'une culture à traiter. Une planche lue après coup (T176, seconde lecture) s'y ajoute dans sa ligne,
 * de hauteur fixe : rien ne grandit ni ne bouge sous le doigt.
 */
import { memo } from 'react';
import { imageDeCulture } from '../../../ui/cultures.ts';
import { planchesTrouveesDabord } from '../recherche.tsx';
import type { CultureEnPlace } from './donnees.ts';

interface Proprietes {
  readonly culture: CultureEnPlace;
  /** Mots cherchés : les planches trouvées passent devant. */
  readonly mots: readonly string[];
  /** Déjà affichée sans mention : celle qui arrive ensuite va dans la ligne des planches. */
  readonly mentionEnLigne: boolean;
  readonly touchee: boolean;
  readonly surToucher: (cibleId: string) => void;
}

/** Au-delà, la ligne ne les montre pas toutes : leur nombre d'abord. */
const PLANCHES_LISIBLES = 3;

/** Mémorisée : une grande ferme en a près de deux mille, et chaque lecture qui finit redessine l'écran. */
export const CarteCulture = memo(function CarteCulture({ culture: c, mots, mentionEnLigne, touchee, surToucher }: Proprietes) {
  const codes = planchesTrouveesDabord(c.emplacements, mots).map((e) => e.code);
  const ligne = [codes.length > PLANCHES_LISIBLES ? `${String(codes.length)} planches` : '', ...(codes.length === 0 ? ['Sans planche'] : codes), mentionEnLigne ? (c.mention ?? '') : ''].filter((x) => x !== '').join(' · ');
  return (
    <button type="button" data-testid="choix-traitement" data-cible={c.cibleId} className="parc-ligne" aria-busy={touchee || undefined} onClick={() => { surToucher(c.cibleId); }}>
      <img {...imageDeCulture(c.espece, c.famille)} loading="lazy" />
      <span className="parc-ligne-textes">
        <strong>{c.nom}</strong>
        <span className="auj-traiter-planches">{ligne}</span>
        {!mentionEnLigne && c.mention !== null && <span className="auj-choix-mention auj-traiter-mention">{c.mention}</span>}
      </span>
      <span aria-hidden="true" className="parc-chevron">
        ›
      </span>
      {touchee && (
        <span role="status" className="auj-traiter-attente">
          Lecture des planches…
        </span>
      )}
    </button>
  );
});
