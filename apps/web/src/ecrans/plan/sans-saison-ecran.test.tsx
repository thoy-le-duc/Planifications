// @vitest-environment happy-dom
/**
 * Tests d'acceptation T190 — Planches quand aucune saison ne couvre aujourd'hui (ferme du plan : saisons 2023, 2026
 * et 2027, regardée le 4 janvier 2028) : un bandeau qui mène à « Créer la saison », la fin de la saison finie à
 * l'écran, et un formulaire de série à la semaine du jour, jamais rangé en silence dans la saison finie.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LARGEUR_SEMAINE_PX } from './calculs.ts';
import { EcranPlan } from './EcranPlan.tsx';
import { EMPLACEMENT, ESPECE, FERME, SAISON, VARIETE } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, champ, creerBanc, dialogueOuEchec, liste, patienter, remplir, series, texte, toucher, valeurSemaine, type Banc } from '../serie/test/outils.ts';

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let onglets: string[];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  onglets = [];
  // happy-dom n'observe aucune taille : sans ResizeObserver, l'écran place le défilement tout de suite.
  vi.stubGlobal('ResizeObserver', undefined);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
  vi.unstubAllGlobals();
});

const q = (sel: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(sel);
const avis = (): HTMLElement | null => q('[data-testid="sans-saison"]');

async function rendre(jour: string): Promise<void> {
  await act(async () => {
    racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => jour} surOnglet={(o) => onglets.push(o)} />);
    await Promise.resolve();
  });
  await attendre(() => q('[data-testid="ligne-plan"][data-sorte="emplacement"]') !== null, 'plan affiché');
  await patienter(50);
}

async function nouvelleSerie(): Promise<HTMLElement> {
  await toucher(bouton(/Nouvelle série/, conteneur));
  await attendre(() => document.querySelector('[data-testid="selecteur-semaine"]') !== null, 'formulaire ouvert');
  return dialogueOuEchec('Nouvelle série');
}

describe('T190 : Planches sans saison pour aujourd’hui', () => {
  it('le dit, montre la fin de la saison finie et mène à « Créer la saison » sans rien écrire', async () => {
    await rendre('2028-01-04');
    expect(texte(avis()?.querySelector('p'))).toBe('Aucune saison pour 2028. Saison 2027 affichée, terminée le 31 décembre 2027.');
    const semaines = conteneur.querySelectorAll('[data-testid="semaine"]').length;
    expect(q('[data-testid="plan-defilement"]')?.scrollLeft).toBeGreaterThanOrEqual((semaines - 8) * LARGEUR_SEMAINE_PX);
    const avant = b.base.ecritures.length;
    await toucher(bouton('Créer la saison', avis() ?? conteneur));
    expect(onglets).toEqual(['ferme']);
    expect(b.base.ecritures.length).toBe(avant);
  });

  it('« Nouvelle série » propose la semaine du jour, et ne range rien dans la saison finie', async () => {
    await rendre('2028-01-04');
    const d = await nouvelleSerie();
    expect(valeurSemaine(d)).toBe('2028-W01');
    expect(texte(d)).not.toContain('Plan de culture 2027');
    await remplir(champ('Culture', d), 'bat');
    const choix = () => d.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-espece="${ESPECE.batavia}"][data-variete="${VARIETE.grenobloise}"]`);
    await attendre(() => choix() !== null, 'Batavia proposée');
    await toucher(choix() ?? d);
    await remplir(liste(/^Ajouter une planche/, d), EMPLACEMENT.t2p01);
    await attendre(() => d.querySelector('[data-testid="date-serie"]') !== null, 'dates calculées');
    const avant = series(b).length;
    await toucher(bouton('Planifier la série', d));
    await patienter(100);
    expect(series(b)).toHaveLength(avant);
    expect(texte(d)).toContain('Aucune saison de la ferme ne couvre cette mise en place');
  });

  it('saison en cours : pas de bandeau', async () => {
    await rendre('2027-06-15');
    expect(avis()).toBeNull();
  });
});

describe('T190, relecture : 1er et 3 janvier, la semaine du jour commence dans la saison finie', () => {
  for (const jour of ['2027-01-01', '2027-01-03'])
    for (const [nom, motif] of [['« Nouvelle série »', /Nouvelle série/], ['« Planter ici » d’une planche vide', /Planter ici/]] as const)
      it(`${jour}, ${nom} : la semaine suivante, sans la saison finie`, async () => {
        await b.base.execute('DELETE FROM saison WHERE id = ?', [SAISON.s2027]);
        await rendre(jour);
        expect(avis()).not.toBeNull();
        await toucher(bouton(motif, conteneur));
        await attendre(() => document.querySelector('[data-testid="selecteur-semaine"]') !== null, 'formulaire ouvert');
        const d = dialogueOuEchec('Nouvelle série');
        expect(valeurSemaine(d)).toBe('2027-W01');
        expect(texte(d)).not.toContain('Plan de culture 2026');
      });
});
