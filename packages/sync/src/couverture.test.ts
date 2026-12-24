/**
 * Tests d'acceptation T128 — la couverture d'un bâtiment côté téléphone, sans réseau (SQLite en mémoire).
 * Contrat : ../../core/src/placement/couverture.test.ts. Côté serveur : apps/api/src/sync/couverture.integration.test.ts.
 *
 *   TABLES_LOCALES.batiment.couverture = 'texte' ; `ValeursBatiment.couverture?: Couverture | null` ; `porte.placer` refuse une valeur
 *   inconnue ou qui ne va pas avec le type, sans rien écrire ; l'annulation remet la valeur d'avant, nulle comprise.
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

type Valeurs = Record<string, unknown>;
const batiment = (id: string, valeurs: Valeurs): ChangementPlacement => ({ sorte: 'batiment', id, valeurs }) as unknown as ChangementPlacement;
const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c8${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(1) as Id<'Utilisateur'>;
const FERME = uuid(2) as Id<'Ferme'>;
const VOISINE = uuid(3);
const SERRE = uuid(4);
const HANGAR = uuid(5);
const CHEZ_VOISINE = uuid(6);

const COMMUN = { longueur_m: 40, largeur_m: 8, hauteur_m: 4, centre_x_m: 0, centre_y_m: 0, orientation_deg: 0 };

describe('T128 : couverture d’un bâtiment sur le téléphone', () => {
  let base: BaseMemoire;
  const porte = () => creerPorte(base, { utilisateurId: GERANT, fermeId: FERME, maintenant: () => new Date('2026-12-23T08:00:00.000Z') });
  const couverture = (id: string): unknown => base.lireDirect<{ couverture: unknown }>('SELECT couverture FROM batiment WHERE id = ?', [id])[0]?.couverture;
  const toutes = (): unknown => base.lireDirect('SELECT * FROM batiment ORDER BY id');
  const creerSerre = (v: Valeurs = {}) => porte().placer([batiment(SERRE, { nom: 'Serre', type: 'serre_chapelle', ...COMMUN, ...v })]);
  const creerHangar = (v: Valeurs = {}) => porte().placer([batiment(HANGAR, { nom: 'Hangar', type: 'hangar', ...COMMUN, ...v })]);

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    const r = (sql: string, p: readonly unknown[]): void => {
      base.recevoir(sql, p);
    };
    for (const f of [FERME, VOISINE]) {
      r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [f, f]);
    }
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    r(
      `INSERT INTO batiment (id, ferme_id, nom, type, longueur_m, largeur_m, hauteur_m, centre_x_m, centre_y_m, orientation_deg, supprime_le)
       VALUES (?, ?, 'Hangar voisin', 'hangar', 20, 10, 5, 0, 0, 0, NULL)`,
      [CHEZ_VOISINE, VOISINE],
    );
  });
  afterEach(() => {
    base.fermer();
  });

  it('le schéma local a la colonne texte couverture', () => {
    expect((TABLES_LOCALES as Readonly<Record<string, Readonly<Record<string, string>>>>).batiment?.couverture).toBe('texte');
  });

  it('créé avec sa couverture ; créé sans : nulle', async () => {
    await creerSerre({ couverture: 'verre_solaire' });
    await creerHangar();
    expect(couverture(SERRE)).toBe('verre_solaire');
    expect(couverture(HANGAR)).toBeNull();
    await porte().placer([batiment(HANGAR, { couverture: 'solaire' })]);
    expect(couverture(HANGAR)).toBe('solaire');
  });

  it('changée puis annulée : retour à nul, puis à la valeur d’avant', async () => {
    await creerSerre();
    const annulation = await porte().placer([batiment(SERRE, { couverture: 'verre' })]);
    expect(couverture(SERRE)).toBe('verre');
    await porte().placer(annulation);
    expect(couverture(SERRE)).toBeNull();
    await porte().placer([batiment(SERRE, { couverture: 'bache' })]);
    const retour = await porte().placer([batiment(SERRE, { couverture: 'verre_solaire' })]);
    await porte().placer(retour);
    expect(couverture(SERRE)).toBe('bache');
  });

  it('renommer, déplacer, redimensionner, retirer puis annuler (gestes d’un téléphone d’avant) ne l’efface pas', async () => {
    await creerHangar({ couverture: 'tole_rouge' });
    await porte().placer([batiment(HANGAR, { nom: 'Atelier' })]);
    await porte().placer([batiment(HANGAR, { centre_x_m: 12, orientation_deg: 90, longueur_m: 30 })]);
    const retrait = await porte().placer([batiment(HANGAR, { supprime_le: '2026-12-23T08:00:00.000Z' })]);
    await porte().placer(retrait);
    expect(couverture(HANGAR)).toBe('tole_rouge');
  });

  it.each<[string, unknown]>([['inconnue', 'ardoise'], ['vide', ''], ['un nombre', 1], ['de hangar', 'tuile']])('serre, valeur refusée (%s) : rien d’écrit', async (_nom, v) => {
    await expect(creerSerre({ couverture: v })).rejects.toThrow();
    expect(base.lireDirect('SELECT 1 AS n FROM batiment WHERE id = ?', [SERRE])).toEqual([]);
    await creerSerre({ couverture: 'verre' });
    const avant = toutes();
    await expect(porte().placer([batiment(SERRE, { couverture: v })])).rejects.toThrow();
    expect(toutes()).toEqual(avant);
  });

  it('une couverture de serre sur un hangar est refusée', async () => {
    await creerHangar({ couverture: 'solaire' });
    const avant = toutes();
    for (const v of ['bache', 'verre', 'verre_solaire']) await expect(porte().placer([batiment(HANGAR, { couverture: v })]), v).rejects.toThrow();
    expect(toutes()).toEqual(avant);
  });

  it('isolement : le bâtiment d’une autre ferme ne change pas de couverture', async () => {
    await expect(porte().placer([batiment(CHEZ_VOISINE, { couverture: 'solaire' })])).rejects.toThrow(/introuvable/i);
    expect(couverture(CHEZ_VOISINE)).toBeNull();
  });
});
