/**
 * Tests d'acceptation T112c — suites des relectures de T112b, côté téléphone (`porte.placer`, SQLite en mémoire, sans réseau). Ticket :
 * docs/backlog/T112c-module-suites.md. Côté serveur, mêmes règles : apps/api/src/sync/module-suites.integration.test.ts (le contrat complet
 * y est écrit en tête). Le téléphone rejoue les refus du serveur, mêmes raisons, en français, et n'écrit rien (tout ou rien).
 *
 * - Constat 1 : un changement de bâtiment (`sorte: 'batiment'`) est refusé s'il laisse une zone fille vivante hors grille : réduire
 *   nb_chapelles ou nb_troncons, retirer le bâtiment, le détacher de sa zone ou l'abriter sous une autre. Message : « chapelle » ou
 *   « tronçon » et le nom de la zone. Une fille sans chapelles, supprimée, ou déplacée plus haut dans le même appel : rien n'est retenu.
 * - Constat 2 : deux zones vivantes d'une même parente ne se chevauchent pas (mêmes tronçons, nul = 1, chapelles qui se recouvrent) :
 *   message « chevauche » et le nom de l'autre zone. (Le rétablissement par un équipier : le téléphone refuse déjà tout équipier, voir 4.)
 * - Constat 3 : retirer une zone dont un événement `etat_abri` DE LA FERME (detail.zoneId, annulations comprises) est dans le journal est
 *   refusé : message « état d’abri ». Un événement d'une autre ferme, ou d'une autre zone, ne retient rien.
 * - Constat 4 (figé) : le téléphone réserve tout changement de parente au gérant (`placer` refuse un équipier, même pour une zone sans
 *   chapelles), alors que le serveur l'accepte (T10s) : question ouverte à Théophane. Ce test fige l'écart.
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

type Changement = ChangementPlacement;
type Valeurs = Record<string, unknown>;
const zone = (id: string, valeurs: Valeurs): Changement => ({ sorte: 'zone_creation', id, valeurs }) as unknown as Changement;
const batiment = (id: string, valeurs: Valeurs): Changement => ({ sorte: 'batiment', id, valeurs }) as unknown as Changement;

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c6${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(0x10) as Id<'Utilisateur'>;
const EQUIPIER = uuid(0x11) as Id<'Utilisateur'>;
const FERME = uuid(0x20) as Id<'Ferme'>;
const VOISINE = uuid(0x21);
const GRANDE = uuid(0x40); // zone abritée par la grande serre : 13 chapelles × 1 tronçon
const LEGUMES = uuid(0x41); // zone abritée par la serre à légumes : 6 chapelles × 3 tronçons
const AUTRE = uuid(0x42); // zone libre
const ASPERGES = uuid(0x44); // « Asperges 1 », chapelles 4 à 7 de la grande serre
const PIVOINES = uuid(0x45); // « Pivoines », chapelles 1 à 2 de la grande serre
const E3 = uuid(0x46); // « E3 », chapelle 3, tronçon 3 de la serre à légumes
const ANCIENNE = uuid(0x47); // zone d'une ancienne serre, avec un historique d'état d'abri
const LIBRE = uuid(0x48); // zone sans historique
const BAT_GRANDE = uuid(0x50);
const BAT_LEGUMES = uuid(0x51);
const INSTANT = new Date('2026-12-20T06:00:00.000Z');
const ORIGINE = { latitude: 44, longitude: 1.5 };
const HORO = `'2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL`;
const retrait = { supprime_le: INSTANT.toISOString() };

interface LigneZone {
  zone_parente_id: string | null;
  chapelle_debut: number | null;
  chapelle_fin: number | null;
  troncon: number | null;
  nom: string;
  supprime_le: string | null;
}
interface LigneBatiment {
  zone_id: string | null;
  nb_chapelles: number | null;
  nb_troncons: number | null;
  supprime_le: string | null;
}

describe('T112c : suites de T112b côté téléphone', () => {
  let base: BaseMemoire;

  const r = (sql: string, p: readonly unknown[]): void => {
    base.recevoir(sql, p);
  };
  const zoneEn = (id: string, ferme: string, nom: string, parente: string | null, debut: number | null = null, fin: number | null = null, troncon: number | null = null): void => {
    r(
      `INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, chapelle_debut, chapelle_fin, troncon, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, ?, 'serre', NULL, NULL, NULL, ?, ?, ?, ${HORO})`,
      [id, ferme, nom, parente, debut, fin, troncon],
    );
  };
  const etatAbri = (id: string, ferme: string, zoneId: string, annulation: string | null = null): void => {
    r(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, note, photos, remplace_sorte, remplace_evenement_id, detail, cree_le, origine_id)
       VALUES (?, ?, 'etat_abri', '2026-10-22', '2026-10-22T06:00:00.000Z', ?, 'tap', NULL, NULL, '[]', NULL, '[]', ?, ?, ?, '2026-10-22T06:00:00.000Z', NULL)`,
      [id, ferme, GERANT, annulation === null ? null : 'annulation', annulation, JSON.stringify({ zoneId, equipement: 'ouvrants_lateraux', actif: true })],
    );
  };

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    for (const [f, nom] of [[FERME, 'Jardins de Garonne'], [VOISINE, 'Ferme voisine']] as const) {
      r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, ?, '{"longueur":"m","masse":"kg"}')`, [f, nom, JSON.stringify(ORIGINE)]);
    }
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m2', ?, ?, 'equipier', 'accepte', NULL)`, [EQUIPIER, FERME]);
    zoneEn(GRANDE, FERME, 'Grande serre', null);
    zoneEn(LEGUMES, FERME, 'Serre à légumes', null);
    zoneEn(AUTRE, FERME, 'Autre zone', null);
    zoneEn(ASPERGES, FERME, 'Asperges 1', GRANDE, 4, 7);
    zoneEn(PIVOINES, FERME, 'Pivoines', GRANDE, 1, 2);
    zoneEn(E3, FERME, 'E3', LEGUMES, 3, 3, 3);
    zoneEn(ANCIENNE, FERME, 'Serre F', null);
    zoneEn(LIBRE, FERME, 'Serre sans journal', null);
    const bat = (id: string, nom: string, longueur: number, largeur: number, zoneId: string, grille: readonly [number, number, number | null]): void => {
      r(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, supprime_le, nb_chapelles, nb_troncons, largeur_allee_m)
         VALUES (?, ?, ?, 'serre_chapelle', ?, ?, 6, 50, 30, 0, ?, NULL, ?, ?, ?)`,
        [id, FERME, nom, longueur, largeur, zoneId, ...grille],
      );
    };
    bat(BAT_GRANDE, 'Grande serre', 40, 124.8, GRANDE, [13, 1, null]);
    bat(BAT_LEGUMES, 'Serre à légumes', 133.9, 57.6, LEGUMES, [6, 3, 4.7]);
    etatAbri(uuid(0x70), FERME, ANCIENNE);
  });

  afterEach(() => {
    base.fermer();
  });

  function placer(changements: readonly Changement[], utilisateurId: Id<'Utilisateur'> = GERANT): Promise<readonly Changement[]> {
    return creerPorte(base, { utilisateurId, fermeId: FERME, maintenant: () => INSTANT }).placer(changements);
  }
  const ligne = (id: string): LigneZone | undefined => base.lireDirect<LigneZone>('SELECT * FROM zone WHERE id = ?', [id])[0];
  const bat = (id: string): LigneBatiment | undefined => base.lireDirect<LigneBatiment>('SELECT * FROM batiment WHERE id = ?', [id])[0];

  describe('constat 1 : la grille d’un module occupé ne se réduit pas sous ses zones', () => {
    it('13 chapelles → 6 alors qu’« Asperges 1 » est sur les chapelles 4 à 7 : refusé, message qui dit « chapelle » et nomme la zone, rien n’est écrit', async () => {
      await expect(placer([batiment(BAT_GRANDE, { nb_chapelles: 6 })])).rejects.toThrow(/chapelle.*Asperges 1|Asperges 1.*chapelle/is);
      expect(bat(BAT_GRANDE)?.nb_chapelles).toBe(13);
    });

    it('jusqu’à la borne exacte (7 chapelles) : accepté', async () => {
      await placer([batiment(BAT_GRANDE, { nb_chapelles: 7 })]);
      expect(bat(BAT_GRANDE)?.nb_chapelles).toBe(7);
    });

    it('6 × 3 → 2 tronçons alors qu’« E3 » est au tronçon 3 : refusé, « tronçon » et « E3 »', async () => {
      await expect(placer([batiment(BAT_LEGUMES, { nb_troncons: 2 })])).rejects.toThrow(/tronçon.*E3|E3.*tronçon/is);
      expect(bat(BAT_LEGUMES)?.nb_troncons).toBe(3);
    });

    it('réduire à 1 tronçon quand la seule zone placée n’a pas de tronçon : accepté (nul = 1)', async () => {
      r('UPDATE zone SET troncon = NULL, chapelle_debut = 1, chapelle_fin = 1 WHERE id = ?', [E3]);
      await placer([batiment(BAT_LEGUMES, { nb_troncons: 1, largeur_allee_m: null })]);
      expect(bat(BAT_LEGUMES)?.nb_troncons).toBe(1);
    });

    it('zones filles sans chapelles (d’avant la mise à jour) : la grille se réduit', async () => {
      r('UPDATE zone SET chapelle_debut = NULL, chapelle_fin = NULL WHERE zone_parente_id = ?', [GRANDE]);
      await placer([batiment(BAT_GRANDE, { nb_chapelles: 2 })]);
    });

    it('une fille supprimée ne retient rien', async () => {
      r(`UPDATE zone SET supprime_le = '2026-02-01T00:00:00.000Z' WHERE id IN (?, ?)`, [ASPERGES, PIVOINES]);
      await placer([batiment(BAT_GRANDE, { nb_chapelles: 3 })]);
    });

    it('filles replacées plus haut dans le même appel : la réduction qui suit est acceptée', async () => {
      await placer([zone(ASPERGES, { chapelle_debut: 1, chapelle_fin: 1 }), zone(PIVOINES, { chapelle_debut: 2, chapelle_fin: 2 }), batiment(BAT_GRANDE, { nb_chapelles: 2 })]);
      expect(bat(BAT_GRANDE)?.nb_chapelles).toBe(2);
    });

    it('retirer le bâtiment d’un module occupé : refusé, appel entier refusé, la zone voisine d’avant l’appel n’est pas touchée', async () => {
      await expect(placer([zone(LIBRE, retrait), batiment(BAT_GRANDE, retrait)])).rejects.toThrow(/chapelle/i);
      expect(bat(BAT_GRANDE)?.supprime_le).toBeNull();
      expect(ligne(LIBRE)?.supprime_le).toBeNull();
    });

    it('retirer le bâtiment quand les filles sont d’abord sorties du module : accepté', async () => {
      await placer([
        zone(ASPERGES, { zone_parente_id: null, chapelle_debut: null, chapelle_fin: null }),
        zone(PIVOINES, { zone_parente_id: null, chapelle_debut: null, chapelle_fin: null }),
        batiment(BAT_GRANDE, retrait),
      ]);
      expect(bat(BAT_GRANDE)?.supprime_le).not.toBeNull();
    });

    it('détacher le bâtiment de sa zone, ou l’abriter sous une autre : refusé', async () => {
      await expect(placer([batiment(BAT_GRANDE, { zone_id: null })])).rejects.toThrow(/chapelle/i);
      await expect(placer([batiment(BAT_GRANDE, { zone_id: AUTRE })])).rejects.toThrow(/chapelle/i);
      expect(bat(BAT_GRANDE)?.zone_id).toBe(GRANDE);
    });

    it('un module aux filles de l’AUTRE ferme n’est pas retenu par elles : la porte ne regarde que sa ferme', async () => {
      zoneEn(uuid(0x80), VOISINE, 'Zone voisine', GRANDE, 9, 12);
      // Sa parente est d'une autre ferme : jamais lue par cette porte ; la réduction reste décidée par les filles de SA ferme (7 → 7 ok).
      await placer([batiment(BAT_GRANDE, { nb_chapelles: 7 })]);
    });
  });

  describe('constat 2 : deux zones d’un même module ne se chevauchent pas', () => {
    it('une zone sur les chapelles 6 à 9, « Asperges 1 » tient 4 à 7 : refusé, « chevauche » et « Asperges 1 », rien n’est écrit', async () => {
      const neuve = uuid(0x90);
      await expect(placer([zone(neuve, { nom: 'Pivoines 2', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 6, chapelle_fin: 9 })])).rejects.toThrow(/chevauche.*Asperges 1/is);
      expect(ligne(neuve)).toBeUndefined();
    });

    it('cases voisines acceptées (8 à 10), une seule chapelle commune refusée (7 à 8)', async () => {
      await placer([zone(uuid(0x91), { nom: 'Asperges 2', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 8, chapelle_fin: 10 })]);
      await expect(placer([zone(uuid(0x92), { nom: 'Trop', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 7, chapelle_fin: 8 })])).rejects.toThrow(/chevauche/i);
    });

    it('même plage sur un autre tronçon : accepté ; même tronçon : refusé ; tronçon nul = tronçon 1', async () => {
      await placer([zone(uuid(0x93), { nom: 'F', type_abri: 'serre', zone_parente_id: LEGUMES, chapelle_debut: 3, chapelle_fin: 3, troncon: 1 })]);
      await expect(placer([zone(uuid(0x94), { nom: 'Doublon', type_abri: 'serre', zone_parente_id: LEGUMES, chapelle_debut: 3, chapelle_fin: 3, troncon: 3 })])).rejects.toThrow(/chevauche.*E3/is);
      await expect(placer([zone(uuid(0x95), { nom: 'Nul', type_abri: 'serre', zone_parente_id: LEGUMES, chapelle_debut: 3, chapelle_fin: 3 })])).rejects.toThrow(/chevauche/i);
    });

    it('la même plage sous une autre parente, une zone sans chapelles, une zone supprimée : rien ne chevauche', async () => {
      r(`UPDATE zone SET supprime_le = '2026-02-01T00:00:00.000Z' WHERE id = ?`, [ASPERGES]);
      await placer([
        zone(uuid(0x96), { nom: 'Reprise', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 }),
        zone(uuid(0x97), { nom: 'Sans place', type_abri: 'serre', zone_parente_id: GRANDE }),
        zone(uuid(0x98), { nom: 'Sous légumes', type_abri: 'serre', zone_parente_id: LEGUMES, chapelle_debut: 4, chapelle_fin: 6, troncon: 1 }),
      ]);
    });

    it('déplacer « Pivoines » sur les chapelles d’« Asperges 1 » : refusé, elle ne bouge pas ; sur une place libre : accepté', async () => {
      await expect(placer([zone(PIVOINES, { chapelle_debut: 5, chapelle_fin: 6 })])).rejects.toThrow(/chevauche/i);
      expect(ligne(PIVOINES)).toMatchObject({ chapelle_debut: 1, chapelle_fin: 2 });
      await placer([zone(PIVOINES, { chapelle_debut: 11, chapelle_fin: 13 })]);
    });

    it('rétablir une zone dont la place a été reprise : refusé', async () => {
      r(`UPDATE zone SET supprime_le = '2026-02-01T00:00:00.000Z' WHERE id = ?`, [ASPERGES]);
      zoneEn(uuid(0x99), FERME, 'Reprise', GRANDE, 5, 8);
      await expect(placer([zone(ASPERGES, { supprime_le: null })])).rejects.toThrow(/chevauche/i);
      expect(ligne(ASPERGES)?.supprime_le).not.toBeNull();
    });

    it('renvoi identique (mêmes chapelles) : pas de chevauchement avec soi-même', async () => {
      await placer([zone(ASPERGES, { chapelle_debut: 4, chapelle_fin: 7 })]);
      expect(ligne(ASPERGES)).toMatchObject({ chapelle_debut: 4, chapelle_fin: 7 });
    });

    it('deux zones qui se chevauchent dans le même appel : appel refusé, rien n’est écrit', async () => {
      const a = uuid(0xa0);
      const b = uuid(0xa1);
      await expect(
        placer([
          zone(a, { nom: 'A', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 8, chapelle_fin: 10 }),
          zone(b, { nom: 'B', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 10, chapelle_fin: 12 }),
        ]),
      ).rejects.toThrow(/chevauche/i);
      expect(ligne(a)).toBeUndefined();
    });
  });

  describe('constat 3 : une zone de serre qui a un historique d’état d’abri ne se retire pas', () => {
    it('refusé, message « état d’abri », la zone reste', async () => {
      await expect(placer([zone(ANCIENNE, retrait)])).rejects.toThrow(/état d’abri/i);
      expect(ligne(ANCIENNE)?.supprime_le).toBeNull();
    });

    it('seule une annulation reste dans le journal : c’est un historique', async () => {
      r(`DELETE FROM evenement WHERE type = 'etat_abri'`, []);
      etatAbri(uuid(0x71), FERME, ANCIENNE);
      etatAbri(uuid(0x72), FERME, ANCIENNE, uuid(0x71));
      await expect(placer([zone(ANCIENNE, retrait)])).rejects.toThrow(/état d’abri/i);
    });

    it('appel du regroupement : refusé en entier, la zone du module n’est pas créée', async () => {
      const module = uuid(0xb0);
      await expect(placer([zone(module, { nom: 'Module', type_abri: 'serre', zone_parente_id: null }), zone(ANCIENNE, retrait)])).rejects.toThrow(/état d’abri/i);
      expect(ligne(module)).toBeUndefined();
    });

    it('sans historique : se retire toujours ; l’historique d’une autre zone ne retient pas celle-ci', async () => {
      await placer([zone(LIBRE, retrait)]);
      expect(ligne(LIBRE)?.supprime_le).not.toBeNull();
    });

    it('isolement : un événement d’une autre ferme qui cite la zone ne la retient pas', async () => {
      r(`DELETE FROM evenement WHERE type = 'etat_abri'`, []);
      etatAbri(uuid(0x73), VOISINE, LIBRE);
      await placer([zone(LIBRE, retrait)]);
      expect(ligne(LIBRE)?.supprime_le).not.toBeNull();
    });
  });

  describe('constat 4 (figé) : le téléphone réserve le changement de parente au gérant', () => {
    it('un équipier, zone sans chapelles : « Seul le gérant peut placer les éléments de la ferme. », rien n’est écrit', async () => {
      r('UPDATE zone SET zone_parente_id = ?, chapelle_debut = NULL, chapelle_fin = NULL WHERE id = ?', [AUTRE, LIBRE]);
      await expect(placer([zone(LIBRE, { zone_parente_id: GRANDE })], EQUIPIER)).rejects.toThrow('Seul le gérant peut placer les éléments de la ferme.');
      expect(ligne(LIBRE)?.zone_parente_id).toBe(AUTRE);
    });

    it('le gérant, même changement : accepté', async () => {
      r('UPDATE zone SET zone_parente_id = ? WHERE id = ?', [AUTRE, LIBRE]);
      await placer([zone(LIBRE, { zone_parente_id: GRANDE })]);
      expect(ligne(LIBRE)).toMatchObject({ zone_parente_id: GRANDE, chapelle_debut: null });
    });
  });
});
