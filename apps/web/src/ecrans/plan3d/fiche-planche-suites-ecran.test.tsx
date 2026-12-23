// @vitest-environment happy-dom
/** Tests de la relecture de T119 — à l'écran : « Planter ici dès S23 », demi-planche, années, deux cultures à prévoir. */
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { FormulaireSerie } from '../serie/FormulaireSerie.tsx';
import { attendre, champ, creerBanc, texte, type Banc } from '../serie/test/outils.ts';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON } from '../serie/test/ferme-serie.ts';
import { ajouterChevauchement } from './test/chevauchement.ts';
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
const demandes: DemandePlantation[] = [];

async function rendre(plancheId: string, lundi: string): Promise<void> {
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
  demandes.length = 0;
  await act(async () => {
    racine.render(createElement(Fiche, { porte: b.porte, plan, plancheId, semaine: semaine(lundi), occupationId: null, surPlanter: (d) => demandes.push(d), surFermer: () => undefined }));
    await Promise.resolve();
  });
}
async function planter(): Promise<DemandePlantation | undefined> {
  await attendre(() => un(T.planter) !== null, '« Planter ici »');
  act(() => {
    un(T.planter)?.click();
  });
  return demandes[0];
}

describe('T119 : planche occupée', () => {
  it('pleine : « Planter ici dès S23 », et cette semaine est préremplie', async () => {
    await rendre(EMPLACEMENT.t2p02, '2027-04-12');
    await attendre(() => texte(un(T.planter)) === 'Planter ici dès S23', 'première semaine libre');
    expect(await planter()).toEqual({ emplacementId: EMPLACEMENT.t2p02, semaine: '2027-W23', saisonId: SAISON.s2027 });
  });

  it('demi-planche : libre en partie, « Planter ici » maintenant pour les 15 m restants', async () => {
    await b.base.execute('UPDATE occupation SET longueur_m = 15 WHERE id = ?', [OCCUPATION_LAITUE]);
    await rendre(EMPLACEMENT.t2p02, '2027-04-12');
    await attendre(() => texte(un(T.fiche)).includes('Libre en partie : 15 m sur 30 m'), 'place restante');
    expect(texte(un(T.planter))).toBe('Planter ici');
    expect(await planter()).toEqual({ emplacementId: EMPLACEMENT.t2p02, semaine: '2027-W15', saisonId: SAISON.s2027, quantite: 15 });
  });

  it('jamais libre dans la saison : bouton secondaire, sans semaine', async () => {
    await rendre(EMPLACEMENT.t2p03, '2027-04-12');
    await attendre(() => un(T.planter)?.getAttribute('data-secondaire') === 'oui', 'bouton secondaire');
    expect(texte(un(T.planter))).toBe('Planter ici');
    expect(await planter()).toEqual({ emplacementId: EMPLACEMENT.t2p03, saisonId: SAISON.s2027 });
  });

  it('le formulaire prend la longueur libre proposée', async () => {
    await act(async () => {
      racine.render(createElement(FormulaireSerie, { porte: b.porte, fermeId: FERME, depart: { sorte: 'creation', emplacementId: EMPLACEMENT.t2p01, semaine: '2027-W15', quantite: 15 } as never, aujourdhui: () => '2027-03-01', surFermer: () => undefined }));
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector('[data-testid="emplacement-serie"]') !== null, 'formulaire');
    expect(champ('Longueur T2-P01', conteneur).value).toBe('15');
  });
});

describe('T119 : dates et cultures multiples', () => {
  it('l’année s’écrit quand ce n’est pas celle de la semaine affichée, et pas sinon', async () => {
    await rendre(EMPLACEMENT.t2p03, '2027-04-12');
    expect(texte(un(T.culture))).toContain('1 avr. 2024');
    await rendre(EMPLACEMENT.t2p02, '2027-04-12');
    expect(texte(un(T.culture))).toContain('5 avr. (S14)');
    expect(texte(un(T.culture))).not.toContain('2027');
  });

  it('deux cultures prévues sur la planche : les besoins des deux', async () => {
    await ajouterChevauchement(b);
    await rendre(EMPLACEMENT.t2p02, '2027-04-12');
    await attendre(() => conteneur.querySelectorAll(`[data-testid="${T.besoins}"]`).length === 2, 'deux listes de besoins');
    expect(texte(un(T.fiche))).toContain('3 mai');
  });
});
