// @vitest-environment happy-dom
/**
 * T148, relecture — « Aujourd'hui », même geste que dans la 3D : la carte faite garde sa place,
 * cochée, un court instant ; un double appui ne tombe pas sur le « Fait » d'après.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, toucher } from '../itineraires/test/outils.ts';
import { ecrireFermeDuJour, FERME, UTILISATEUR } from './test/ferme-du-jour.ts';
import { EcranAujourdhui } from './EcranAujourdhui.tsx';

const AUJOURDHUI = '2026-07-15';
let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI, { travaux: true });
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  racine.unmount();
  conteneur.remove();
  base.fermer();
});

/** Toutes les cartes, faites ou non, dans l'ordre de l'écran. */
const cartes = (): HTMLElement[] => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="tache"], [data-testid="tache-faite"]')];
const cles = (): (string | undefined)[] => cartes().map((c) => c.dataset.cle);
const patienter = (ms: number): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('T148, relecture : « Fait » garde sa place', () => {
  it('la carte faite reste cochée à sa place, sans bouton, puis part', async () => {
    racine.render(createElement(EcranAujourdhui, { porte, fermeId: FERME, aujourdhui: () => AUJOURDHUI }));
    await attendre(() => cartes().length > 2, 'cartes');
    const avant = cles();
    const evenements = (): number => base.lireDirect('SELECT id FROM evenement').length;
    const ecrits = evenements();
    const premiere = cartes().find((c) => c.querySelector('button[aria-label^="Marquer fait"]') !== null);
    const cle = premiere?.dataset.cle;
    if (premiere === undefined || cle === undefined) throw new Error('aucun « Fait »');
    await toucher(bouton(/^Marquer fait/, premiere));
    expect(cles()).toEqual(avant);
    const faite = cartes()[avant.indexOf(cle)];
    expect(faite?.dataset.testid).toBe('tache-faite');
    expect(faite?.querySelector('button')).toBeNull();
    await attendre(() => evenements() === ecrits + 1, 'écrite tout de suite');
    await patienter(900);
    expect(cles()).toEqual(avant.filter((c) => c !== cle));
  });
});
