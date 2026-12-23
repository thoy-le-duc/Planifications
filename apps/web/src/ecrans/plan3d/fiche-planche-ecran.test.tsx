// @vitest-environment happy-dom
/**
 * Tests d'acceptation T119 (règles 2, 3, 5) — la fiche à l'écran : « Planter ici » (gérant
 * seulement), besoins identiques à ceux du formulaire, donnée manquante nommée.
 * Ferme du plan de T12, saison 2027. Contrat : ./test/contrat-planche.ts.
 */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { FormulaireSerie } from '../serie/FormulaireSerie.tsx';
import { attendre, creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, VARIETE } from '../serie/test/ferme-serie.ts';
import { TESTID_FICHE as T, type DemandePlantation, type ProprietesFichePlanche } from './test/contrat-planche.ts';

const CHEMIN = './FichePlanche.tsx';

let b: Banc;
let plan: Plan;
let Fiche: ComponentType<ProprietesFichePlanche>;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Fiche = ((await import(/* @vite-ignore */ CHEMIN)) as { FichePlanche: ComponentType<ProprietesFichePlanche> }).FichePlanche;
  b = await creerBanc();
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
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

const un = (testid: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const semaine = (lundi: string): number => plan.semaines.findIndex((s) => s.lundi === lundi);
const besoins = (): [string | null, string | null, string][] => [...document.querySelectorAll('[data-testid="besoin"]')].map((e) => [e.getAttribute('data-cle'), e.getAttribute('data-valeur'), texte(e)]);

async function rendre(p: Partial<ProprietesFichePlanche> & { plancheId: string; semaine: number }): Promise<void> {
  await act(async () => {
    racine.render(createElement(Fiche, { porte: b.porte, plan, occupationId: null, surFermer: () => undefined, ...p }));
    await Promise.resolve();
  });
}

describe('T119 : la fiche à l’écran', () => {
  it('planche libre : « Libre », puis « Planter ici » transmet la planche, la semaine affichée et la saison', async () => {
    const demandes: DemandePlantation[] = [];
    await rendre({ plancheId: EMPLACEMENT.t2p01, semaine: semaine('2027-03-08'), surPlanter: (d) => demandes.push(d) });
    expect(texte(un(T.fiche))).toContain('T2-P01');
    expect(texte(un(T.fiche))).toContain('Tunnel 2');
    expect(texte(un(T.libre))).toContain('Libre');
    expect(un(T.culture)).toBeNull();
    const bouton = un(T.planter);
    expect(texte(bouton)).toBe('Planter ici');
    act(() => {
      bouton?.click();
    });
    expect(demandes).toEqual([{ emplacementId: EMPLACEMENT.t2p01, semaine: '2027-W10', saisonId: SAISON.s2027 }]);
  });

  it('sans droit de planter (ouvrier) : la fiche se lit, sans « Planter ici »', async () => {
    await rendre({ plancheId: EMPLACEMENT.t2p01, semaine: semaine('2027-03-08') });
    expect(un(T.fiche)).not.toBeNull();
    expect(un(T.planter)).toBeNull();
  });

  it('occupée plus tard : « Libre jusqu’au 5 avril », la culture suivante et ses besoins', async () => {
    await rendre({ plancheId: EMPLACEMENT.t2p02, semaine: semaine('2027-03-08') });
    expect(texte(un(T.libre))).toContain('5 avr.');
    expect(texte(un(T.suivante))).toContain('Batavia Grenobloise');
    await attendre(() => un(T.besoins) !== null, 'besoins lus');
    expect(besoins().map(([cle, valeur]) => [cle, valeur])).toContainEqual(['plants', '300']);
  });

  it('besoins identiques à ceux du formulaire, et la donnée manquante est nommée', async () => {
    await act(async () => {
      racine.render(createElement(FormulaireSerie, { porte: b.porte, fermeId: FERME, depart: { sorte: 'modification', serieId: SERIE_LAITUE }, aujourdhui: () => '2027-03-01', surFermer: () => undefined }));
      await Promise.resolve();
    });
    await attendre(() => besoins().length > 0, 'besoins du formulaire');
    const duFormulaire = besoins();
    await rendre({ plancheId: EMPLACEMENT.t2p02, semaine: semaine('2027-04-12'), occupationId: OCCUPATION_LAITUE });
    expect(texte(un(T.culture))).toContain('Batavia Grenobloise');
    await attendre(() => un(T.besoins) !== null, 'besoins de la fiche');
    expect(besoins()).toEqual(duFormulaire);
    // PMG inconnu pour la Grenobloise : dit, et aucun poids de semences inventé.
    expect(texte(un(T.manque))).toContain('Poids de mille graines');
    expect(texte(un(T.manque))).toContain('Grenobloise');
    expect(besoins().map(([cle]) => cle)).not.toContain('poidsDg');
  });

  it('PMG renseigné : des grammes de semences, plus rien à signaler', async () => {
    await b.porte.ecrire('UPDATE variete SET poids_mille_graines_g = ? WHERE id = ?', [1, VARIETE.grenobloise]);
    await rendre({ plancheId: EMPLACEMENT.t2p02, semaine: semaine('2027-04-12'), occupationId: OCCUPATION_LAITUE });
    await attendre(() => un(T.besoins) !== null, 'besoins de la fiche');
    expect(besoins().find(([cle]) => cle === 'poidsDg')?.[2]).toContain('g de semences');
    expect(un(T.manque)).toBeNull();
  });
});

describe('T105 : « Dicter ici » depuis la planche choisie dans la 3D', () => {
  it('transmet la planche choisie', async () => {
    const choisies: string[] = [];
    await rendre({ plancheId: EMPLACEMENT.t2p01, semaine: semaine('2027-03-08'), surDicter: (id: string) => choisies.push(id) } as Parameters<typeof rendre>[0]);
    const bouton = un('fiche-dicter');
    expect(texte(bouton)).toBe('Dicter ici');
    act(() => {
      bouton?.click();
    });
    expect(choisies).toEqual([EMPLACEMENT.t2p01]);
  });
});
