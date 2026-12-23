/**
 * T135 (relecture) — quand le plan change (chemin tracé, bâtiment déplacé), les véhicules et les éclairages affichés restent jusqu'aux
 * nouveaux ; ceux d'une autre ferme, jamais.
 *
 * Contrat (ferme-vivante-hook.ts) : `useFermeVivante(animee, geometrie, fermeId, auRepos)` rend `{ ferme, circulation, eclairages }` ; `ferme`
 * vide tant que rien n'est prêt.
 * @vitest-environment happy-dom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { useFermeVivante, type MoteurFerme } from './ferme-vivante-hook.ts';
import type { FermeVivante } from './preparation-ferme.ts';
import type { Scene } from './scene.ts';

let racine: Root | null = null;
afterEach(() => {
  act(() => {
    racine?.unmount();
  });
  racine = null;
});

const plan = (nom: string): Scene => ({ nom }) as unknown as Scene;
const auRepos = (): (() => void) => () => undefined;

it('garde la préparation de la même ferme jusqu’à la suivante, jamais celle d’une autre', () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const demandes: { readonly graine: string; readonly arret: ReturnType<typeof vi.fn>; readonly livrer: (teinte: number) => FermeVivante }[] = [];
  const animee: MoteurFerme = {
    cleCirculation: (g, graine) => `${graine}|${(g as unknown as { nom: string }).nom}`,
    preparerFerme: (_g, graine, _auRepos, suite) => {
      const arret = vi.fn();
      demandes.push({
        graine,
        arret,
        livrer: (x) => {
          const f: FermeVivante = { ferme: graine, circulation: { trajets: [], vehicules: [], route: null }, eclairages: { lampadaires: [{ x, z: 0 }], fenetres: [] } };
          act(() => {
            suite(f);
          });
          return f;
        },
      });
      return arret;
    },
  };
  const vus: FermeVivante[] = [];
  function Temoin({ scene, fermeId }: { readonly scene: Scene; readonly fermeId: string }) {
    vus.push(useFermeVivante(animee, scene, fermeId, auRepos));
    return null;
  }
  const montrer = (scene: Scene, fermeId: string): FermeVivante | undefined => {
    vus.length = 0;
    act(() => {
      racine ??= createRoot(document.createElement('div'));
      racine.render(<Temoin scene={scene} fermeId={fermeId} />);
    });
    return vus.at(-1);
  };

  expect(montrer(plan('p1'), 'A')?.ferme).toBe('');
  const premiere = demandes[0]?.livrer(1);
  expect(vus.at(-1)).toBe(premiere);
  // Même clé (nom, couleur, semaine) : rien n'est relancé.
  montrer(plan('p1'), 'A');
  expect(demandes).toHaveLength(1);
  // Un chemin tracé : l'ancienne reste à l'écran, à chaque rendu, jusqu'à la nouvelle.
  montrer(plan('p2'), 'A');
  expect(demandes).toHaveLength(2);
  expect(vus.every((f) => f === premiere)).toBe(true);
  const seconde = demandes[1]?.livrer(2);
  expect(vus.at(-1)).toBe(seconde);
  // Une autre ferme : à aucun rendu celle de A.
  montrer(plan('p2'), 'B');
  expect(vus.every((f) => f.ferme === '' && f.eclairages.lampadaires.length === 0)).toBe(true);
  expect(demandes.map((d) => d.graine)).toEqual(['A', 'A', 'B']);
  act(() => {
    racine?.unmount();
  });
  racine = null;
  expect(demandes[2]?.arret).toHaveBeenCalledTimes(1);
});
