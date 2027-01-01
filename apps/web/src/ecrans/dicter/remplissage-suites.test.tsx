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
/** T183c : la phrase dit ce que l'assistant rend ; une phrase sans culture se demande. */
const aMettre = (plants: number, planches: string): string => `le 26 juillet 2027, j’ai ${String(plants)} plants de batavia à mettre en T2${planches}`;
async function proposer(actions: readonly unknown[], phrase: string): Promise<void> {
  await act(async () => {
    racine.render(
      <EcranDicter porte={b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => '2026-09-30'} stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }} envoyer={() => Promise.resolve({ ok: true, actions } as unknown as ResultatDictee)} />,
    );
    await Promise.resolve();
  });
  await unTour();
  await act(async () => {
    const zone = conteneur.querySelector('textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(zone, phrase);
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
    await proposer([dite(100, [P1, P2]), dite(40, [P1, P2])], `${aMettre(100, ' planches 1 et 2')} et 40 plants de batavia Grenobloise en T2 planches 1 et 2`);
    await valider();
    expect(places()).toEqual([[P1, 0, 40], [P2, 0, 10], [P2, 10, 20]]);
  });

  it('« Planter quand même » : ce qui rentre est écrit, ce qui ne rentre pas reste dit', async () => {
    await proposer([dite(100, [P1])], aMettre(100, ' planche 1'));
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
    await proposer([dite(20, [P1])], aMettre(20, ' planche 1'));
    expect(lignes()[0]?.dataset.problemes).toBe('densite_manquante');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    await remplir(champ('Rangs', conteneur), '1');
    await remplir(champ('Écartement sur le rang (cm)', conteneur), '50');
    expect(texte(lignes()[0])).toContain('20 plants');
    expect(desactive(bouton('Valider', conteneur))).toBe(false);
  });

  it('déjà au plan : à venir, les plants vont à côté', async () => {
    await cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2027-07-26', '2027-10-04', [[P1, 10, 0]]);
    await proposer([dite(20, [P1])], aMettre(20, ' planche 1'));
    expect(texte(lignes()[0])).toContain('s’y ajoutent');
    await valider();
    expect(places()).toEqual([[P1, 0, 10], [P1, 10, 10]]);
  });

  it('aucune place : dit, rien à valider', async () => {
    await cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, '2027-07-01', '2027-12-04', TUNNEL.map((id) => [id, 40, 0] as const));
    await proposer([dite(20, [...TUNNEL])], aMettre(20, ''));
    expect(lignes()[0]?.dataset.problemes).toBe('aucune_place');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
  });

  it('« j’ai planté 200 plants sur P1, P2, P3 », série au plan sur P1 seulement : P2 et P3 sont nommées et la question est posée', async () => {
    const [prevue] = [await cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2026-09-28', '2026-12-01', [[P1, 40, 0]])];
    await proposer([dite(100, [P1, P2, TUNNEL[2]], { date: '2026-09-29', temps: 'passe', varieteId: null })], 'hier, j’ai planté 100 plants de batavia en T2 planches 1, 2 et 3');
    expect(lignes()[0]?.dataset.problemes).toBe('plants_a_repartir');
    expect(texte(lignes()[0])).toContain('T2-P02, T2-P03');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    await toucher(bouton(/^Planter 100 plants sur T2-P02, T2-P03/, conteneur));
    expect(desactive(bouton('Valider', conteneur))).toBe(false);
    await valider();
    const faits = b.base.lireDirect<Ligne>("SELECT * FROM evenement WHERE type = 'realise' AND serie_id = ?", [prevue.serie]);
    expect(faits).toHaveLength(1);
    const posees = b.base.lireDirect<Ligne>("SELECT * FROM occupation WHERE supprime_le IS NULL AND prevu_du = '2026-09-29' ORDER BY position_m").map((o) => [o.emplacement_id, o.longueur_m]).sort();
    expect(posees).toEqual([[P2, 40], [TUNNEL[2], 10]].sort());
  });

  it('même question, « Seulement T2-P01 » : la série prévue est notée faite, rien d’autre', async () => {
    const avant = await cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2026-09-28', '2026-12-01', [[P1, 40, 0]]);
    await proposer([dite(100, [P1, P2], { date: '2026-09-29', temps: 'passe', varieteId: null })], 'hier, j’ai planté 100 plants de batavia en T2 planches 1 et 2');
    await toucher(bouton(/^Seulement T2-P01/, conteneur));
    await valider();
    expect(b.base.lireDirect<Ligne>("SELECT * FROM evenement WHERE type = 'realise' AND serie_id = ?", [avant.serie])).toHaveLength(1);
    expect(b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE supprime_le IS NULL AND emplacement_id = ?', [P2])).toEqual([]);
  });

  it('T183c : « des plants à mettre en T2 », et une batavia jamais dite : la culture se demande, rien ne s’écrit', async () => {
    await proposer([dite(20, [P1])], 'des plants à mettre en T2');
    expect(lignes()[0]?.dataset.problemes).toContain('culture_manquante');
    expect(desactive(bouton('Valider', conteneur))).toBe(true);
    expect(b.transactions()).toBe(0);
  });

  it('« 12,5 » ou « 0 » plants tapé : bloqué, l’ancien nombre ne se valide pas', async () => {
    await proposer([dite(20, [P1])], aMettre(20, ' planche 1'));
    await toucher(bouton('Corriger', conteneur));
    for (const faux of ['12,5', '0', 'abc']) {
      await remplir(champ(/^Nombre de plants/, conteneur), faux);
      expect(lignes()[0]?.dataset.problemes, faux).toContain('plants_illisibles');
      expect(desactive(bouton('Valider', conteneur)), faux).toBe(true);
    }
    await remplir(champ(/^Nombre de plants/, conteneur), '30');
    expect(desactive(bouton('Valider', conteneur))).toBe(false);
  });

  it('dictée : les plants dits, ceux restés sans place et la densité tapée sont gardés avec la série', async () => {
    await proposer([dite(100, [P1])], aMettre(100, ' planche 1'));
    await toucher(bouton('Planter quand même', conteneur));
    await valider();
    const [s] = b.base.lireDirect<Ligne>("SELECT * FROM serie WHERE supprime_le IS NULL AND ancre_date = '2027-07-26'");
    expect((JSON.parse(String(s?.parametres)) as { plantsNotes?: unknown }).plantsNotes).toEqual({ nombre: 100, sansPlace: 20 });
  });
});
