// @vitest-environment happy-dom
/** T144 — plusieurs lignes de plants dans une même dictée, « Planter quand même », écartement demandé, série déjà au plan. Ferme : ../serie/test/ferme-remplir.ts. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, PARAMETRES, SAISON, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { cultiver, preparerRemplissage, TUNNEL } from '../serie/test/ferme-remplir.ts';
import { attendre, bouton, champ, creerBanc, desactive, remplir, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await preparerRemplissage(b.base);
  b.remiseAZero();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

const dite = (plants: number, emplacementIds: readonly string[], change: Record<string, unknown> = {}) => ({
  type: 'planter',
  dit: { espece: 'batavia', variete: null, zone: 'T2' },
  especeId: ESPECE.batavia,
  varieteId: VARIETE.grenobloise,
  emplacementIds,
  date: '2027-07-26',
  quantite: null,
  unite: null,
  tache: null,
  temps: 'futur',
  semis: null,
  problemes: [],
  plants,
  ...change,
});
async function proposer(actions: readonly unknown[]): Promise<void> {
  await act(async () => {
    racine.render(
      <EcranDicter porte={b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => '2026-09-30'} stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }} envoyer={() => Promise.resolve({ ok: true, actions } as unknown as ResultatDictee)} />,
    );
    await Promise.resolve();
  });
  await unTour();
  await act(async () => {
    const zone = conteneur.querySelector('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(zone, 'des plants à mettre en T2');
    zone?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
  await attendre(() => conteneur.querySelectorAll('[data-testid="ligne-dictee"]').length === actions.length, 'proposition affichée');
  await unTour();
}
const lignes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="ligne-dictee"]')];
const places = () => b.base.lireDirect<Ligne>("SELECT * FROM occupation WHERE supprime_le IS NULL AND prevu_du >= '2027-07-20' AND position_m IS NOT NULL ORDER BY emplacement_id, position_m").map((o) => [o.emplacement_id, o.position_m, o.longueur_m]);
async function valider(): Promise<void> {
  await toucher(bouton('Valider', conteneur));
  await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, 'bandeau');
}

describe('T144 dictée : la suite', () => {
  it('deux lignes sur les mêmes planches : la seconde part où la première s’arrête', async () => {
    await proposer([dite(100, [P1, P2]), dite(40, [P1, P2])]);
    await valider();
    expect(places()).toEqual([[P1, 0, 40], [P2, 0, 10], [P2, 10, 20]]);
  });

  it('« Planter quand même » : ce qui rentre est écrit, ce qui ne rentre pas reste dit', async () => {
    await proposer([dite(100, [P1])]);
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    await toucher(bouton('Planter quand même', conteneur));
    await valider();
    expect(texte(conteneur.querySelector('[data-testid="bandeau-dictee"]'))).toContain('20 plants ne rentrent pas');
    expect(places()).toEqual([[P1, 0, 40]]);
  });

  it('écartement absent : demandé sur la ligne, bloqué jusque-là', async () => {
    const volee = JSON.stringify({ ...PARAMETRES.bataviaEte, densite: { facon: 'volee', largeurSemeeCm: 75, doseGParM2: 2 } });
    await b.base.writeTransaction(async (tx) => {
      for (const id of [ITINERAIRE.bataviaEte, ITINERAIRE.bataviaPrintemps]) await tx.execute('UPDATE itineraire SET parametres = ? WHERE id = ?', [volee, id]);
    });
    await proposer([dite(20, [P1])]);
    expect(lignes()[0]?.dataset.problemes).toBe('densite_manquante');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    await remplir(champ('Rangs', conteneur), '1');
    await remplir(champ('Écartement sur le rang (cm)', conteneur), '50');
    expect(texte(lignes()[0])).toContain('20 plants');
    expect(desactive(bouton('Valider', conteneur))).toBe(false);
  });

  it('déjà au plan : à venir, les plants vont à côté', async () => {
    await cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2027-07-26', '2027-10-04', [[P1, 10, 0]]);
    await proposer([dite(20, [P1])]);
    expect(texte(lignes()[0])).toContain('s’y ajoutent');
    await valider();
    expect(places()).toEqual([[P1, 0, 10], [P1, 10, 10]]);
  });

  it('aucune place : dit, rien à valider', async () => {
    await cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, '2027-07-01', '2027-12-04', TUNNEL.map((id) => [id, 40, 0] as const));
    await proposer([dite(20, [...TUNNEL])]);
    expect(lignes()[0]?.dataset.problemes).toBe('aucune_place');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
  });
});
