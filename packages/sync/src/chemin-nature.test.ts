/**
 * Tests d'acceptation T133 — la nature d'un chemin côté téléphone, sans réseau (SQLite en mémoire).
 * Contrat : ../../core/src/placement/chemins-nature.test.ts. Côté serveur : apps/api/src/sync/chemin-nature.integration.test.ts.
 *
 *   TABLES_LOCALES.chemin.nature = 'texte' ; `ValeursChemin.nature?: 'route' | 'chemin' | 'piste' | null` ; `porte.placer` refuse
 *   toute autre valeur sans rien écrire ; l'annulation remet la valeur d'avant, nulle comprise.
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, TABLES_LOCALES, type ChangementPlacement } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

type Valeurs = Record<string, unknown>;
const chemin = (id: string, valeurs: Valeurs): ChangementPlacement => ({ sorte: 'chemin', id, valeurs }) as unknown as ChangementPlacement;
const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c7${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(1) as Id<'Utilisateur'>;
const FERME = uuid(2) as Id<'Ferme'>;
const VOISINE = uuid(3);
const A = uuid(4);
const CHEZ_VOISINE = uuid(5);
const POINTS = [{ x: -127, y: 0 }, { x: 150, y: -130 }];

describe('T133 : nature d’un chemin sur le téléphone', () => {
  let base: BaseMemoire;
  const porte = () => creerPorte(base, { utilisateurId: GERANT, fermeId: FERME, maintenant: () => new Date('2026-12-23T08:00:00.000Z') });
  const nature = (id = A): unknown => base.lireDirect<{ nature: unknown }>('SELECT nature FROM chemin WHERE id = ?', [id])[0]?.nature;
  const toutes = (): unknown => base.lireDirect('SELECT * FROM chemin ORDER BY id');
  const creer = (valeurs: Valeurs = {}) => porte().placer([chemin(A, { nom: null, points: POINTS, largeur_m: 5, ...valeurs })]);

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    const r = (sql: string, p: readonly unknown[]): void => {
      base.recevoir(sql, p);
    };
    for (const f of [FERME, VOISINE]) {
      r(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [f, f]);
    }
    r(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    r(`INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, supprime_le) VALUES (?, ?, 'Voisin', ?, 3, NULL)`, [CHEZ_VOISINE, VOISINE, JSON.stringify(POINTS)]);
  });
  afterEach(() => {
    base.fermer();
  });

  it('le schéma local a la colonne texte nature', () => {
    expect((TABLES_LOCALES as Readonly<Record<string, Readonly<Record<string, string>>>>).chemin?.nature).toBe('texte');
  });

  it.each(['route', 'chemin', 'piste'])('créé avec la nature %s', async (n) => {
    await creer({ nature: n });
    expect(nature()).toBe(n);
  });

  it('créé sans nature (ou nulle) : nul en base', async () => {
    await creer();
    expect(nature()).toBeNull();
    await porte().placer([chemin(A, { nature: null })]);
    expect(nature()).toBeNull();
  });

  it('nature changée puis annulée : retour à nul, puis à la valeur d’avant', async () => {
    await creer();
    const annulation = await porte().placer([chemin(A, { nature: 'route' })]);
    expect(nature()).toBe('route');
    await porte().placer(annulation);
    expect(nature()).toBeNull();
    await porte().placer([chemin(A, { nature: 'piste' })]);
    const retour = await porte().placer([chemin(A, { nature: 'route' })]);
    await porte().placer(retour);
    expect(nature()).toBe('piste');
  });

  it('renommer, déplacer, retirer puis annuler (gestes d’un téléphone d’avant) ne l’efface pas', async () => {
    await creer({ nature: 'route' });
    await porte().placer([chemin(A, { nom: 'Communale' })]);
    await porte().placer([chemin(A, { points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], largeur_m: 6 })]);
    const retrait = await porte().placer([chemin(A, { supprime_le: '2026-12-23T08:00:00.000Z' })]);
    await porte().placer(retrait);
    expect(nature()).toBe('route');
  });

  it.each<[string, unknown]>([['autoroute', 'autoroute'], ['vide', ''], ['majuscule', 'Route'], ['un nombre', 1], ['un objet', { nature: 'route' }]])('valeur refusée (%s) : rien d’écrit', async (_nom, v) => {
    await expect(creer({ nature: v })).rejects.toThrow();
    expect(base.lireDirect('SELECT 1 AS n FROM chemin WHERE id = ?', [A])).toEqual([]);
    await creer({ nature: 'piste' });
    const avant = toutes();
    await expect(porte().placer([chemin(A, { nature: v })])).rejects.toThrow();
    expect(toutes()).toEqual(avant);
  });

  it('isolement : le chemin d’une autre ferme ne change pas de nature', async () => {
    await expect(porte().placer([chemin(CHEZ_VOISINE, { nature: 'route' })])).rejects.toThrow(/introuvable/i);
    expect(nature(CHEZ_VOISINE)).toBeNull();
  });
});
