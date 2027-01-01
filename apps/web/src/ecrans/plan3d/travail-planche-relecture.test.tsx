// @vitest-environment happy-dom
/**
 * T148, relecture — la ligne faite garde sa place (double appui avec des gants), « Aujourd'hui » dit
 * hors semaine courante, la culture nommée une fois, le focus après une récolte, et tout le travail
 * dessiné d'un coup (les boutons ne bougent pas sous le doigt).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { cleTravail, ecrireFermeDuJour, EMPLACEMENT, FERME, SERIE, UTILISATEUR } from '../aujourdhui/test/ferme-du-jour.ts';
import { attendre, bouton, dialogue, texte, toucher } from '../itineraires/test/outils.ts';
import { TravailPlanche, type ProprietesTravailPlanche } from './TravailPlanche.tsx';

const AUJOURDHUI = '2026-07-15';
const DESHERBAGE = cleTravail(SERIE.tomate, 0, '2026-07-09');
const SUIVANTE = cleTravail(SERIE.tomate, 1, '2026-07-19');

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let hote: HTMLDivElement;
let racine: Root;
let avant: number;

beforeAll(async () => {
  await import('../aujourdhui/index.ts');
  await import('../aujourdhui/equipe/donnees.ts');
  await import('../aujourdhui/dar.ts');
  await import('../aujourdhui/quantite.ts');
});
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI, { travaux: true });
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  avant = evenements();
  conteneur = document.createElement('div');
  hote = document.createElement('div');
  document.body.append(hote, conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  racine.unmount();
  document.body.innerHTML = '';
  base.fermer();
});

const evenements = (): number => base.lireDirect('SELECT id FROM evenement').length;
const ecrits = (): number => evenements() - avant;
function montrer(plancheId: string, autres: Partial<ProprietesTravailPlanche> = {}): void {
  racine.render(createElement(TravailPlanche, { porte, fermeId: FERME, utilisateurId: UTILISATEUR, plancheId, hote, aujourdhui: () => AUJOURDHUI, surAller: () => undefined, ...autres }));
}
const tous = (testid: string): HTMLElement[] => [...hote.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const cles = (testid: string): (string | undefined)[] => tous(testid).map((e) => e.dataset.cle);
/** Les lignes de travail, faites ou non, dans l'ordre de l'écran. */
const lignes = (): (string | undefined)[] => [...hote.querySelectorAll<HTMLElement>('[data-testid="travail-planche-tache"], [data-testid="travail-planche-faite"]')].map((e) => e.dataset.cle);
const ligne = (cle: string): HTMLElement => {
  const l = tous('travail-planche-tache').find((e) => e.dataset.cle === cle);
  if (l === undefined) throw new Error(`tâche ${cle} absente`);
  return l;
};
const patienter = (ms: number): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, ms)));
async function ouvrir(plancheId: string, autres: Partial<ProprietesTravailPlanche> = {}): Promise<void> {
  montrer(plancheId, autres);
  await attendre(() => tous('travail-planche-culture').length > 0, 'travail de la planche');
}

describe('T148, relecture', () => {
  it('double appui : la ligne faite reste à sa place, cochée, et aucun autre « Fait » n’est pris', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    await toucher(bouton(/^Marquer fait/, ligne(DESHERBAGE)));
    expect(lignes()).toEqual([DESHERBAGE, SUIVANTE]);
    expect(cles('travail-planche-faite')).toEqual([DESHERBAGE]);
    expect(tous('travail-planche-faite')[0]?.querySelector('button')).toBeNull();
    expect(texte(tous('travail-planche-faite')[0])).toContain('Désherbage');
    await toucher(bouton(/^Marquer fait/, ligne(SUIVANTE)));
    await patienter(50);
    expect(ecrits()).toBe(1);
    // Juste après, un appui voulu sur le travail suivant passe.
    await patienter(900);
    expect(lignes()).toEqual([SUIVANTE]);
    await toucher(bouton(/^Marquer fait/, ligne(SUIVANTE)));
    await attendre(() => ecrits() === 2, 'second travail noté');
  });

  it('« Annuler » pendant que la ligne est cochée : elle redevient à faire', async () => {
    await ouvrir(EMPLACEMENT.t2p07);
    await toucher(bouton(/^Marquer fait/, ligne(DESHERBAGE)));
    await attendre(() => document.querySelector('[data-testid="saisie-annulable"]') !== null, 'bandeau');
    await toucher(bouton('Annuler', document.querySelector<HTMLElement>('[data-testid="saisie-annulable"]') ?? document));
    await attendre(() => tous('travail-planche-faite').length === 0 && lignes().length === 2, 'tâche revenue');
    expect(cles('travail-planche-tache')).toEqual([DESHERBAGE, SUIVANTE]);
  });

  it('tout le travail se dessine d’un coup : aucun bouton ne bouge sous le doigt', async () => {
    let premier: { readonly taches: number; readonly cultures: number } | null = null;
    const guet = new MutationObserver(() => {
      if (premier === null && tous('travail-planche').length > 0) premier = { taches: tous('travail-planche-tache').length, cultures: tous('travail-planche-culture').length };
    });
    guet.observe(hote, { childList: true, subtree: true });
    // L'équipe lue en retard : le reste ne la devance pas.
    const lente: PorteDonnees = {
      ...porte,
      lire: async <L,>(sql: string, p?: readonly unknown[]) => {
        if (/\b(membre|personne|attribution)\b/.test(sql)) await new Promise((r) => setTimeout(r, 40));
        return porte.lire<L>(sql, p);
      },
    };
    await ouvrir(EMPLACEMENT.t2p07, { porte: lente });
    await patienter(100);
    guet.disconnect();
    expect(premier).toEqual({ taches: 2, cultures: 1 });
  });

  it('semaine affichée autre que la courante : le bloc dit « Aujourd’hui », tâches ou non', async () => {
    await ouvrir(EMPLACEMENT.t2p07, { horsSemaine: true });
    expect(texte(hote.querySelector('h3'))).toMatch(/Aujourd’hui.*pas la semaine affichée/);
    montrer(EMPLACEMENT.s1g01, { horsSemaine: false });
    await attendre(() => tous('travail-planche-tache').length === 1, 'fraises');
    expect(texte(hote.querySelector('h3'))).toBe('À faire aujourd’hui');
  });

  it('une seule culture : son nom une fois, ses boutons avant les travaux, et la fiche est prévenue', async () => {
    let nommees: readonly string[] = [];
    await ouvrir(EMPLACEMENT.t2p07, { surNommees: (c) => (nommees = c) });
    expect(texte(hote).match(/Tomate/g)).toHaveLength(1);
    const premiere = hote.querySelector('[data-testid="travail-planche-culture"], [data-testid="travail-planche-tache"]');
    expect(premiere?.getAttribute('data-testid')).toBe('travail-planche-culture');
    expect(nommees).toEqual([SERIE.tomate]);
  });

  it('récolte ouverte depuis une tâche : le focus revient à la liste du travail', async () => {
    await ouvrir(EMPLACEMENT.s1g01);
    const b = bouton(/^Saisir une récolte : fraise/, hote);
    b.focus();
    await toucher(b);
    const d = (): HTMLElement | undefined => dialogue(/^Récolte : Fraise/);
    await attendre(() => d() !== undefined, 'pavé');
    await toucher(bouton('4', d() ?? document));
    await toucher(bouton(/^Valider/, d() ?? document));
    await attendre(() => d() === undefined, 'pavé fermé');
    await patienter(900);
    expect(document.activeElement).toBe(hote.querySelector('[data-testid="travail-planche"]'));
  });
});

describe('T148, relecture : rien ne s’insère dans une fiche déjà lue', () => {
  it('planche vide à l’ouverture : ce qu’on y plante depuis la fiche ne pousse rien dedans ; rouverte, le travail y est', async () => {
    montrer(EMPLACEMENT.pcp02);
    await patienter(100);
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE occupation SET emplacement_id = ? WHERE serie_id = ?', [EMPLACEMENT.pcp02, SERIE.tomate]);
    });
    await patienter(300);
    expect(tous('travail-planche')).toHaveLength(0);
    montrer(EMPLACEMENT.t2p07);
    await patienter(100);
    await ouvrir(EMPLACEMENT.pcp02);
    expect(tous('travail-planche-culture')).toHaveLength(1);
  });
});
