// @vitest-environment happy-dom
/**
 * Tests d'acceptation T103 — « la ferme vit », composant des vannes (plan3d/Vannes3d.tsx) : un apport de 8 h à 9 h
 * rend la vanne « en cours » à 8 h 30 (repère allumé, planches teintées, phrase dans la fiche), pas à 9 h 30 ;
 * sans apport saisi, rien n'est inventé. L'heure affichée (T100) arrive par la propriété `instant`.
 */
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type BaseLocale, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, nomAccessible, texte, toucher } from '../itineraires/test/outils.ts';
import { ecrireFermeVannes, FERME, P3, P4, P5, PC1, PC2, UTILISATEUR, VANNE_12, VANNE_13 } from '../parcellaire/test/ferme-vannes.ts';
import { appliquerFiltres, FILTRES_TOUT, type Scene, type VolumeScene } from './scene.ts';
import { CHEMIN_COMPOSANT_VANNES_3D, TESTID_VANNES_3D as T, type EtatVannes3d, type ModuleComposantVannes3d } from './test/contrat-vannes.ts';

const A_8H30 = Date.UTC(2026, 9, 19, 8, 30);
const A_9H30 = Date.UTC(2026, 9, 19, 9, 30);

const AUJOURDHUI = '2026-10-19';
const MAINTENANT = new Date('2026-10-19T07:00:00.000Z');

let m: ModuleComposantVannes3d;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN_COMPOSANT_VANNES_3D)) as ModuleComposantVannes3d;
});

const vol = (id: string, code: string, x: number): VolumeScene => ({ id, code, zoneId: 'z', x, z: 0, longueur: 30, largeur: 0.8, hauteur: 0.3, angle: 0, placee: true, couleur: '#336633', cleFamille: null, culture: 'Fraise', occupationId: null });
const VOLUMES: readonly VolumeScene[] = [vol(P3, 'P3', 0), vol(P4, 'P4', 2), vol(P5, 'P5', 4), vol(PC1, 'PC-01', 40), vol(PC2, 'PC-02', 42)];
const SCENE: Scene = { semaine: 0, libelleSemaine: 'S43', socles: [], batiments: [], volumes: VOLUMES };

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;
let etats: EtatVannes3d[];
let espionFetch: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  etats = [];
  espionFetch = vi.fn(() => Promise.reject(new Error('hors ligne')));
  vi.stubGlobal('fetch', espionFetch);
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeVannes(base, { vannes: true });
  // V12 irriguée hier, V13 il y a une semaine.
  const irrigation = (id: string, vanne: string, date: string, horodatage: string) => {
    base.recevoir(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, note, photos, remplace_sorte, remplace_evenement_id, detail, cree_le, origine_id)
       VALUES (?, ?, 'irrigation', ?, ?, ?, 'tap', NULL, NULL, '[]', NULL, '[]', NULL, NULL, ?, ?, NULL)`,
      [id, FERME, date, horodatage, UTILISATEUR, JSON.stringify({ secteurIrrigationId: vanne, dureeMinutes: 20 }), horodatage],
    );
  };
  irrigation('0192f0c1-5757-7000-8000-0000000000e1', VANNE_12, '2026-10-18', '2026-10-18T05:00:00.000Z');
  irrigation('0192f0c1-5757-7000-8000-0000000000e2', VANNE_13, '2026-10-12', '2026-10-12T05:00:00.000Z');
  // Apport de 8 h à 9 h (UTC) sur V12, le jour affiché.
  base.recevoir(
    `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, note, photos, remplace_sorte, remplace_evenement_id, detail, cree_le, origine_id)
     VALUES (?, ?, 'irrigation', ?, ?, ?, 'tap', NULL, NULL, '[]', NULL, '[]', NULL, NULL, ?, ?, NULL)`,
    ['0192f0c1-5757-7000-8000-0000000000e3', FERME, AUJOURDHUI, '2026-10-19T08:00:00.000Z', UTILISATEUR, JSON.stringify({ secteurIrrigationId: VANNE_12, dureeMinutes: 60 }), '2026-10-19T08:00:00.000Z'],
  );
  const compteuse: BaseLocale = {
    getAll: (sql, p) => base.getAll(sql, p),
    execute: (sql, p) => base.execute(sql, p),
    writeTransaction: (fn) => base.writeTransaction(fn),
    onChange: (g, o) => base.onChange(g, o),
  };
  porte = creerPorte(compteuse, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  vi.unstubAllGlobals();
  base.fermer();
});

async function rendre(instant: number): Promise<void> {
  const couche = createRef<HTMLDivElement>();
  await act(async () => {
    racine.render(
      createElement(m.Vannes3d, {
        porte,
        fermeId: FERME,
        volumes: VOLUMES,
        couche,
        surEtat: (e: EtatVannes3d) => {
          etats.push(e);
        },
        aujourdhui: () => AUJOURDHUI,
        maintenant: () => MAINTENANT,
        instant,
      }),
    );
    await Promise.resolve();
  });
  await attendre(() => reperes().length > 0, 'repères affichés');
  expect(couche.current?.dataset.testid).toBe(T.couche);
}

const reperes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${T.repere}"]`)];
const repere = (vanne: string): HTMLElement => {
  const r = reperes().find((x) => x.dataset.vanne === vanne);
  if (r === undefined) throw new Error(`repère ${vanne} absent`);
  return r;
};
const dernier = (): EtatVannes3d => {
  const e = etats.at(-1);
  if (e === undefined) throw new Error('surEtat jamais appelé');
  return e;
};

const enCours = (r: HTMLElement): string | null => r.getAttribute('data-en-cours');
const teintes = (e: EtatVannes3d): Record<string, string> => Object.fromEntries(e.colorer({ ...appliquerFiltres(SCENE, FILTRES_TOUT) }).volumes.map((v) => [v.id, v.couleur]));

describe('T103 : vanne en cours', () => {
  it('à 8 h 30, V12 est en cours : repère allumé, V13 non ; ses planches P3 et P4 prennent la teinte d’eau, les autres gardent leur couleur', async () => {
    await rendre(A_8H30);
    expect(enCours(repere(VANNE_12))).toBe('oui');
    expect(enCours(repere(VANNE_13))).toBe('non');
    expect([...dernier().enCours]).toEqual([VANNE_12]);
    const c = teintes(dernier());
    expect(c[P3]).not.toBe('#336633');
    expect(c[P3]).toBe(c[P4]);
    expect(c[P5]).toBe('#336633');
    expect(c[PC1]).toBe('#336633');
    expect(dernier().colorer(appliquerFiltres(SCENE, FILTRES_TOUT)).volumes.every((v) => !v.estompe)).toBe(true);
  });

  it('à 9 h 30, plus aucune vanne en cours : repères éteints, planches inchangées', async () => {
    await rendre(A_9H30);
    expect(enCours(repere(VANNE_12))).toBe('non');
    expect(dernier().enCours.size).toBe(0);
    expect(Object.values(teintes(dernier())).every((x) => x === '#336633')).toBe(true);
  });

  it('la fiche de V12 le dit en toutes lettres (pas seulement une couleur) à 8 h 30, et pas à 9 h 30', async () => {
    await rendre(A_8H30);
    await toucher(repere(VANNE_12));
    const fiche = document.querySelector<HTMLElement>(`[data-testid="${T.fiche}"]`);
    expect(texte(fiche)).toContain('arrose en ce moment, jusqu’à 11 h');
    expect(nomAccessible(repere(VANNE_12))).toBe('Vanne V12, en cours d’arrosage');
  });

  it('à 9 h 30, la fiche de V12 ne parle pas d’arrosage en cours', async () => {
    await rendre(A_9H30);
    await toucher(repere(VANNE_12));
    expect(texte(document.querySelector<HTMLElement>(`[data-testid="${T.fiche}"]`))).not.toContain('en ce moment');
    expect(nomAccessible(repere(VANNE_12))).toBe('Vanne V12');
  });
});
