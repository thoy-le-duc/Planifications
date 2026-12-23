// @vitest-environment happy-dom
/**
 * Tests d'acceptation T112b — l'action « Regrouper en un module » dans l'éditeur (docs/backlog/T112b-module-enregistre.md, critères « Serre à
 * légumes regroupée à l'écran », « Annuler remet les bâtiments d'avant » et refus clairs), rendu pour de vrai (happy-dom), base mémoire, vraie
 * porte. Contrat de l'écran : ./test/contrat-module.ts (à lire en premier). Cœur pur : packages/core/src/placement/module.test.ts.
 *
 * Ferme fictive : la serre à légumes de Théophane, trois serres F, M, E de 41,5 × 57,6 m (6 chapelles de 9,6 m), bout à bout, 4,70 m d'écart
 * (F au sud), chacune abritant une zone « Serre F/M/E » dont les six sous-zones F1…F6, M1…M6, E1…E6 portent chacune une planche (18 planches).
 * Les noms E passent avant F dans l'ordre des noms : c'est ce que le regroupement doit empêcher de mélanger.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { aBouton, attendre, bouton, champ, desactive, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { TESTID_PLACEMENT as T, type ModuleEditeur, type ProprietesEditeurPlacement } from './test/contrat.ts';
import { BOUTONS_SERRE as B } from './test/contrat-serre.ts';
import { BOUTONS_MODULE as BM, TESTID_MODULE as TM } from './test/contrat-module.ts';
import { deverrouiller } from './test/deverrouiller.ts';
import { ecrireFermePlacement, FERME, UTILISATEUR } from './test/ferme-placement.ts';

const CHEMIN = './index.ts';
const MAINTENANT = new Date('2026-12-19T08:00:00.000Z');
const HORO = "'2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL";

let m: ModuleEditeur;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ CHEMIN)) as ModuleEditeur;
});

type Ligne = Readonly<Record<string, string | number | null>>;
const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4${n.toString(16).padStart(5, '0')}`;
const LETTRES = ['F', 'M', 'E'] as const;
const batId = (l: string): string => uuid(0x100 + LETTRES.indexOf(l as 'F'));
const zoneAbritante = (l: string): string => uuid(0x200 + LETTRES.indexOf(l as 'F'));
const sousZone = (l: string, c: number): string => uuid(0x300 + LETTRES.indexOf(l as 'F') * 10 + c);
const planche = (l: string, c: number): string => uuid(0x400 + LETTRES.indexOf(l as 'F') * 10 + c);
const Z_AUTRE = uuid(0x500);
const B_AUTRE = uuid(0x501);

let conteneur: HTMLDivElement;
let racine: Root;
let base: BaseMemoire | null = null;
let placements: (readonly ChangementPlacement[])[] = [];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  placements = [];
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  base?.fermer();
  base = null;
});

const un = (testid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
const tous = (testid: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const lignes = (sql: string, p: readonly unknown[] = []): Ligne[] => base?.lireDirect<Ligne>(sql, p) ?? [];
const compte = (sql: string, p: readonly unknown[] = []): number => Number(lignes(sql, p)[0]?.n ?? -1);

function semer(b: BaseMemoire, options: { orientationDeM?: number; plancheSurAbritante?: boolean; serreDeTravers?: boolean; etatAbriSurAbritante?: boolean } = {}): void {
  const r = (sql: string, p: readonly unknown[]): boolean => {
    b.recevoir(sql, p);
    return true;
  };
  const zone = (id: string, nom: string, parente: string | null) =>
    r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'serre', NULL, NULL, NULL, ${HORO})`, [id, FERME, nom, parente]);
  const batiment = (id: string, nom: string, y: number, zoneId: string, orientation = 0) =>
    r(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, nb_chapelles, nb_troncons, largeur_allee_m, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, 'serre_chapelle', 41.5, 57.6, 6, 100, ?, ?, ?, 6, 1, NULL, ${HORO})`,
      [id, FERME, nom, y, orientation, zoneId],
    );
  const emplacement = (id: string, zoneId: string, code: string) =>
    r(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, 'planche', 38, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ${HORO})`,
      [id, FERME, zoneId, code],
    );
  LETTRES.forEach((l, t) => {
    zone(zoneAbritante(l), `Serre ${l}`, null);
    batiment(batId(l), `Serre ${l}`, t * (41.5 + 4.7), zoneAbritante(l));
    for (let c = 1; c <= 6; c++) {
      zone(sousZone(l, c), `${l}${String(c)}`, zoneAbritante(l));
      emplacement(planche(l, c), sousZone(l, c), `${l}${String(c)}-1`);
    }
  });
  if (options.plancheSurAbritante === true) emplacement(uuid(0x450), zoneAbritante('M'), 'M-vrac');
  // T112c : un historique d'état d'abri (ouvrants) de la serre M, que le regroupement laisserait sur une zone retirée.
  if (options.etatAbriSurAbritante === true) {
    r(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, note, photos, remplace_sorte, remplace_evenement_id, detail, cree_le, origine_id)
       VALUES (?, ?, 'etat_abri', '2026-10-22', '2026-10-22T06:00:00.000Z', ?, 'tap', NULL, NULL, '[]', NULL, '[]', NULL, NULL, ?, '2026-10-22T06:00:00.000Z', NULL)`,
      [uuid(0x460), FERME, UTILISATEUR, JSON.stringify({ zoneId: zoneAbritante('M'), equipement: 'ouvrants_lateraux', actif: true })],
    );
  }
  if (options.serreDeTravers === true) {
    zone(Z_AUTRE, 'Serre de travers', null);
    batiment(B_AUTRE, 'Serre de travers', 200, Z_AUTRE, 90);
  }
}

/** T127 relecture : tant qu'elle n'est pas tenue, la base « travaille » (une grande ferme met plusieurs secondes). */
let retenue: Promise<void> | undefined;
function retenir(): () => Promise<void> {
  let lacher = (): void => undefined;
  retenue = new Promise((r) => {
    lacher = r;
  });
  return async () => {
    retenue = undefined;
    await act(async () => {
      lacher();
      await Promise.resolve();
    });
  };
}

async function ouvrir(options: Parameters<typeof semer>[1] = {}, role?: 'equipier'): Promise<BaseMemoire> {
  const b = creerBaseMemoire(SCHEMA_LOCAL);
  base = b;
  await ecrireFermePlacement(b, { origine: true, ...(role === undefined ? {} : { role }) });
  semer(b, options);
  const reelle = creerPorte(b, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => MAINTENANT });
  const porte: PorteDonnees = {
    ...reelle,
    placer: async (changements) => {
      placements.push(structuredClone(changements));
      await retenue;
      return reelle.placer(changements);
    },
  };
  const proprietes: ProprietesEditeurPlacement = { porte, fermeId: FERME, utilisateurId: UTILISATEUR, surFermer: () => undefined, ordinateur: true, enLigne: true };
  await act(async () => {
    racine.render(createElement(m.EditeurPlacement, proprietes));
    await Promise.resolve();
  });
  await attendre(() => (un(T.editeur)?.getAttribute('data-mode') ?? '') !== '', 'éditeur affiché');
  await deverrouiller();
  return b;
}

async function ouvrirLaFiche(): Promise<void> {
  if (!aBouton(BM.regrouper)) await toucher(bouton(B.ajouter));
  await toucher(bouton(BM.regrouper));
  await attendre(() => un(TM.fiche) !== null, 'fiche « Regrouper en un module »');
}
const fiche = (): HTMLElement => {
  const f = un(TM.fiche);
  if (f === null) throw new Error('fiche « Regrouper en un module » absente');
  return f;
};
async function cocher(...ids: string[]): Promise<void> {
  for (const id of ids) {
    const c = tous(TM.choix).find((e) => e.getAttribute('data-id') === id);
    expect(c, `case à cocher du bâtiment ${id}`).toBeDefined();
    if (c !== undefined) await toucher(c);
  }
}
const lesTrois = (): string[] => LETTRES.map(batId);

describe('T112b : le bouton « Regrouper en un module »', () => {
  it('plan déverrouillé, gérant : présent ; la fiche liste une case par serre', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    expect(tous(TM.choix).map((e) => e.getAttribute('data-id')).sort()).toEqual(lesTrois().sort());
  });

  it('plan verrouillé, ou équipier : ni « Regrouper en un module » ni « Ajouter »', async () => {
    await ouvrir({}, 'equipier');
    expect(aBouton(BM.regrouper)).toBe(false);
    expect(aBouton(B.ajouter)).toBe(false);
  });
});

describe('T112b : aperçu avant d’enregistrer', () => {
  it('F, M, E cochées : l’aperçu dit « 3 serres regroupées : 6 chapelles × 3 tronçons, 18 zones », rien n’est écrit', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await attendre(() => un(TM.apercu) !== null, 'aperçu');
    expect(texte(un(TM.apercu))).toMatch(/3 serres regroupées : 6 chapelles × 3 tronçons, 18 zones/);
    expect(un(TM.refus)).toBeNull();
    expect(placements).toEqual([]);
    expect(compte(`SELECT count(*) AS n FROM batiment WHERE id IN (${lesTrois().map(() => '?').join(',')}) AND supprime_le IS NULL`, lesTrois())).toBe(3);
  });

  it('« Annuler » dans la fiche : elle se ferme, rien n’est écrit, rien n’est changé', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await toucher(bouton(BM.annuler, fiche()));
    expect(un(TM.fiche)).toBeNull();
    expect(placements).toEqual([]);
  });
});

describe('T112b : « Regrouper » écrit un module, annulable', () => {
  async function regrouper(nom = 'Serre à légumes'): Promise<void> {
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await remplir(champ(/nom/i, fiche()), nom);
    await attendre(() => !desactive(bouton(BM.confirmer, fiche())), '« Regrouper » activé');
    await toucher(bouton(BM.confirmer, fiche()));
    await attendre(() => placements.length === 1 && compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre à légumes' AND supprime_le IS NULL") === 1, 'module écrit');
  }

  it('un seul porte.placer ; un module de 6 chapelles × 3 tronçons, allée de 4,70 m, 133,9 × 57,6 m ; les trois serres retirées', async () => {
    await ouvrir();
    await regrouper();
    expect(placements).toHaveLength(1);
    expect(un(TM.fiche)).toBeNull();
    const module = lignes("SELECT * FROM batiment WHERE nom = 'Serre à légumes' AND supprime_le IS NULL")[0];
    expect(module).toMatchObject({ type: 'serre_chapelle', nb_chapelles: 6, nb_troncons: 3, orientation_deg: 0, hauteur_m: 6 });
    expect(Number(module?.longueur_m)).toBeCloseTo(133.9, 3);
    expect(Number(module?.largeur_m)).toBeCloseTo(57.6, 3);
    expect(Number(module?.largeur_allee_m)).toBeCloseTo(4.7, 3);
    expect(compte(`SELECT count(*) AS n FROM batiment WHERE id IN (${lesTrois().map(() => '?').join(',')}) AND supprime_le IS NULL`, lesTrois())).toBe(0);
  });

  it('18 zones gardées avec leur id, leur nom, leurs planches : F au tronçon 1, M au 2, E au 3, chacune sur sa chapelle, sous la zone du module', async () => {
    await ouvrir();
    await regrouper();
    const zoneModule = String(lignes("SELECT zone_id FROM batiment WHERE nom = 'Serre à légumes' AND supprime_le IS NULL")[0]?.zone_id);
    LETTRES.forEach((l, t) => {
      for (let c = 1; c <= 6; c++) {
        expect(lignes('SELECT * FROM zone WHERE id = ?', [sousZone(l, c)])[0], `${l}${String(c)}`).toMatchObject({
          nom: `${l}${String(c)}`,
          zone_parente_id: zoneModule,
          chapelle_debut: c,
          chapelle_fin: c,
          troncon: t + 1,
          supprime_le: null,
        });
      }
    });
    expect(compte('SELECT count(*) AS n FROM zone WHERE zone_parente_id = ? AND supprime_le IS NULL', [zoneModule])).toBe(18);
  });

  it('aucune planche orpheline : les 18 planches gardent leur zone (vivante) ; les zones « Serre F/M/E » sont retirées', async () => {
    await ouvrir();
    await regrouper();
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code LIKE '%-1' AND supprime_le IS NULL AND zone_id IN (SELECT id FROM zone WHERE supprime_le IS NULL)")).toBe(18);
    for (const l of LETTRES) expect(lignes('SELECT supprime_le FROM zone WHERE id = ?', [zoneAbritante(l)])[0]?.supprime_le).not.toBeNull();
  });

  it('l’éditeur dessine le module : 18 cases pleines, F (tronçon 1) avant E (tronçon 3)', async () => {
    await ouvrir();
    await regrouper();
    const pleines = tous('case-serre').filter((c) => c.getAttribute('data-vide') !== 'true');
    expect(pleines).toHaveLength(18);
    const f1 = pleines.find((c) => c.getAttribute('data-id') === sousZone('F', 1));
    const e6 = pleines.find((c) => c.getAttribute('data-id') === sousZone('E', 6));
    expect([f1?.getAttribute('data-chapelle'), f1?.getAttribute('data-troncon')]).toEqual(['1', '1']);
    expect([e6?.getAttribute('data-chapelle'), e6?.getAttribute('data-troncon')]).toEqual(['6', '3']);
  });

  it('« Annuler » remet les trois serres, les zones sous leur ancienne parente, sans chapelles, et retire le module (second appel)', async () => {
    await ouvrir();
    await regrouper();
    await attendre(() => un(T.annuler) !== null, '« Annuler » après l’enregistrement');
    const a = un(T.annuler);
    if (a !== null) await toucher(a);
    await attendre(() => placements.length === 2, 'annulation envoyée');
    await attendre(() => compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre à légumes' AND supprime_le IS NULL") === 0, 'module retiré');
    expect(compte(`SELECT count(*) AS n FROM batiment WHERE id IN (${lesTrois().map(() => '?').join(',')}) AND supprime_le IS NULL`, lesTrois())).toBe(3);
    LETTRES.forEach((l) => {
      expect(lignes('SELECT * FROM zone WHERE id = ?', [sousZone(l, 3)])[0]).toMatchObject({ zone_parente_id: zoneAbritante(l), chapelle_debut: null, chapelle_fin: null, troncon: null, supprime_le: null });
      expect(lignes('SELECT supprime_le FROM zone WHERE id = ?', [zoneAbritante(l)])[0]?.supprime_le).toBeNull();
    });
    expect(compte("SELECT count(*) AS n FROM emplacement WHERE code LIKE '%-1' AND supprime_le IS NULL")).toBe(18);
  });
});

describe('T112b : refus clairs, rien n’est écrit', () => {
  it('une serre tournée de 90° : le refus parle de l’orientation, « Regrouper » est désactivé', async () => {
    await ouvrir({ serreDeTravers: true });
    await ouvrirLaFiche();
    await cocher(batId('F'), B_AUTRE);
    await attendre(() => un(TM.refus) !== null, 'refus');
    expect(texte(un(TM.refus))).toMatch(/orientation|tournée|cap/i);
    expect(desactive(bouton(BM.confirmer, fiche()))).toBe(true);
    expect(placements).toEqual([]);
  });

  it('une zone « Serre M » qui porte encore une planche : le refus parle de planche, rien n’est retiré (jamais de planche sans zone)', async () => {
    await ouvrir({ plancheSurAbritante: true });
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await attendre(() => un(TM.refus) !== null, 'refus');
    expect(texte(un(TM.refus))).toMatch(/planche/i);
    expect(desactive(bouton(BM.confirmer, fiche()))).toBe(true);
    expect(placements).toEqual([]);
    expect(lignes('SELECT supprime_le FROM zone WHERE id = ?', [zoneAbritante('M')])[0]?.supprime_le).toBeNull();
  });

  it('une seule serre cochée : pas de regroupement possible, « Regrouper » désactivé', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await cocher(batId('F'));
    expect(desactive(bouton(BM.confirmer, fiche()))).toBe(true);
    expect(placements).toEqual([]);
  });
});

describe('T112c : un historique d’état d’abri retient le regroupement', () => {
  it('« Serre M » a des ouvrants ouverts au journal : le refus parle de l’état d’abri, « Regrouper » est désactivé, rien n’est retiré ni écrit', async () => {
    await ouvrir({ etatAbriSurAbritante: true });
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await attendre(() => un(TM.refus) !== null, 'refus');
    expect(texte(un(TM.refus))).toMatch(/état d’abri|historique/i);
    expect(desactive(bouton(BM.confirmer, fiche()))).toBe(true);
    expect(placements).toEqual([]);
    expect(lignes('SELECT supprime_le FROM zone WHERE id = ?', [zoneAbritante('M')])[0]?.supprime_le).toBeNull();
  });

  it('sans historique d’état d’abri, le même choix n’est pas refusé (comportement de T112b)', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await attendre(() => un(TM.apercu) !== null, 'aperçu');
    expect(un(TM.refus)).toBeNull();
  });
});

describe('T127 relecture : on voit que l’appli travaille', () => {
  it('« Regroupement en cours… » puis « Annulation en cours… » dès l’appui, boutons inactifs, puis plus rien', async () => {
    await ouvrir();
    await ouvrirLaFiche();
    await cocher(...lesTrois());
    await remplir(champ(/nom/i, fiche()), 'Serre à légumes');
    await attendre(() => !desactive(bouton(BM.confirmer, fiche())), '« Regrouper » activé');
    let lacher = retenir();
    await toucher(bouton(BM.confirmer, fiche()));
    expect(document.body.textContent).toContain('Regroupement en cours…');
    expect([...document.querySelectorAll('button')].filter((b) => /Regrouper|Regroupement/.test(b.textContent) && !b.disabled)).toEqual([]);
    await lacher();
    await attendre(() => un(T.annuler) !== null, '« Annuler l’enregistrement »');
    expect(document.body.textContent).not.toContain('en cours…');
    expect(un(TM.fiche)).toBeNull();

    lacher = retenir();
    const annuler = un(T.annuler);
    if (annuler !== null) await toucher(annuler);
    expect(document.body.textContent).toContain('Annulation en cours…');
    expect([...document.querySelectorAll('button')].filter((b) => /Annuler l’enregistrement|Annulation/.test(b.textContent) && !b.disabled)).toEqual([]);
    await lacher();
    await attendre(() => compte("SELECT count(*) AS n FROM batiment WHERE nom = 'Serre à légumes' AND supprime_le IS NULL") === 0, 'module retiré');
    await attendre(() => !document.body.textContent.includes('Annulation en cours…'), 'message parti');
  });
});
