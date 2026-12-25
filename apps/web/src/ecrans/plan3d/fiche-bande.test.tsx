// @vitest-environment happy-dom
/**
 * Tests d'acceptation T144 — la fiche d'une planche dans la 3D : ce qui est pris et ce qui reste, et
 * « Planter à la suite ». Ferme : ../serie/test/ferme-remplir.ts.
 *
 * Contrat : `[data-testid="fiche-bande"]` contient un `bande-pris` ou `bande-libre` par morceau
 * (attributs data-de et data-a, en mètres) ; un morceau libre daté se dit « 10 m libres du 3 mars au
 * 12 juillet ». Bouton `planter-a-la-suite` (gérant) : `surPlanter` reçoit le premier mètre libre
 * (`positionM`, et `quantite` = ce qui reste d'un seul tenant), que le formulaire écrit.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons, type Plan } from '../plan/calculs.ts';
import { FormulaireSerie, type DepartSerie } from '../serie/FormulaireSerie.tsx';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, SAISON, VARIETE } from '../serie/test/ferme-serie.ts';
import { cultiver, preparerRemplissage } from '../serie/test/ferme-remplir.ts';
import { attendre, bouton, champ, creerBanc, remplir, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { FichePlanche, type DemandePlantation } from './FichePlanche.tsx';

const P1 = EMPLACEMENT.t2p01;
let b: Banc;
let plan: Plan;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await preparerRemplissage(b.base);
  const semer = (du: string, au: string, longueur: number, position: number) => cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, du, au, [[P1, longueur, position]]);
  await semer('2027-02-01', '2027-09-01', 30, 0);
  await semer('2027-01-04', '2027-03-03', 10, 30);
  await semer('2027-07-12', '2027-10-01', 10, 30);
  const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
  if (saison === undefined) throw new Error('saison 2027 absente');
  plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-04-05' });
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

async function fiche(surPlanter?: (d: DemandePlantation) => void, plancheId: string = P1): Promise<void> {
  const semaine = plan.semaines.findIndex((s) => s.lundi === '2027-04-05');
  await act(async () => {
    racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId, semaine, occupationId: null, surFermer: () => undefined, surPlanter }));
    await Promise.resolve();
  });
  await unTour();
}
const morceaux = () => [...conteneur.querySelectorAll('[data-testid="fiche-bande"] [data-testid^="bande-"]')].map((e) => [e.getAttribute('data-testid'), e.getAttribute('data-de'), e.getAttribute('data-a')]);

describe('T144 : la bande de la fiche', () => {
  it('30 m pris, « 10 m libres du 3 mars au 12 juillet »', async () => {
    await fiche();
    await attendre(() => morceaux().length > 0, 'bande de la planche');
    expect(morceaux()).toEqual([['bande-pris', '0', '30'], ['bande-libre', '30', '40']]);
    expect(texte(conteneur.querySelector('[data-testid="fiche-bande"]'))).toContain('10 m libres du 3 mars au 12 juillet');
    expect(conteneur.querySelector('[data-testid="planter-a-la-suite"]')).toBeNull();
  });

  it('planche vide : 40 m libres', async () => {
    await fiche(undefined, EMPLACEMENT.t2p02);
    await attendre(() => morceaux().length > 0, 'bande de la planche');
    expect(morceaux()).toEqual([['bande-libre', '0', '40']]);
  });

  it('« Planter à la suite » part du premier mètre libre, et c’est là que la culture s’écrit', async () => {
    const demandes: DemandePlantation[] = [];
    await fiche((d) => demandes.push(d));
    await attendre(() => conteneur.querySelector('[data-testid="planter-a-la-suite"]') !== null, 'bouton « Planter à la suite »');
    const bouton_ = conteneur.querySelector<HTMLElement>('[data-testid="planter-a-la-suite"]');
    if (bouton_ === null) return;
    expect(texte(bouton_)).toBe('Planter à la suite');
    await toucher(bouton_);
    expect(demandes).toEqual([{ emplacementId: P1, saisonId: SAISON.s2027, semaine: '2027-W14', quantite: 10, positionM: 30 }]);

    const depart = { sorte: 'creation', ...demandes[0] } as DepartSerie;
    let ecrite = false;
    await act(async () => {
      racine.render(createElement(FormulaireSerie, { porte: b.porte, fermeId: FERME, depart, aujourdhui: () => '2027-04-05', surFermer: () => undefined, surEnregistree: () => { ecrite = true; } }));
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector('input') !== null, 'formulaire');
    await remplir(champ('Culture', conteneur), 'bat');
    const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`);
    if (choix === null) throw new Error('batavia absente');
    await toucher(choix);
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => ecrite, 'série enregistrée');
    const posees = b.base.lireDirect<Ligne>("SELECT * FROM occupation WHERE emplacement_id = ? AND position_m = 30 AND longueur_m = 10 AND prevu_du = '2027-04-05'", [P1]);
    expect(posees).toHaveLength(1);
  });
});
