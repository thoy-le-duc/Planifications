// @vitest-environment happy-dom
/**
 * T143, relecture de la PR #369 — question et saisie dans la même phrase : la réponse dit qu'elle ne compte
 * pas la saisie, puis se recalcule après « Valider » et après « Annuler » ; une phrase gardée garde son jour.
 */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DemandeDictee } from '@planif/core/dictee';
import type { PorteDonnees } from '@planif/sync';
import { AUJOURDHUI, Q } from '../../../../../packages/core/src/outils/test/ferme-questions.ts';
import type { BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, nomAccessible, texte, toucher, unTour } from '../serie/test/outils.ts';
import { creerBaseQuestions } from './test/base-questions.ts';
import { CLE_ACCORD } from './test/contrat.ts';

let Ecran: ComponentType<Record<string, unknown>>;
let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root | null = null;
let memoire: Map<string, string>;
let demandes: DemandeDictee[];
let gestes: (readonly string[])[];
let reponse: Record<string, unknown>;
let vues: unknown[];
let dits: { text: string; lang: string }[];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  ({ EcranDicter: Ecran } = (await import('./index.ts')) as unknown as { EcranDicter: typeof Ecran });
  ({ base, porte } = await creerBaseQuestions());
  memoire = new Map([[CLE_ACCORD, '1']]);
  demandes = [];
  gestes = [];
  vues = [];
  dits = [];
  reponse = { ok: true, actions: [] };
  class Enonce {
    lang = '';
    readonly text: string;
    constructor(text = '') {
      this.text = text;
    }
  }
  const synthese = {
    speak: (u: Enonce) => {
      dits.push({ text: u.text, lang: u.lang });
    },
    cancel: () => undefined,
    getVoices: () => [],
  };
  Object.assign(window, { SpeechSynthesisUtterance: Enonce });
  Object.assign(globalThis, { SpeechSynthesisUtterance: Enonce });
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synthese });
});

afterEach(() => {
  demonter();
  base.fermer();
});

function demonter(): void {
  act(() => {
    racine?.unmount();
  });
  racine = null;
  document.body.replaceChildren();
}

async function monter(props: Record<string, unknown> = {}): Promise<void> {
  demonter();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  await act(async () => {
    racine?.render(
      createElement(Ecran, {
        porte,
        fermeId: Q.ferme,
        utilisateurId: Q.utilisateur,
        aujourdhui: () => AUJOURDHUI,
        stockage: {
          getItem: (c: string) => memoire.get(c) ?? null,
          setItem: (c: string, v: string) => memoire.set(c, v),
          removeItem: (c: string) => memoire.delete(c),
        },
        synchro: { aJour: true, le: '2026-06-10T07:00:00.000Z' },
        surVoir3d: (p: unknown) => vues.push(p),
        envoyer: (_: string, demande: DemandeDictee, g: readonly string[]) => {
          demandes.push(demande);
          gestes.push(g);
          return Promise.resolve(reponse);
        },
        ...props,
      }),
    );
    await Promise.resolve();
  });
  await unTour();
}

async function dicter(phrase: string): Promise<void> {
  const champ = [...conteneur.querySelectorAll('textarea')].find((t) => nomAccessible(t) === 'Votre phrase');
  if (champ === undefined) throw new Error('champ « Votre phrase » absent');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, phrase);
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
}

const un = (id: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const question = (outil: string, args: Record<string, string> = {}) => ({ outil, args });

const planterP4 = { type: 'planter', dit: { espece: 'radis', variete: null, zone: 'E1' }, especeId: Q.radis, varieteId: null, emplacementIds: [Q.p4], date: AUJOURDHUI, quantite: null, unite: null, tache: null, temps: 'passe', problemes: [] };
const phraseLue = () => texte(un('reponse-phrase'));

describe('T143, relecture : question et saisie', () => {
  beforeEach(async () => {
    reponse = { ok: true, actions: [planterP4], questions: [question('place_libre', { zone: 'E1' })] };
    await monter();
    await dicter('planté du radis en E1 planche 4, il reste combien de mètres en E1 ?');
    await attendre(() => un('reponse-question') !== null && un('proposition') !== null, 'réponse et proposition', 100);
  });

  it('radis prévu le 17, planté le 10 ; avant « Valider » : dit qu’elle ne compte pas la saisie ; après, elle la compte ; annulée, elle revient', async () => {
    expect(phraseLue()).toMatch(/67,5 m/);
    expect(texte(un('reponse-sans-saisie'))).toMatch(/sans compter ce qui reste à valider/i);
    await toucher(bouton('Valider', conteneur));
    await attendre(() => phraseLue().includes('59,5 m'), 'réponse recalculée après « Valider »', 200);
    expect(un('reponse-sans-saisie')).toBeNull();
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => phraseLue().includes('67,5 m'), 'réponse recalculée après « Annuler »', 200);
  });

  it('« Abandonner » : plus rien à valider, la mention part', async () => {
    await toucher(bouton('Abandonner', conteneur));
    expect(un('reponse-question')).not.toBeNull();
    expect(un('reponse-sans-saisie')).toBeNull();
  });
});

describe('T143, relecture : ce que dit la phrase', () => {
  it('elle parle d’un traitement : jamais « aucun délai noté »', async () => {
    reponse = { ok: true, actions: [], questions: [question('recolte_possible', { culture: 'tomates', zone: 'Champ Nord' })] };
    await monter();
    await dicter('j’ai traité les tomates du Champ Nord, je peux récolter ?');
    await attendre(() => un('reponse-question') !== null, 'réponse', 100);
    expect(phraseLue()).toMatch(/^Pas sûr/);
  });

  it('gardée hors ligne hier : « demain » est le lendemain de la dictée', async () => {
    let jour = '2026-06-09';
    reponse = { ok: false, raison: 'hors_ligne' };
    await monter({ aujourdhui: () => jour });
    await dicter('combien de place demain en E1 ?');
    jour = AUJOURDHUI;
    reponse = { ok: true, actions: [], questions: [question('place_libre', { zone: 'E1', quand: 'demain' })] };
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await attendre(() => un('reponse-question') !== null, 'réponse au retour du réseau', 100);
    expect(phraseLue()).toMatch(/aujourd’hui/);
  });
});
