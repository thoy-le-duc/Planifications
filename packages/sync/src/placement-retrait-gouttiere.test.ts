/**
 * T97 (décision du chef) — « Vider le plan » retire TOUTES les sortes d'emplacement de la ferme : planche, rang, et gouttière (fraises hors-sol),
 * avec les mêmes règles de rétention. Aujourd'hui la porte ne retire que les planches et les rangs : « Sorte d'emplacement inconnue ».
 * Contrat : `porte.placer([{ sorte: 'emplacement_creation', id, valeurs: { supprime_le } }])` retire une gouttière libre et rend son annulation ;
 * la gouttière occupée (série prévue ou en cours, plantation en place) ou prévue dans une saison pas finie est refusée, comme une planche ; celle
 * d'une autre ferme reste introuvable ; modifier une gouttière (code, mesures, sorte, zone) reste refusé comme pour une planche ; son nombre de places
 * et de pains ne changent jamais (retrait puis rétablissement).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(0x10) as Id<'Utilisateur'>;
const FERME = uuid(0x20) as Id<'Ferme'>;
const AUTRE_FERME = uuid(0x21);
const ZONE = uuid(0x41);
const AUTRE_ZONE = uuid(0x42);
const LIBRE = uuid(0x51);
const OCCUPEE = uuid(0x52);
const PREVUE = uuid(0x53);
const VOISINE = uuid(0x54);
const SAISON_EN_COURS = uuid(0x61);
const SERIE = uuid(0x62);
const INSTANT = new Date('2026-10-30T06:00:00.000Z');
const HORO = '2026-01-01T08:00:00.000Z';

const retirer = (id: string): ChangementPlacement => ({ sorte: 'emplacement_creation', id, valeurs: { supprime_le: INSTANT.toISOString() } });

describe('T97 : la porte retire une gouttière comme une planche', () => {
  let base: BaseMemoire;
  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    base.recevoir(
      `INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'Jardins', 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`,
      [FERME],
    );
    base.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'Voisine', 'Europe/Paris', NULL, NULL, '{"longueur":"m","masse":"kg"}')`, [AUTRE_FERME]);
    base.recevoir(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    for (const [z, f] of [[ZONE, FERME], [AUTRE_ZONE, AUTRE_FERME]] as const) {
      base.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Hors-sol', NULL, 'hors_sol', NULL, NULL, ?, ?, NULL)`, [z, f, HORO, HORO]);
    }
    const gouttiere = (id: string, f: string, zone: string, code: string): void => {
      base.recevoir(
        `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, nombre_pains, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
         VALUES (?, ?, ?, ?, 'gouttiere', 12, NULL, 48, 96, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
        [id, f, zone, code, HORO, HORO],
      );
    };
    gouttiere(LIBRE, FERME, ZONE, 'G1');
    gouttiere(OCCUPEE, FERME, ZONE, 'G2');
    gouttiere(PREVUE, FERME, ZONE, 'G3');
    gouttiere(VOISINE, AUTRE_FERME, AUTRE_ZONE, 'G1');
    base.recevoir(`INSERT INTO saison (id, ferme_id, nom, debut, fin, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Saison', '2026-01-01', '2099-12-31', ?, ?, NULL)`, [SAISON_EN_COURS, FERME, HORO, HORO]);
    base.recevoir(`INSERT INTO serie (id, ferme_id, saison_id, parametres, ancre_type, ancre_date, longueur_m, statut, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, '{}', 'semis', '2026-03-01', 12, 'prevue', ?, ?, NULL)`, [SERIE, FERME, SAISON_EN_COURS, HORO, HORO]);
    base.recevoir(
      `INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 12, '2026-03-01', '2099-07-01', ?, ?, NULL)`,
      [uuid(0x71), FERME, OCCUPEE, SERIE, HORO, HORO],
    );
    base.recevoir(`INSERT INTO assolement (id, ferme_id, saison_id, emplacement_id, nature, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'culture', ?, ?, NULL)`, [uuid(0x72), FERME, SAISON_EN_COURS, PREVUE, HORO, HORO]);
  });
  afterEach(() => {
    base.fermer();
  });
  const placer = (c: readonly ChangementPlacement[]): Promise<readonly ChangementPlacement[]> => creerPorte(base, { utilisateurId: GERANT, fermeId: FERME, maintenant: () => INSTANT }).placer(c);
  const ligne = (id: string): Record<string, unknown> | undefined => base.lireDirect<Record<string, unknown>>('SELECT * FROM emplacement WHERE id = ?', [id])[0];

  it('une gouttière libre se retire : supprime_le posé, sorte, places et pains inchangés', async () => {
    await placer([retirer(LIBRE)]);
    expect(ligne(LIBRE)?.supprime_le).not.toBeNull();
    expect(ligne(LIBRE)).toMatchObject({ sorte: 'gouttiere', code: 'G1', longueur_m: 12, nombre_places: 48, nombre_pains: 96 });
  });

  it('l’annulation rétablit la gouttière : supprime_le remis à null, rien d’autre n’a changé', async () => {
    const annulation = await placer([retirer(LIBRE)]);
    expect(annulation).toHaveLength(1);
    await placer(annulation);
    expect(ligne(LIBRE)?.supprime_le).toBeNull();
    expect(ligne(LIBRE)).toMatchObject({ sorte: 'gouttiere', code: 'G1', zone_id: ZONE, longueur_m: 12, nombre_places: 48, nombre_pains: 96 });
  });

  it('un lot mêlant une gouttière libre et une planche de la même zone passe d’un bloc, et son annulation aussi', async () => {
    base.recevoir(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, nombre_pains, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, 'P1', 'planche', 30, 0.75, NULL, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ?, ?, NULL)`,
      [uuid(0x55), FERME, ZONE, HORO, HORO],
    );
    const annulation = await placer([retirer(uuid(0x55)), retirer(LIBRE)]);
    expect([ligne(uuid(0x55))?.supprime_le, ligne(LIBRE)?.supprime_le].every((v) => v !== null)).toBe(true);
    await placer(annulation);
    expect([ligne(uuid(0x55))?.supprime_le, ligne(LIBRE)?.supprime_le]).toEqual([null, null]);
  });

  it('une gouttière occupée par une série prévue ou en cours est refusée, comme une planche : rien ne change', async () => {
    await expect(placer([retirer(OCCUPEE)])).rejects.toThrow(/occupé/);
    expect(ligne(OCCUPEE)?.supprime_le).toBeNull();
  });

  it('une gouttière prévue dans l’assolement d’une saison pas finie est refusée aussi', async () => {
    await expect(placer([retirer(PREVUE)])).rejects.toThrow(/prévu dans le plan d’une saison/);
    expect(ligne(PREVUE)?.supprime_le).toBeNull();
  });

  it('un lot dont une gouttière est refusée est refusé en entier : la gouttière libre du même lot ne bouge pas', async () => {
    await expect(placer([retirer(LIBRE), retirer(OCCUPEE)])).rejects.toThrow();
    expect(ligne(LIBRE)?.supprime_le).toBeNull();
  });

  it('la gouttière d’une autre ferme reste introuvable : refusé, elle ne change pas', async () => {
    await expect(placer([retirer(VOISINE)])).rejects.toThrow(/introuvable dans cette ferme/);
    expect(ligne(VOISINE)?.supprime_le).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['changer de code', { code: 'G9' }],
    ['changer de longueur', { longueur_m: 20 }],
    ['changer de sorte', { sorte: 'planche' }],
    ['changer de zone', { zone_id: AUTRE_ZONE }],
  ])('modifier une gouttière (%s) reste refusé : la ligne ne bouge pas', async (_cas, valeurs) => {
    await expect(placer([{ sorte: 'emplacement_creation', id: LIBRE, valeurs }])).rejects.toThrow(/déjà enregistrée/);
    expect(ligne(LIBRE)).toMatchObject({ code: 'G1', longueur_m: 12, sorte: 'gouttiere', zone_id: ZONE });
  });
});
