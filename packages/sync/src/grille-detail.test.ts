/**
 * Tests d'acceptation T127 — la grille détaillée côté téléphone, sans réseau (SQLite en mémoire).
 * Contrat : ../../core/src/placement/test/contrat-serre-un-batiment.ts. Côté serveur : apps/api/src/sync/grille-detail.integration.test.ts.
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GRILLE_GRANDE_SERRE, MESURES_GRANDE_SERRE } from '../../core/src/placement/test/contrat-serre-un-batiment.ts';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

type Valeurs = Record<string, unknown>;
const batiment = (id: string, valeurs: Valeurs): ChangementPlacement => ({ sorte: 'batiment', id, valeurs }) as unknown as ChangementPlacement;
const zone = (id: string, valeurs: Valeurs): ChangementPlacement => ({ sorte: 'zone_creation', id, valeurs }) as unknown as ChangementPlacement;
const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c6${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(1) as Id<'Utilisateur'>;
const FERME = uuid(2) as Id<'Ferme'>;
const VOISINE = uuid(3);
const RACINE = uuid(4);
const KIWIS = uuid(5);
const SERRE = uuid(6);
const SERRE_VOISINE = uuid(7);

const GRANDE: Valeurs = {
  nom: 'Grande serre', type: 'serre_chapelle', longueur_m: MESURES_GRANDE_SERRE.longueurM, largeur_m: MESURES_GRANDE_SERRE.largeurM, hauteur_m: 6,
  centre_x_m: 0, centre_y_m: 0, orientation_deg: 0, zone_id: RACINE, nb_chapelles: 13, nb_troncons: 2, largeur_allee_m: 4.8,
};

describe('T127 : grille détaillée sur le téléphone', () => {
  let base: BaseMemoire;
  const porte = () => creerPorte(base, { utilisateurId: GERANT, fermeId: FERME, maintenant: () => new Date('2026-12-23T08:00:00.000Z') });
  const detail = (id = SERRE): unknown => {
    const v = base.lireDirect<{ grille_detail: string | null }>('SELECT grille_detail FROM batiment WHERE id = ?', [id])[0]?.grille_detail;
    return typeof v === 'string' ? (JSON.parse(v) as unknown) : v;
  };

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    const r = (sql: string, p: readonly unknown[]): void => {
      base.recevoir(sql, p);
    };
    for (const f of [FERME, VOISINE]) {
      r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [f, f]);
    }
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    for (const [id, nom, parente] of [[RACINE, 'Grande serre', null], [KIWIS, 'Kiwis', RACINE]] as const) {
      r(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, supprime_le) VALUES (?, ?, ?, ?, 'serre', NULL)`, [id, FERME, nom, parente]);
    }
    r(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, supprime_le)
       VALUES (?, ?, 'Serre voisine', 'serre_chapelle', 300.8, 124.8, 6, 0, 0, 0, NULL)`,
      [SERRE_VOISINE, VOISINE],
    );
  });
  afterEach(() => {
    base.fermer();
  });

  it('le schéma local a la colonne texte grille_detail', () => {
    expect((TABLES_LOCALES as Readonly<Record<string, Readonly<Record<string, string>>>>).batiment?.grille_detail).toBe('texte');
  });

  it('écrite en JSON, puis annulée : retour à nul', async () => {
    await porte().placer([batiment(SERRE, GRANDE)]);
    expect(detail()).toBeNull();
    const annulation = await porte().placer([batiment(SERRE, { grille_detail: GRILLE_GRANDE_SERRE })]);
    expect(detail()).toEqual(GRILLE_GRANDE_SERRE);
    await porte().placer(annulation);
    expect(detail()).toBeNull();
  });

  it('refusée si la somme ne fait pas la longueur : rien d’écrit', async () => {
    await expect(porte().placer([batiment(SERRE, { ...GRANDE, longueur_m: 300, grille_detail: GRILLE_GRANDE_SERRE })])).rejects.toThrow(/longueur|tronçon|somme/i);
    expect(base.lireDirect('SELECT 1 AS n FROM batiment WHERE id = ?', [SERRE])).toEqual([]);
  });

  it('une zone ne se pose pas sur une case absente ; la chapelle 10 nord l’accepte', async () => {
    await porte().placer([batiment(SERRE, { ...GRANDE, grille_detail: GRILLE_GRANDE_SERRE })]);
    const poser = (chapelle: number) => porte().placer([zone(KIWIS, { nom: 'Kiwis', zone_parente_id: RACINE, type_abri: 'serre', chapelle_debut: chapelle, chapelle_fin: chapelle, troncon: 2 })]);
    await expect(poser(11)).rejects.toThrow();
    await poser(10);
    expect(base.lireDirect('SELECT chapelle_debut, troncon FROM zone WHERE id = ?', [KIWIS])[0]).toMatchObject({ chapelle_debut: 10, troncon: 2 });
  });

  it('une case occupée ne se réduit pas et ne disparaît pas', async () => {
    await porte().placer([batiment(SERRE, { ...GRANDE, grille_detail: GRILLE_GRANDE_SERRE })]);
    await porte().placer([zone(KIWIS, { nom: 'Kiwis', zone_parente_id: RACINE, type_abri: 'serre', chapelle_debut: 10, chapelle_fin: 10, troncon: 2 })]);
    const [, onzeATreize] = GRILLE_GRANDE_SERRE.exceptions;
    for (const [debut_m, longueur_m] of [[60, 117.9], [0, 0]] as const) {
      const grille_detail = { ...GRILLE_GRANDE_SERRE, exceptions: [{ troncon: 2, chapelle_debut: 10, chapelle_fin: 10, debut_m, longueur_m }, onzeATreize] };
      await expect(porte().placer([batiment(SERRE, { grille_detail })]), String(longueur_m)).rejects.toThrow();
    }
    expect(detail()).toEqual(GRILLE_GRANDE_SERRE);
  });

  it('isolement : la serre d’une autre ferme ne reçoit pas de grille', async () => {
    await expect(porte().placer([batiment(SERRE_VOISINE, { grille_detail: GRILLE_GRANDE_SERRE })])).rejects.toThrow(/introuvable/i);
    expect(detail(SERRE_VOISINE)).toBeNull();
  });
});
