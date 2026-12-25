// @vitest-environment happy-dom
/**
 * Tests d'acceptation T143 — l'écran « Dicter » répond : phrase, détail, 3D, voix sur un bouton,
 * question non comprise, question et saisie mêlées, hors ligne, client HTTP.
 * Contrat : packages/core/src/outils/test/contrat.ts. L'assistant est simulé (`envoyer`).
 */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DemandeDictee } from '@planif/core/dictee';
import type { PorteDonnees } from '@planif/sync';
import { AUJOURDHUI, Q } from '../../../../../packages/core/src/outils/test/ferme-questions.ts';
import type { BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, nomAccessible, texte, toucher, unTour } from '../serie/test/outils.ts';
import { creerClientDictee } from './client.ts';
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
const boutons = (nom: string): HTMLButtonElement[] => [...conteneur.querySelectorAll('button')].filter((b) => nomAccessible(b) === nom);
const question = (outil: string, args: Record<string, string> = {}) => ({ outil, args });

async function demander(q: ReturnType<typeof question>, props: Record<string, unknown> = {}): Promise<HTMLElement> {
  reponse = { ok: true, actions: [], questions: [q] };
  await monter(props);
  await dicter('ma question');
  await attendre(() => un('reponse-question') !== null, 'T143 : la réponse s’affiche (data-testid="reponse-question")', 100);
  const carte = un('reponse-question');
  if (carte === null) throw new Error('réponse absente');
  return carte;
}

describe('T143 : la réponse à l’écran', () => {
  it('annonce `questions` dans les gestes', async () => {
    await monter();
    await dicter('combien de mètres libres en E1 ?');
    expect(gestes).toEqual([['arracher', 'questions', 'saisies', 'terrain']]);
  });

  it('phrase courte, détail dessous, rien à valider, « Voir dans la 3D »', async () => {
    const carte = await demander(question('place_libre', { zone: 'E1' }));
    expect(carte.dataset.outil).toBe('place_libre');
    expect(texte(un('reponse-phrase'))).toMatch(/67,5 m/);
    expect(texte(un('reponse-detail'))).toMatch(/P2/);
    expect(un('reponse-date-donnees')).toBeNull();
    expect(un('proposition')).toBeNull();
    expect(boutons('Valider')).toEqual([]);
    await toucher(bouton('Voir dans la 3D', conteneur));
    expect(vues).toHaveLength(1);
    expect([Q.p2, Q.p3, Q.p4]).toContain((vues[0] as { emplacementId: string }).emplacementId);
    expect((vues[0] as { date: string }).date).toBe(AUJOURDHUI);
  });

  it('pas de planche : pas de bouton 3D', async () => {
    await demander(question('total_recolte', { culture: 'radis' }));
    expect(boutons('Voir dans la 3D')).toEqual([]);
  });

  it('téléphone pas synchronisé : dit de quand datent les données (et par défaut aussi)', async () => {
    await demander(question('place_libre', { zone: 'E1' }), { synchro: { aJour: false, le: '2026-06-08T06:00:00.000Z' } });
    expect(texte(un('reponse-date-donnees'))).toMatch(/0?8(\/0?6| juin)/);
    await demander(question('place_libre', { zone: 'E1' }), { synchro: undefined });
    expect(un('reponse-date-donnees')).not.toBeNull();
  });

  it('lecture à voix haute : seulement sur le bouton, en français, jamais seule', async () => {
    await demander(question('place_libre', { zone: 'E1' }));
    await unTour();
    expect(dits).toEqual([]);
    await toucher(bouton('Lire à voix haute', conteneur));
    expect(dits).toHaveLength(1);
    expect(dits[0]?.lang).toBe('fr-FR');
    expect(dits[0]?.text.replace(/\s+/g, ' ')).toMatch(/67,5/);
  });

  it('téléphone qui ne sait pas parler : pas de bouton, la réponse reste', async () => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: undefined });
    await demander(question('place_libre', { zone: 'E1' }));
    expect(boutons('Lire à voix haute')).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['outil inventé par le modèle (signalé par le serveur)', { ok: true, actions: [], incompris: true }],
    ['zone inconnue', { ok: true, actions: [], questions: [question('place_libre', { zone: 'Verger du fond' })] }],
    ['outil inconnu reçu par le téléphone', { ok: true, actions: [], questions: [{ outil: 'vider_la_ferme', args: {} }] }],
  ])('%s : le dit avec deux exemples', async (_nom, r) => {
    reponse = r;
    await monter();
    await dicter('blabla');
    await attendre(() => un('question-incomprise') !== null, 'T143 : data-testid="question-incomprise"', 100);
    expect(texte(un('question-incomprise')).match(/«[^»]+»/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(un('reponse-phrase')).toBeNull();
    expect(un('proposition')).toBeNull();
  });

  it('question et saisie : les deux ; la saisie attend « Valider »', async () => {
    reponse = {
      ok: true,
      actions: [{ type: 'planter', dit: { espece: 'radis', variete: null, zone: 'E1' }, especeId: Q.radis, varieteId: null, emplacementIds: [Q.p4], date: AUJOURDHUI, quantite: null, unite: null, tache: null, temps: 'passe', problemes: [] }],
      questions: [question('place_libre', { zone: 'E1' })],
    };
    await monter();
    const series = () => base.lireDirect<{ n: number }>('SELECT COUNT(*) AS n FROM serie')[0]?.n;
    const avant = series();
    await dicter('planté du radis en E1 planche 4, il reste combien de mètres en E1 ?');
    await attendre(() => un('reponse-question') !== null && un('proposition') !== null, 'réponse et proposition', 100);
    expect(series(), 'rien d’écrit sans « Valider »').toBe(avant);
    await attendre(() => boutons('Valider').some((b) => !desactive(b)), '« Valider » actif');
  });

  it('hors ligne : la phrase est gardée, puis la réponse arrive au retour du réseau, avec les gestes', async () => {
    reponse = { ok: false, raison: 'hors_ligne' };
    await monter();
    await dicter('combien de mètres libres en E1 ?');
    await unTour();
    expect([...memoire.values()].join(' ')).toContain('combien de mètres libres en E1 ?');
    expect(un('reponse-question')).toBeNull();
    reponse = { ok: true, actions: [], questions: [question('place_libre', { zone: 'E1' })] };
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await attendre(() => un('reponse-question') !== null, 'réponse au retour du réseau', 100);
    expect(demandes).toHaveLength(2);
    expect(gestes[1]).toContain('questions');
  });
});

describe('T143 : client HTTP', () => {
  it('rend les questions et `incompris` du serveur', async () => {
    const corps = { actions: [], questions: [question('place_libre', { zone: 'E1' })], incompris: true };
    const client = creerClientDictee({ baseUrl: '', jeton: () => Promise.resolve('j'), fetch: () => Promise.resolve(new Response(JSON.stringify(corps))) });
    expect(await client.envoyer(Q.ferme, { texte: 'x', aujourdhui: AUJOURDHUI }, ['questions'])).toEqual({ ok: true, ...corps });
  });
});
