/**
 * Tests d'acceptation T112b — une zone change de zone parente et garde ses chapelles et son tronçon, côté téléphone (`@planif/sync`),
 * sans réseau, sur un SQLite en mémoire (docs/backlog/T112b-module-enregistre.md, périmètre `powersync/` et `packages/sync/`).
 * Côté serveur : apps/api/src/sync/zone-module.integration.test.ts ; base : packages/db/src/zone-module.integration.test.ts.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 *
 * - Schéma local : zone + chapelle_debut ('entier'), chapelle_fin ('entier'), troncon ('entier'), facultatives (TABLES_LOCALES). Les règles
 *   PowerSync (`SELECT * FROM zone …`) les descendent sans changement.
 * - `ValeursZoneCreation` (types.ts) : + chapelle_debut?, chapelle_fin?, troncon? (entier ou null).
 * - `porte.placer`, sorte 'zone_creation' sur une zone déjà enregistrée : accepte désormais le changement de `zone_parente_id` (et des trois
 *   colonnes), si la nouvelle parente est une zone active DE LA MÊME FERME, sans boucle. Renommer, changer le type d'abri ou la surface d'une
 *   zone existante reste refusé (T89). L'annulation rendue remet la parente et les trois colonnes d'avant, nulles comprises.
 * - Les chapelles tiennent dans la grille du bâtiment qui abrite la zone parente : début et fin ensemble (1 ≤ début ≤ fin ≤ nb_chapelles),
 *   tronçon de 1 à nb_troncons (1 si nb_troncons est nul). Zone parente sans bâtiment à grille : les trois colonnes sont refusées.
 *   Mêmes refus, mêmes mots que le serveur : un message en français, rien n'est écrit (tout ou rien).
 * - Retirer une zone qui porte planches ou sous-zones, ou qu'un bâtiment abrite : refusé (jamais de planche sans zone).
 */
import { readFileSync } from 'node:fs';
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

type Changement = ChangementPlacement;
type Valeurs = Record<string, unknown>;
const zone = (id: string, valeurs: Valeurs): Changement => ({ sorte: 'zone_creation', id, valeurs }) as unknown as Changement;
const batiment = (id: string, valeurs: Valeurs): Changement => ({ sorte: 'batiment', id, valeurs }) as unknown as Changement;

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c5${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(0x10) as Id<'Utilisateur'>;
const EQUIPIER = uuid(0x11) as Id<'Utilisateur'>;
const FERME = uuid(0x20) as Id<'Ferme'>;
const VOISINE = uuid(0x21);
const GRANDE = uuid(0x40); // zone abritée par la grande serre (13 chapelles × 1 tronçon)
const LEGUMES = uuid(0x41); // zone abritée par la serre à légumes (6 chapelles × 3 tronçons)
const SANS_GRILLE = uuid(0x42); // zone abritée par un tunnel sans grille
const PLEIN_CHAMP = uuid(0x43); // zone sans bâtiment
const ASPERGES = uuid(0x44); // zone d'avant, sous PLEIN_CHAMP : « Asperges 1 »
const VOISINE_ZONE = uuid(0x45); // zone de la ferme voisine
const PLANCHE = uuid(0x46);
const BAT_GRANDE = uuid(0x50);
const BAT_LEGUMES = uuid(0x51);
const BAT_TUNNEL = uuid(0x52);
const INSTANT = new Date('2026-12-19T06:00:00.000Z');
const ORIGINE = { latitude: 44, longitude: 1.5 };

interface LigneZone {
  zone_parente_id: string | null;
  chapelle_debut: number | null;
  chapelle_fin: number | null;
  troncon: number | null;
  nom: string;
  supprime_le: string | null;
}

describe('T112b : schéma local et règles PowerSync', () => {
  it('zone descend avec chapelle_debut, chapelle_fin et troncon (entiers)', () => {
    const locale = (TABLES_LOCALES as Readonly<Record<string, Readonly<Record<string, string>>>>).zone;
    expect(locale?.chapelle_debut).toBe('entier');
    expect(locale?.chapelle_fin).toBe('entier');
    expect(locale?.troncon).toBe('entier');
  });

  it('les règles PowerSync envoient toujours zone par ferme active, sans liste de colonnes qui oublierait les chapelles', () => {
    const regles = readFileSync(new URL('../../../powersync/sync-config.yaml', import.meta.url), 'utf8');
    const bloc = /^ {2}zone:\n((?: {4}[^\n]*\n)+)/m.exec(regles)?.[1] ?? '';
    expect(bloc).toMatch(/SELECT \* FROM zone WHERE ferme_id IN \(SELECT ferme_id FROM fermes_actives\)/);
  });

  it('la base locale a les trois colonnes, nulles pour une zone créée sans elles (téléphone d’avant la mise à jour)', () => {
    const b = creerBaseMemoire(SCHEMA_LOCAL);
    try {
      const colonnes = b.lireDirect<{ name: string }>(`SELECT name FROM pragma_table_info('zone')`, []).map((c) => c.name);
      for (const c of ['chapelle_debut', 'chapelle_fin', 'troncon']) expect(colonnes).toContain(c);
    } finally {
      b.fermer();
    }
  });
});

describe('T112b : la porte change la zone parente et écrit les chapelles', () => {
  let base: BaseMemoire;

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    const r = (sql: string, p: readonly unknown[]): boolean => {
      base.recevoir(sql, p);
      return true;
    };
    for (const [f, nom] of [[FERME, 'Jardins de Garonne'], [VOISINE, 'Ferme voisine']] as const) {
      r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, ?, '{"longueur":"m","masse":"kg"}')`, [f, nom, JSON.stringify(ORIGINE)]);
    }
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m2', ?, ?, 'equipier', 'accepte', NULL)`, [EQUIPIER, FERME]);
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m3', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, VOISINE]);
    const horo = `'2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL`;
    const z = (id: string, ferme: string, nom: string, parente: string | null) =>
      r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, ?, 'serre', NULL, NULL, NULL, ${horo})`, [id, ferme, nom, parente]);
    z(GRANDE, FERME, 'Grande serre', null);
    z(LEGUMES, FERME, 'Serre à légumes', null);
    z(SANS_GRILLE, FERME, 'Tunnel Manon', null);
    z(PLEIN_CHAMP, FERME, 'Plein champ', null);
    z(ASPERGES, FERME, 'Asperges 1', PLEIN_CHAMP); // zone d'avant : colonnes absentes de l'insertion
    z(VOISINE_ZONE, VOISINE, 'Zone voisine', null);
    const bat = (id: string, nom: string, type: string, longueur: number, largeur: number, zoneId: string, grille: readonly [number | null, number | null, number | null]) =>
      r(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, supprime_le, nb_chapelles, nb_troncons, largeur_allee_m)
         VALUES (?, ?, ?, ?, ?, ?, 6, 50, 30, 0, ?, NULL, ?, ?, ?)`,
        [id, FERME, nom, type, longueur, largeur, zoneId, ...grille],
      );
    bat(BAT_GRANDE, 'Grande serre', 'serre_chapelle', 40, 124.8, GRANDE, [13, 1, null]);
    bat(BAT_LEGUMES, 'Serre à légumes', 'serre_chapelle', 133.9, 57.6, LEGUMES, [6, 3, 4.7]);
    bat(BAT_TUNNEL, 'Tunnel Manon', 'serre_tunnel', 40, 28.8, SANS_GRILLE, [null, null, null]);
    r(
      `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_places, actif_du, actif_au, remplace, placement_x_m, placement_y_m, orientation_deg, cree_le, modifie_le, supprime_le)
       VALUES (?, ?, ?, 'A1-1', 'planche', 38, 0.75, NULL, '2020-01-01', NULL, '[]', NULL, NULL, NULL, ${horo})`,
      [PLANCHE, FERME, ASPERGES],
    );
  });

  afterEach(() => {
    base.fermer();
  });

  function placer(changements: readonly Changement[], utilisateurId: Id<'Utilisateur'> = GERANT): Promise<readonly Changement[]> {
    return creerPorte(base, { utilisateurId, fermeId: FERME, maintenant: () => INSTANT }).placer(changements);
  }
  const ligne = (id: string): LigneZone | undefined => base.lireDirect<LigneZone>('SELECT * FROM zone WHERE id = ?', [id])[0];

  it('une zone d’avant la mise à jour a les trois colonnes nulles', () => {
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: PLEIN_CHAMP, chapelle_debut: null, chapelle_fin: null, troncon: null });
  });

  it('« Asperges 1 » passe sous la grande serre avec les chapelles 4 à 7 : parente et colonnes écrites, nom et planche intacts', async () => {
    await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 })]);
    expect(ligne(ASPERGES)).toMatchObject({ nom: 'Asperges 1', zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7, troncon: null, supprime_le: null });
    expect(base.lireDirect<{ zone_id: string; supprime_le: string | null }>('SELECT zone_id, supprime_le FROM emplacement WHERE id = ?', [PLANCHE])[0]).toEqual({ zone_id: ASPERGES, supprime_le: null });
  });

  it('serre à légumes : une zone au tronçon 3, chapelle 6', async () => {
    await placer([zone(ASPERGES, { zone_parente_id: LEGUMES, chapelle_debut: 6, chapelle_fin: 6, troncon: 3 })]);
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: LEGUMES, chapelle_debut: 6, chapelle_fin: 6, troncon: 3 });
  });

  it('changer la zone parente seule (sans chapelles) est accepté dans la même ferme', async () => {
    await placer([zone(ASPERGES, { zone_parente_id: GRANDE })]);
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: GRANDE, chapelle_debut: null, chapelle_fin: null });
  });

  it('une zone créée avec ses chapelles dans le même enregistrement que sa parente', async () => {
    const nouvelle = uuid(0x60);
    await placer([zone(nouvelle, { nom: 'Asperges 2', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 8, chapelle_fin: 10, troncon: 1 })]);
    expect(ligne(nouvelle)).toMatchObject({ nom: 'Asperges 2', zone_parente_id: GRANDE, chapelle_debut: 8, chapelle_fin: 10, troncon: 1 });
  });

  it('annulation : la parente, les chapelles et le tronçon d’avant, nuls compris', async () => {
    const annulation = await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7, troncon: 1 })]);
    await placer(annulation);
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: PLEIN_CHAMP, chapelle_debut: null, chapelle_fin: null, troncon: null });
  });

  it('annulation d’un second déplacement : la zone retrouve ses chapelles de la première pose', async () => {
    await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 })]);
    const annulation = await placer([zone(ASPERGES, { chapelle_debut: 1, chapelle_fin: 2 })]);
    await placer(annulation);
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 });
  });

  it('un renvoi identique (même parente, mêmes chapelles) est accepté et ne change rien', async () => {
    await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 })]);
    await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 })]);
    expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 });
  });

  it('on ne renomme toujours pas une zone déjà enregistrée par ce chemin (T89)', async () => {
    await expect(placer([zone(ASPERGES, { nom: 'Renommée', zone_parente_id: GRANDE })])).rejects.toThrow(/déjà enregistrée/);
    expect(ligne(ASPERGES)).toMatchObject({ nom: 'Asperges 1', zone_parente_id: PLEIN_CHAMP });
  });

  describe('isolement entre fermes et zone parente invalide', () => {
    it('une zone ne passe pas sous la zone d’une autre ferme : refusé, la zone ne bouge pas', async () => {
      await expect(placer([zone(ASPERGES, { zone_parente_id: VOISINE_ZONE })])).rejects.toThrow(/Zone parente introuvable dans cette ferme/);
      expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: PLEIN_CHAMP, chapelle_debut: null });
    });

    it('la zone d’une autre ferme n’est jamais modifiée par la porte (parente, chapelles)', async () => {
      await expect(placer([zone(VOISINE_ZONE, { zone_parente_id: GRANDE, chapelle_debut: 1, chapelle_fin: 2 })])).rejects.toThrow();
      expect(ligne(VOISINE_ZONE)).toMatchObject({ zone_parente_id: null, chapelle_debut: null, chapelle_fin: null });
    });

    it('zone parente supprimée, ou introuvable : refusé', async () => {
      base.recevoir(`UPDATE zone SET supprime_le = '2026-02-01T00:00:00.000Z' WHERE id = ?`, [SANS_GRILLE]);
      await expect(placer([zone(ASPERGES, { zone_parente_id: SANS_GRILLE })])).rejects.toThrow(/introuvable dans cette ferme, ou supprimée/);
      await expect(placer([zone(ASPERGES, { zone_parente_id: uuid(0x99) })])).rejects.toThrow(/introuvable dans cette ferme/);
    });

    it('boucle : une zone ne passe pas sous sa propre sous-zone, ni sous elle-même', async () => {
      await placer([zone(PLEIN_CHAMP, { zone_parente_id: ASPERGES })]).then(
        () => expect.unreachable('la boucle aurait dû être refusée'),
        (e: unknown) => {
          expect(String(e)).toMatch(/ne se range pas dans elle-même ni dans l’une de ses sous-zones/);
        },
      );
      await expect(placer([zone(ASPERGES, { zone_parente_id: ASPERGES })])).rejects.toThrow(/ne se range pas dans elle-même/);
      expect(ligne(PLEIN_CHAMP)?.zone_parente_id).toBeNull();
    });

    it('un équipier ne regroupe pas : message du gérant, rien d’écrit', async () => {
      await expect(placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 })], EQUIPIER)).rejects.toThrow('Seul le gérant peut placer les éléments de la ferme.');
      expect(ligne(ASPERGES)?.zone_parente_id).toBe(PLEIN_CHAMP);
    });
  });

  describe('chapelles hors de la grille du parent, ou incohérentes', () => {
    it.each<[string, string, Valeurs, RegExp]>([
      ['fin au-delà des 13 chapelles', GRANDE, { chapelle_debut: 12, chapelle_fin: 14 }, /chapelle/i],
      ['début au-delà (14 à 14)', GRANDE, { chapelle_debut: 14, chapelle_fin: 14 }, /chapelle/i],
      ['tronçon 2 sur une serre à un tronçon', GRANDE, { chapelle_debut: 1, chapelle_fin: 2, troncon: 2 }, /tronçon/i],
      ['tronçon 4 sur 3 tronçons', LEGUMES, { chapelle_debut: 1, chapelle_fin: 1, troncon: 4 }, /tronçon/i],
      ['chapelle 7 sur 6', LEGUMES, { chapelle_debut: 7, chapelle_fin: 7, troncon: 1 }, /chapelle/i],
      ['fin avant début', GRANDE, { chapelle_debut: 7, chapelle_fin: 4 }, /chapelle/i],
      ['début sans fin', GRANDE, { chapelle_debut: 4, chapelle_fin: null }, /chapelle/i],
      ['fin sans début', GRANDE, { chapelle_debut: null, chapelle_fin: 4 }, /chapelle/i],
      ['chapelle 0', GRANDE, { chapelle_debut: 0, chapelle_fin: 2 }, /chapelle/i],
      ['chapelle décimale', GRANDE, { chapelle_debut: 1.5, chapelle_fin: 2 }, /chapelle/i],
      ['tronçon 0', LEGUMES, { chapelle_debut: 1, chapelle_fin: 1, troncon: 0 }, /tronçon/i],
      ['parente à un tunnel sans grille', SANS_GRILLE, { chapelle_debut: 1, chapelle_fin: 2 }, /grille|chapelle/i],
      ['parente sans bâtiment (plein champ)', PLEIN_CHAMP, { chapelle_debut: 1, chapelle_fin: 2 }, /grille|chapelle|serre/i],
    ])('%s : refusé avec un message en français, rien d’écrit', async (_cas, parente, colonnes, message) => {
      await expect(placer([zone(ASPERGES, { zone_parente_id: parente, ...colonnes })])).rejects.toThrow(message);
      expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: PLEIN_CHAMP, chapelle_debut: null, chapelle_fin: null, troncon: null });
    });

    it('bornes comprises : chapelles 1 à 13 sur 13, tronçon 3 sur 3', async () => {
      await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 1, chapelle_fin: 13 })]);
      await placer([zone(ASPERGES, { zone_parente_id: LEGUMES, chapelle_debut: 6, chapelle_fin: 6, troncon: 3 })]);
      expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: LEGUMES, chapelle_debut: 6, troncon: 3 });
    });

    it('changer seulement la zone parente d’une zone qui a déjà ses chapelles : refusé si elles ne tiennent pas dans la nouvelle grille', async () => {
      await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 10, chapelle_fin: 12 })]);
      await expect(placer([zone(ASPERGES, { zone_parente_id: LEGUMES })])).rejects.toThrow(/chapelle/i);
      expect(ligne(ASPERGES)).toMatchObject({ zone_parente_id: GRANDE, chapelle_debut: 10, chapelle_fin: 12 });
    });

    it('lot refusé en entier : une zone valide du même lot n’est pas écrite si l’autre est hors grille', async () => {
      const nouvelle = uuid(0x61);
      await expect(
        placer([zone(nouvelle, { nom: 'Pivoines', type_abri: 'serre', zone_parente_id: GRANDE, chapelle_debut: 1, chapelle_fin: 2 }), zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 12, chapelle_fin: 14 })]),
      ).rejects.toThrow();
      expect(ligne(nouvelle)).toBeUndefined();
    });
  });

  describe('retirer une zone : jamais de planche sans zone', () => {
    const retrait = { supprime_le: INSTANT.toISOString() };

    it('une zone qui porte une planche ne se retire pas', async () => {
      await expect(placer([zone(ASPERGES, retrait)])).rejects.toThrow(/emplacements ou des sous-zones/);
      expect(ligne(ASPERGES)?.supprime_le).toBeNull();
    });

    it('une zone qui porte des sous-zones ne se retire pas', async () => {
      await expect(placer([zone(PLEIN_CHAMP, retrait)])).rejects.toThrow(/emplacements ou des sous-zones/);
    });

    it('une zone qu’un bâtiment abrite ne se retire pas', async () => {
      await expect(placer([zone(GRANDE, retrait)])).rejects.toThrow(/abritée par un bâtiment/);
    });

    it('une fois sa planche et sa sous-zone passées dans la zone du module, la zone abritante se retire (lot du regroupement)', async () => {
      // Regroupement en miniature : la zone d'avant garde sa planche, passe sous la grande serre, puis la zone qui la portait est vide.
      await placer([zone(ASPERGES, { zone_parente_id: GRANDE, chapelle_debut: 4, chapelle_fin: 7 }), zone(PLEIN_CHAMP, retrait)]);
      expect(ligne(PLEIN_CHAMP)?.supprime_le).not.toBeNull();
      expect(ligne(ASPERGES)).toMatchObject({ supprime_le: null, zone_parente_id: GRANDE });
    });
  });

  describe('regroupement en un seul enregistrement, annulable', () => {
    const MODULE_ZONE = uuid(0x70);
    const MODULE_BAT = uuid(0x71);
    const ZF = uuid(0x72); // zone abritée par une petite serre F, qui disparaît
    const BF = uuid(0x73);
    const ZF1 = uuid(0x74);
    const retrait = { supprime_le: INSTANT.toISOString() };

    beforeEach(() => {
      base.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'Serre F', NULL, 'serre', NULL, NULL, NULL, '2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL)`, [ZF, FERME]);
      base.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, surface_m2, contour, equipements_abri, cree_le, modifie_le, supprime_le) VALUES (?, ?, 'F1', ?, 'serre', NULL, NULL, NULL, '2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', NULL)`, [ZF1, FERME, ZF]);
      base.recevoir(
        `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, zone_id, supprime_le, nb_chapelles, nb_troncons, largeur_allee_m)
         VALUES (?, ?, 'Serre F', 'serre_chapelle', 41.5, 57.6, 6, 100, 0, 0, ?, NULL, 6, 1, NULL)`,
        [BF, FERME, ZF],
      );
    });

    const lot = (): Changement[] => [
      zone(MODULE_ZONE, { nom: 'Serre à légumes (module)', type_abri: 'serre', zone_parente_id: null }),
      batiment(MODULE_BAT, { nom: 'Serre à légumes (module)', type: 'serre_chapelle', longueur_m: 41.5, largeur_m: 57.6, hauteur_m: 6, centre_x_m: 100, centre_y_m: 0, orientation_deg: 0, zone_id: MODULE_ZONE, nb_chapelles: 6, nb_troncons: 1, largeur_allee_m: null }),
      zone(ZF1, { zone_parente_id: MODULE_ZONE, chapelle_debut: 1, chapelle_fin: 1, troncon: 1 }),
      batiment(BF, retrait),
      zone(ZF, retrait),
    ];

    it('un seul appel : module créé, zone gardée (même id) sous le module avec sa case, ancienne serre et ancienne zone retirées', async () => {
      await placer(lot());
      expect(ligne(ZF1)).toMatchObject({ zone_parente_id: MODULE_ZONE, chapelle_debut: 1, chapelle_fin: 1, troncon: 1, supprime_le: null });
      expect(ligne(ZF)?.supprime_le).not.toBeNull();
      expect(base.lireDirect<{ supprime_le: string | null }>('SELECT supprime_le FROM batiment WHERE id = ?', [BF])[0]?.supprime_le).not.toBeNull();
      expect(base.lireDirect<{ zone_id: string }>('SELECT zone_id FROM batiment WHERE id = ?', [MODULE_BAT])[0]?.zone_id).toBe(MODULE_ZONE);
    });

    it('annuler remet les bâtiments et les zones d’avant : la petite serre rétablie, la zone sous son ancienne parente, le module retiré', async () => {
      const annulation = await placer(lot());
      await placer(annulation);
      expect(ligne(ZF1)).toMatchObject({ zone_parente_id: ZF, chapelle_debut: null, chapelle_fin: null, troncon: null, supprime_le: null });
      expect(ligne(ZF)?.supprime_le).toBeNull();
      expect(base.lireDirect<{ supprime_le: string | null }>('SELECT supprime_le FROM batiment WHERE id = ?', [BF])[0]?.supprime_le).toBeNull();
      expect(base.lireDirect<{ supprime_le: string | null }>('SELECT supprime_le FROM batiment WHERE id = ?', [MODULE_BAT])[0]?.supprime_le).not.toBeNull();
      expect(ligne(MODULE_ZONE)?.supprime_le).not.toBeNull();
    });

    it('lot refusé en entier : une chapelle hors du module (7 sur 6) n’écrit rien, ni module ni retrait', async () => {
      const l = lot();
      l[2] = zone(ZF1, { zone_parente_id: MODULE_ZONE, chapelle_debut: 7, chapelle_fin: 7, troncon: 1 });
      await expect(placer(l)).rejects.toThrow();
      expect(ligne(MODULE_ZONE)).toBeUndefined();
      expect(ligne(ZF)?.supprime_le).toBeNull();
      expect(ligne(ZF1)).toMatchObject({ zone_parente_id: ZF, chapelle_debut: null });
    });
  });
});
