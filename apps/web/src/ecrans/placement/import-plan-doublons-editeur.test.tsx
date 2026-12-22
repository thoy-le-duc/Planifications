// @vitest-environment happy-dom
/**
 * T111 (relecture, bloquant 2 et point 3) : réimporter un plan dans une ferme qui a déjà des arbres. Un arbre ne se reconnaît qu'à sa place : posé à
 * la main (deux points, centre de la vue), le plan le double. Décision du chef :
 *   - la ferme a des arbres et un bâtiment du plan y est reconnu : ce bâtiment est le calage par défaut, même si le fichier a des `reperes` ;
 *   - la ferme a des arbres, le plan aussi, et l'on pose en deux points ou au centre : `avertissement-arbres-import-plan`, sans bloquer ;
 *   - en deux points, les plafonds (500 écritures, 2 000 arbres) se jugent une fois les places connues : avant, `avertissement-plafond-import-plan`,
 *     sans bloquer ; après les deux touchers, le refus du bandeau.
 * Une ferme sans arbre garde le comportement d'avant. Données fictives.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, desactive, liste, remplir, texte, toucher, unTour } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur } from './test/contrat.ts';
import { BOUTONS_IMPORT as BI, CHAMPS_IMPORT as CI, TESTID_IMPORT as TI, VALEUR_DEUX_POINTS } from './test/contrat-import.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';
import { deverrouiller } from './test/deverrouiller.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-22T08:00:00.000Z');
const AVERTISSEMENT = 'avertissement-arbres-import-plan';
const PLAFOND = 'avertissement-plafond-import-plan';
const uuid = (n: number): string => `0192f0c1-1116-7000-8000-${n.toString(16).padStart(12, '0')}`;
type Objet = Record<string, unknown>;

let m: ModuleEditeur;
let base: BaseMemoire;
let conteneur: HTMLDivElement;
let racine: Root;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base.fermer();
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const fiche = (): HTMLElement => {
  const f = un(TI.fiche);
  if (f === null) throw new Error('fiche absente');
  return f;
};
const poser = (): HTMLElement => bouton(/^Poser/, fiche());
const calage = (): HTMLSelectElement => liste(CI.calage, fiche());

/** Un arbre du fichier en (10 + 3i ; 10) : calé sur le hangar (ferme : (−10 ; 15), cap 0°), il tombe en (3i ; 5). */
const arbres = (n: number): Objet[] => Array.from({ length: n }, (_, i) => ({ x: 10 + (i % 100) * 3, y: 10 + Math.floor(i / 100) * 3, rayonM: 1, hauteurM: 4, sorte: 'noyer' }));
const hangar = (nom = 'Hangar'): Objet => ({ ref: 'h', nom, type: 'hangar', x: 0, y: 0, longueurM: 20, largeurM: 12, hauteurM: 6, orientationDeg: 0 });
const REPERES = [{ nom: 'coin ouest', x: 0, y: 0 }, { nom: 'coin est', x: 20, y: 0 }];
const plan = (o: Objet = {}): Objet => ({ format: 'planifications/plan', version: 1, nom: 'Plan d’essai', batiments: [hangar()], zones: [], planches: [], arbres: arbres(3), reperes: REPERES, ...o });

async function ouvrir(arbresFerme: number, o: Objet): Promise<void> {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermePlacement(base, { origine: true });
  for (let i = 0; i < arbresFerme; i++) {
    base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, ?, ?, 1, 4, 'noyer', NULL, NULL)`, [uuid(1000 + i), FERME, (i % 100) * 3, 5 - Math.floor(i / 100) * 3]);
  }
  const porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true }));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  await toucher(bouton(B.ajouter));
  await toucher(bouton(BI.importer));
  await attendre(() => un(TI.fiche) !== null, 'fiche');
  const entree = un(TI.fichier);
  if (!(entree instanceof HTMLInputElement)) throw new Error('champ fichier absent');
  const fichier = new File([JSON.stringify(o)], 'plan.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(entree, 'files', { configurable: true, value: Object.assign([fichier], { item: () => fichier }) });
    entree.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
  await attendre(() => un(TI.nom) !== null, 'plan lu');
}
async function deuxTouchers(): Promise<void> {
  await toucher(poser());
  await attendre(() => un(TI.bandeau) !== null, 'bandeau de calage');
  // 20 m au zoom 19 : 93,1 px.
  for (const [x, y] of [[300, 400], [393, 400]] as const) {
    const p = un(T.plan);
    if (p === null) throw new Error('plan absent');
    await act(async () => {
      for (const type of ['pointerdown', 'pointerup'] as const) p.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }));
      p.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 }));
      await Promise.resolve();
    });
    await unTour();
  }
}

describe('T111 : le calage proposé quand la ferme a déjà des arbres', () => {
  it('un bâtiment du plan est reconnu : calé dessus par défaut malgré les `reperes`, aucun doublon, aucun avertissement', async () => {
    await ouvrir(3, plan());
    expect(calage().value).toBe('h');
    expect(un(TI.compte)?.getAttribute('data-arbres')).toBe('0');
    expect(un(AVERTISSEMENT)).toBeNull();
    expect([...calage().options].map((x) => x.value), 'les deux points restent proposés').toContain(VALEUR_DEUX_POINTS);
  });

  it('aucun bâtiment reconnu : deux points par défaut, avec l’avertissement, sans bloquer', async () => {
    await ouvrir(3, plan({ batiments: [hangar('Remise')] }));
    expect(calage().value).toBe(VALEUR_DEUX_POINTS);
    expect(texte(un(AVERTISSEMENT))).toMatch(/arbres.*en double/);
    expect(desactive(poser())).toBe(false);
  });

  it('ferme sans arbre : deux points par défaut comme avant, aucun avertissement', async () => {
    await ouvrir(0, plan());
    expect(calage().value).toBe(VALEUR_DEUX_POINTS);
    expect(un(AVERTISSEMENT)).toBeNull();
    await remplir(calage(), '');
    expect(un(AVERTISSEMENT)).toBeNull();
  });

  it('deux points ou centre de la vue choisis quand même : avertissement ; il part en revenant au calage', async () => {
    await ouvrir(3, plan());
    for (const choix of [VALEUR_DEUX_POINTS, '']) {
      await remplir(calage(), choix);
      expect(un(AVERTISSEMENT), `choix « ${choix} »`).not.toBeNull();
      expect(desactive(poser())).toBe(false);
    }
    await remplir(calage(), 'h');
    expect(un(AVERTISSEMENT)).toBeNull();
  });

  it('un plan sans arbre n’avertit pas', async () => {
    await ouvrir(3, plan({ arbres: [], batiments: [hangar('Remise')] }));
    expect(un(AVERTISSEMENT)).toBeNull();
  });
});

describe('T111 : les plafonds en deux points', () => {
  it('500 écritures : avertissement avant les touchers, refus après, rien au brouillon', async () => {
    await ouvrir(501, plan({ batiments: [hangar('Remise')], arbres: arbres(501) }));
    expect(desactive(poser()), '« Poser » reste possible : ces arbres sont peut-être déjà là').toBe(false);
    expect(un(PLAFOND)).not.toBeNull();
    await deuxTouchers();
    expect(texte(un(TI.refusCalage))).toMatch(/Trop d’écritures/);
    expect(base.lireDirect('SELECT count(*) AS n FROM arbre WHERE ferme_id = ?', [FERME])).toEqual([{ n: 501 }]);
  });

  it('2 000 arbres : avertissement avant les touchers, refus après', async () => {
    await ouvrir(1999, plan({ batiments: [hangar('Remise')] }));
    expect(desactive(poser())).toBe(false);
    expect(un(PLAFOND)).not.toBeNull();
    await deuxTouchers();
    expect(texte(un(TI.refusCalage))).toMatch(/2\s000 arbres/);
  }, 30_000);

  it('ferme sans arbre, plan de 501 arbres : « Poser » reste désactivé, comme avant', async () => {
    await ouvrir(0, plan({ batiments: [], arbres: arbres(501) }));
    expect(desactive(poser())).toBe(true);
    expect(un(PLAFOND)).toBeNull();
  });
});
