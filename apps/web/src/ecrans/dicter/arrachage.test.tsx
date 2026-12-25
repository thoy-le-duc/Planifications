// @vitest-environment happy-dom
/**
 * Tests d'acceptation T154 — confirmer un arrachage dicté. La proposition vient du serveur (cœur réel,
 * packages/core/src/dictee/arrachage.test.ts) ; ici elle est donnée toute faite.
 *
 * Contrat : une ligne data-type="arracher" qui nomme chaque planche, « Inverser droite et gauche » ;
 * « Valider » écrit tout en une transaction (les mêmes lignes que l'écran), « Annuler » le défait.
 * Chaque envoi annonce `gestes: ['arracher', 'questions', 'saisies', 'terrain']` (T143) (le serveur ne rend `arracher` qu'à ce prix), y compris
 * pour une phrase gardée hors ligne, même gardée avant la mise à jour.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { garderPhrase, type StockageDictee } from './attente.ts';
import { creerClientDictee } from './client.ts';
import { EcranDicter } from './EcranDicter.tsx';
import { A, ajouterAsperges, codeRang } from './test/ferme-asperges.ts';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root | null = null;
let conteneur: HTMLDivElement;
/** 1 à 4 plantés en 2022, 5 à 20 en 2019. */
let ids: readonly string[] = [];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  const creees: string[] = [];
  for (const [date, rangs] of [['2022-01-01', A.rangs.slice(0, 4)], ['2019-01-01', A.rangs.slice(4)]] as const) {
    const { id, ordres } = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: null, datePlantation: date as never, precisionDate: 'annee', emplacements: rangs.map((e) => ({ id: e, longueurM: 30 })) });
    await b.porte.ecrireEnsemble(ordres);
    creees.push(id);
  }
  ids = creees;
  b.remiseAZero();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
});
afterEach(() => {
  act(() => {
    racine?.unmount();
  });
  racine = null;
  conteneur.remove();
  b.base.fermer();
});

const ARRACHER = {
  type: 'arracher',
  dit: { espece: 'asperge', variete: null, zone: null },
  especeId: A.asperge,
  varieteId: null,
  emplacementIds: A.rangs.slice(0, 7),
  date: JOUR,
  quantite: null,
  unite: null,
  tache: null,
  temps: 'passe',
  semis: null,
  problemes: [],
  groupe: { zoneId: A.zone, planches: { sorte: 'cote', cote: 'gauche', nombre: 7 } },
};
const ligne = () => conteneur.querySelector<HTMLElement>('[data-testid="ligne-dictee"][data-type="arracher"]');
const codes = () => [...new Set(texte(ligne()).match(/A-\d\d/g) ?? [])].sort();
const rangs = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => codeRang(de - 1 + i));
const arrachees = () => b.base.lireDirect<Ligne>('SELECT emplacement_id, reel_au, plantation_id FROM occupation WHERE reel_au IS NOT NULL AND plantation_id IS NOT NULL AND supprime_le IS NULL ORDER BY emplacement_id');
const plantations = () => b.base.lireDirect<Ligne>('SELECT id, date_plantation, date_arrachage FROM plantation WHERE espece_id = ? AND supprime_le IS NULL ORDER BY date_plantation, date_arrachage', [A.asperge]);

async function proposer(): Promise<void> {
  racine = createRoot(conteneur);
  await act(async () => {
    racine?.render(
      <EcranDicter
        porte={b.porte}
        fermeId={FERME}
        utilisateurId={UTILISATEUR}
        aujourdhui={() => JOUR}
        stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }}
        envoyer={() => Promise.resolve({ ok: true, actions: [ARRACHER] } as unknown as ResultatDictee)}
      />,
    );
    await Promise.resolve();
  });
  await unTour();
  const champ = conteneur.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, 'j’ai arraché les 7 rangs de gauche d’asperges');
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
  await attendre(() => ligne() !== null, 'ligne d’arrachage');
}
async function valider(): Promise<void> {
  await toucher(bouton('Valider', conteneur));
  await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, `bandeau (${texte(conteneur.querySelector('[data-testid="message-dictee"]'))})`);
}

describe('T154 écran : « les 7 rangs de gauche »', () => {
  it('les 7 codes en clair ; rien d’écrit avant « Valider »', async () => {
    await proposer();
    expect(codes()).toEqual(rangs(1, 7));
    expect(b.transactions()).toBe(0);
    expect(arrachees()).toHaveLength(0);
  });

  it('à cheval sur deux plantations : la première arrachée en entier, la seconde séparée ; une transaction, « Annuler »', async () => {
    await proposer();
    await valider();
    expect(b.transactions()).toBe(1);
    expect(arrachees().map((o) => [o.emplacement_id, o.reel_au])).toEqual(A.rangs.slice(0, 7).map((e) => [e, JOUR]));
    expect(plantations().map((p) => [p.date_plantation, p.date_arrachage])).toEqual([['2019-01-01', null], ['2019-01-01', JOUR], ['2022-01-01', JOUR]]);
    expect(plantations().filter((p) => ids.includes(String(p.id)))).toHaveLength(2);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => arrachees().length === 0, 'annulé');
    expect(plantations().map((p) => [p.id, p.date_arrachage])).toEqual([[ids[1], null], [ids[0], null]]);
  });

  it('« Inverser droite et gauche » : 14 à 20, et c’est ce qui s’écrit', async () => {
    await proposer();
    await toucher(bouton('Inverser droite et gauche', conteneur));
    await unTour();
    expect(codes()).toEqual(rangs(14, 20));
    await valider();
    expect(arrachees().map((o) => o.emplacement_id)).toEqual(A.rangs.slice(13));
  });
});

describe('T154 écran : le téléphone annonce qu’il sait afficher un arrachage', () => {
  const memoire = (): StockageDictee => {
    const m = new Map([['planif.dictee.accord', '1']]);
    return { getItem: (c) => m.get(c) ?? null, setItem: (c, v) => void m.set(c, v), removeItem: (c) => void m.delete(c) };
  };
  let corps: { texte: string; gestes?: unknown }[] = [];
  let enLigne = true;
  const client = creerClientDictee({
    baseUrl: '/api',
    jeton: () => Promise.resolve('jeton'),
    fetch: (_url, init) => {
      corps.push(JSON.parse(init?.body as string) as { texte: string });
      return enLigne ? Promise.resolve(new Response('{"actions":[]}', { status: 200 })) : Promise.reject(new TypeError('réseau'));
    },
  });
  beforeEach(() => {
    corps = [];
    enLigne = true;
  });
  async function monter(stockage: StockageDictee): Promise<void> {
    racine = createRoot(conteneur);
    await act(async () => {
      racine?.render(<EcranDicter porte={b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => JOUR} stockage={stockage} envoyer={client.envoyer} />);
      await Promise.resolve();
    });
    await unTour();
  }

  it('phrase dictée sans réseau, renvoyée au retour : les deux envois le disent', async () => {
    enLigne = false;
    await monter(memoire());
    const champ = conteneur.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, 'j’ai arraché les asperges');
      champ?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await toucher(bouton('Envoyer', conteneur));
    await attendre(() => corps.length === 1, 'premier envoi');
    await unTour();
    enLigne = true;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    await attendre(() => corps.length === 2, 'renvoi');
    expect(corps.map((c) => c.gestes)).toEqual([['arracher', 'questions', 'saisies', 'terrain'], ['arracher', 'questions', 'saisies', 'terrain']]);
  });

  it('phrase gardée par la version d’avant : envoyée avec `gestes`', async () => {
    const stockage = memoire();
    garderPhrase(stockage, UTILISATEUR, FERME, { id: 'ancienne', texte: 'j’ai arraché les asperges', jour: JOUR, ici: null, automatique: true });
    await monter(stockage);
    await attendre(() => corps.length === 1, 'envoi à l’ouverture');
    expect(corps[0]?.gestes).toEqual(['arracher', 'questions', 'saisies', 'terrain']);
  });

  it('la ligne rendue à un ancien téléphone, affichée par cet écran : rien ne se valide tel quel', async () => {
    const repli = { ...ARRACHER, type: 'fait', especeId: null, emplacementIds: [], tache: 'arrachage', problemes: ['culture_manquante', 'emplacement_manquant'], groupe: undefined };
    racine = createRoot(conteneur);
    await act(async () => {
      racine?.render(<EcranDicter porte={b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => JOUR} stockage={memoire()} envoyer={() => Promise.resolve({ ok: true, actions: [repli] } as unknown as ResultatDictee)} />);
      await Promise.resolve();
    });
    await unTour();
    const champ = conteneur.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, 'j’ai arraché les asperges');
      champ?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await toucher(bouton('Envoyer', conteneur));
    await attendre(() => conteneur.querySelector('[data-testid="ligne-dictee"]') !== null, 'ligne');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    expect(b.transactions()).toBe(0);
  });
});
