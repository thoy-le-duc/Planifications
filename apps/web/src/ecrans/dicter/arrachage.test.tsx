// @vitest-environment happy-dom
/**
 * Tests d'acceptation T154 — confirmer un arrachage dicté. La proposition vient du serveur (cœur réel,
 * packages/core/src/dictee/arrachage.test.ts) ; ici elle est donnée toute faite.
 *
 * Contrat : une ligne data-type="arracher" qui nomme chaque planche, « Inverser droite et gauche » ;
 * « Valider » écrit tout en une transaction (les mêmes lignes que l'écran), « Annuler » le défait.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ordresPlantation } from '../plantation/ecritures.ts';
import { FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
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
