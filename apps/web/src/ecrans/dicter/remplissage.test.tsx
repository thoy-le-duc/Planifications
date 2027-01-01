// @vitest-environment happy-dom
/**
 * Tests d'acceptation T144 — « j'ai 200 plants à mettre en T2 » à l'écran « Dicter ». La proposition
 * vient du serveur (packages/core/src/dictee/remplissage.test.ts) ; ici on la donne toute faite.
 * Ferme du plan : T2-P01 et T2-P02 de 30 m, batavia à 3 rangs tous les 30 cm (300 plants par planche),
 * T2-P03 prise par des fraises.
 *
 * Contrat : la ligne (data-testid="ligne-dictee") montre le même aperçu que le formulaire
 * (`apercu-planche`, `apercu-manquants`) ; rien n'est écrit avant « Valider » ; « Valider » écrit une
 * série, ses occupations placées, en une transaction ; « Annuler » défait tout. Des plants qui ne
 * rentrent pas sont dits sur la ligne, jamais tronqués en silence.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ResultatDictee } from '@planif/core/dictee';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CREE_LE, EMPLACEMENT, ESPECE, FERME, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranDicter } from './EcranDicter.tsx';

let b: Banc;
let racine: Root | null = null;
let conteneur: HTMLDivElement;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  // Sans la batavia de printemps : aucune alerte de rotation ne s'en mêle.
  await b.base.writeTransaction(async (tx) => {
    await tx.execute('UPDATE serie SET supprime_le = ? WHERE id = ?', [CREE_LE, SERIE_LAITUE]);
    await tx.execute('UPDATE occupation SET supprime_le = ? WHERE serie_id = ?', [CREE_LE, SERIE_LAITUE]);
  });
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

async function proposer(plants: number): Promise<void> {
  const action = {
    type: 'planter',
    dit: { espece: 'batavia', variete: null, zone: 'T2' },
    especeId: ESPECE.batavia,
    varieteId: VARIETE.grenobloise,
    emplacementIds: [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02, EMPLACEMENT.t2p03],
    date: '2027-07-05',
    quantite: null,
    unite: null,
    tache: null,
    temps: 'futur',
    semis: null,
    problemes: [],
    plants,
  };
  racine = createRoot(conteneur);
  await act(async () => {
    racine?.render(
      <EcranDicter porte={b.porte} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => '2026-09-30'} stockage={{ getItem: () => '1', setItem: () => undefined, removeItem: () => undefined }} envoyer={() => Promise.resolve({ ok: true, actions: [action] } as unknown as ResultatDictee)} />,
    );
    await Promise.resolve();
  });
  await unTour();
  const champ = conteneur.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(champ, `j’ai ${String(plants)} plants de batavia à mettre en T2 le 5 juillet 2027`);
    champ?.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await toucher(bouton('Envoyer', conteneur));
  await attendre(() => conteneur.querySelector('[data-testid="ligne-dictee"]') !== null, 'proposition affichée');
  await unTour();
}

const ligne = () => texte(conteneur.querySelector('[data-testid="ligne-dictee"]'));
const nouvelles = () => b.base.lireDirect<Ligne>("SELECT * FROM serie WHERE supprime_le IS NULL AND ancre_date >= '2027-06-28'");
const occupations = (s: string) => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE serie_id = ? AND supprime_le IS NULL ORDER BY emplacement_id', [s]);

describe('T144 dictée à l’écran', () => {
  it('200 plants : une proposition, 20,1 m sur la première planche seulement ; rien d’écrit avant « Valider »', async () => {
    await proposer(200);
    expect(ligne()).toContain('200 plants');
    expect(ligne()).toContain('20,1 m');
    expect(b.transactions()).toBe(0);
    expect(nouvelles()).toEqual([]);
    await toucher(bouton('Valider', conteneur));
    await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, 'bandeau');
    expect(b.transactions()).toBe(1);
    const [s] = nouvelles();
    expect(s?.longueur_m).toBe(20.1);
    expect(occupations(String(s?.id)).map((o) => [o.emplacement_id, o.position_m, o.longueur_m])).toEqual([[EMPLACEMENT.t2p01, 0, 20.1]]);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => nouvelles().length === 0, 'annulée');
    expect(occupations(String(s?.id))).toEqual([]);
  });

  it('700 plants : « 100 plants ne rentrent pas », T2-P03 prise par les fraises ; jamais écrit sans le dire', async () => {
    await proposer(700);
    expect(ligne()).toContain('100 plants ne rentrent pas');
    expect(b.transactions()).toBe(0);
    if (!desactive(bouton('Valider', conteneur))) {
      await toucher(bouton('Valider', conteneur));
      await attendre(() => conteneur.querySelector('[data-testid="bandeau-dictee"]') !== null, 'bandeau');
      expect(texte(conteneur)).toContain('100 plants ne rentrent pas');
      const [s] = nouvelles();
      expect(occupations(String(s?.id)).map((o) => [o.emplacement_id, o.longueur_m])).toEqual([[EMPLACEMENT.t2p01, 30], [EMPLACEMENT.t2p02, 30]]);
    }
  });
});
