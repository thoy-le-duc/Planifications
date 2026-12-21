/**
 * Vue 3D (T61, règle 4) — les noms des chemins nommés et des bâtiments, posés sur la toile (petits éléments HTML
 * placés par la vue avec `placerPastilles`, comme les vannes). T117 : le bouton « Étiquettes » n'existe plus, c'est le
 * calque « Noms » de la liste « Afficher » qui les montre (`visibles`) ; rien n'est affiché à l'ouverture.
 * Contrat : en-tête de chemins-3d.test.tsx.
 */
import type { ReactElement, RefObject } from 'react';
import type { EtiquetteScene } from './scene.ts';

export interface ProprietesEtiquettes3d {
  readonly etiquettes: readonly EtiquetteScene[];
  readonly couche: RefObject<HTMLDivElement | null>;
  /** Le calque « Noms » est coché. */
  readonly visibles: boolean;
}

export function Etiquettes3d({ etiquettes, couche, visibles }: ProprietesEtiquettes3d): ReactElement {
  return (
    <div ref={couche} data-testid="etiquettes-3d" data-sans-chevauchement="oui" className="plan3d-vannes plan3d-noms" aria-hidden={!visibles}>
      {visibles &&
        etiquettes.map((e) => (
          <span key={`${e.sorte}-${e.id}`} data-testid="etiquette-3d" data-id={e.id} data-sorte={e.sorte} data-x={e.x} data-z={e.z} className="plan3d-etiquette">
            {e.nom}
          </span>
        ))}
    </div>
  );
}
