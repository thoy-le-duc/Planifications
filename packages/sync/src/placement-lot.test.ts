/**
 * T127 relecture — un grand lot de planches (regrouper une serre, puis annuler) coûte quelques requêtes, pas trois par planche : chaque
 * requête est un aller-retour avec la base du téléphone. Mêmes contrôles, mêmes refus, même annulation. Et les équipements d'abri d'une
 * zone créée (repris des serres regroupées).
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type BaseLocale, type ChangementPlacement, type TransactionLocale } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

const uuid = (n: number): string => `0192f0c1-7a6e-7cc3-9b1e-3f6a2d4c8${n.toString(16).padStart(3, '0')}`;
const GERANT = uuid(1) as Id<'Utilisateur'>;
const FERME = uuid(2) as Id<'Ferme'>;
const VOISINE = uuid(3);
const ZONE = uuid(4);
const planche = (i: number): string => uuid(0x100 + i);
const ETRANGERE = uuid(0x900);
const poser = (i: number, x: number): ChangementPlacement => ({ sorte: 'emplacement', id: planche(i), placement: { x, y: -i, orientation_deg: 0 } });

describe('T127 relecture : un lot de planches', () => {
  let base: BaseMemoire;
  let requetes: string[];
  /** La même base, qui note chaque requête faite dans une transaction. */
  function compteuse(): BaseLocale {
    const suivre = (tx: TransactionLocale): TransactionLocale => ({
      getAll: (sql, p) => {
        requetes.push(sql);
        return tx.getAll(sql, p);
      },
      execute: (sql, p) => {
        requetes.push(sql);
        return tx.execute(sql, p);
      },
    });
    return { getAll: (sql, p) => base.getAll(sql, p), execute: (sql, p) => base.execute(sql, p), onChange: (g, o) => base.onChange(g, o), writeTransaction: (f) => base.writeTransaction((tx) => f(suivre(tx))) };
  }
  const porte = () => creerPorte(compteuse(), { utilisateurId: GERANT, fermeId: FERME, maintenant: () => new Date('2026-12-23T08:00:00.000Z') });
  const places = () => base.lireDirect('SELECT id, placement_x_m, placement_y_m, orientation_deg, modifie_le FROM emplacement ORDER BY id', []);

  beforeEach(() => {
    base = creerBaseMemoire(SCHEMA_LOCAL);
    requetes = [];
    for (const f of [FERME, VOISINE]) {
      base.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, '{"latitude":44,"longitude":1.5}', '{"longueur":"m","masse":"kg"}')`, [f, f]);
    }
    base.recevoir(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    base.recevoir(`INSERT INTO zone (id, ferme_id, nom, zone_parente_id, type_abri, supprime_le) VALUES (?, ?, 'Z', NULL, 'serre', NULL)`, [ZONE, FERME]);
    for (let i = 0; i < 80; i++) {
      // Une planche sur quatre n'est pas encore placée.
      base.recevoir(
        `INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, actif_du, remplace, placement_x_m, placement_y_m, orientation_deg, supprime_le)
         VALUES (?, ?, ?, ?, 'planche', 30, 0.8, '2020-01-01', '[]', ?, ?, ?, NULL)`,
        [planche(i), FERME, ZONE, `P${String(i)}`, ...(i % 4 === 0 ? [null, null, null] : [i + 0.125, 2.5, 90])],
      );
    }
    base.recevoir(`INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, actif_du, remplace, supprime_le) VALUES (?, ?, ?, 'X', 'planche', 30, 0.8, '2020-01-01', '[]', NULL)`, [ETRANGERE, VOISINE, uuid(5)]);
  });
  afterEach(() => {
    base.fermer();
  });

  it('80 planches : l’origine lue une fois, dix requêtes au plus ; annuler remet chaque place, nulle comprise', async () => {
    const avant = places().map((l) => ({ ...(l as object), modifie_le: null }));
    const annulation = await porte().placer(Array.from({ length: 80 }, (_, i) => poser(i, 100 + i / 8)));
    expect(requetes.filter((r) => r.includes('origine_plan'))).toHaveLength(1);
    expect(requetes.length).toBeLessThanOrEqual(10);
    expect(base.lireDirect('SELECT placement_x_m, placement_y_m, orientation_deg, modifie_le FROM emplacement WHERE id = ?', [planche(3)])[0]).toEqual({ placement_x_m: 100.375, placement_y_m: -3, orientation_deg: 0, modifie_le: '2026-12-23T08:00:00.000Z' });
    expect(annulation).toHaveLength(80);
    expect(annulation[0]).toEqual({ sorte: 'emplacement', id: planche(79), placement: { x: 79.125, y: 2.5, orientation_deg: 90 } });
    requetes = [];
    await porte().placer(annulation);
    expect(requetes.length).toBeLessThanOrEqual(10);
    expect(places().map((l) => ({ ...(l as object), modifie_le: null }))).toEqual(avant);
  });

  it('la même planche deux fois dans le lot : la dernière place gagne, l’annulation remet la première', async () => {
    const annulation = await porte().placer([poser(1, 10), poser(2, 20), poser(1, 30)]);
    expect(base.lireDirect('SELECT placement_x_m AS x FROM emplacement WHERE id = ?', [planche(1)])[0]).toEqual({ x: 30 });
    await porte().placer(annulation);
    expect(base.lireDirect('SELECT placement_x_m AS x FROM emplacement WHERE id = ?', [planche(1)])[0]).toEqual({ x: 1.125 });
  });

  it.each<[string, ChangementPlacement, RegExp]>([
    ['une planche d’une autre ferme', { sorte: 'emplacement', id: ETRANGERE, placement: { x: 0, y: 0, orientation_deg: 0 } }, /introuvable dans cette ferme/],
    ['une planche inconnue', { sorte: 'emplacement', id: uuid(0x999), placement: null }, /introuvable dans cette ferme/],
    ['trop loin', { sorte: 'emplacement', id: planche(5), placement: { x: 6000, y: 0, orientation_deg: 0 } }, /5 km/],
  ])('%s au milieu du lot : refus, rien n’est écrit', async (_nom, fautive, message) => {
    const avant = places();
    await expect(porte().placer([poser(1, 10), fautive, poser(2, 20)])).rejects.toThrow(message);
    expect(places()).toEqual(avant);
  });

  it('origine effacée ou posée dans le même appel : relue, jamais tenue pour acquise', async () => {
    base.recevoir('UPDATE ferme SET origine_plan = NULL WHERE id = ?', [FERME]);
    await expect(porte().placer([poser(1, 10)])).rejects.toThrow(/point de départ/);
    base.recevoir('UPDATE emplacement SET placement_x_m = NULL, placement_y_m = NULL, orientation_deg = NULL WHERE ferme_id = ?', [FERME]);
    await porte().placer([{ sorte: 'origine', origine: { latitude: 44, longitude: 1 } }, poser(1, 10), poser(2, 20)]);
    await expect(porte().placer([poser(1, null as unknown as number), poser(2, 5)])).rejects.toThrow();
    // Tout retirer, effacer l'origine, puis poser : refusé.
    const retirer = [1, 2].map((i): ChangementPlacement => ({ sorte: 'emplacement', id: planche(i), placement: null }));
    await expect(porte().placer([poser(3, 1), { sorte: 'emplacement', id: planche(3), placement: null }, ...retirer, { sorte: 'origine', origine: null }, poser(1, 10)])).rejects.toThrow(/point de départ/);
  });

  it('une zone créée porte ses équipements d’abri ; une liste inconnue est refusée ; une zone enregistrée ne les change pas ici', async () => {
    const creer = (id: string, equipements_abri: unknown): ChangementPlacement => ({ sorte: 'zone_creation', id, valeurs: { nom: 'Grande serre', type_abri: 'serre', equipements_abri } }) as unknown as ChangementPlacement;
    await porte().placer([creer(uuid(0xa00), ['portes', 'ouvrants_lateraux'])]);
    const lue = base.lireDirect<{ equipements_abri: string }>('SELECT equipements_abri FROM zone WHERE id = ?', [uuid(0xa00)])[0];
    expect(JSON.parse(lue?.equipements_abri ?? 'null')).toEqual(['ouvrants_lateraux', 'portes']);
    await expect(porte().placer([creer(uuid(0xa01), ['turbine'])])).rejects.toThrow(/équipement/i);
    await expect(porte().placer([creer(ZONE, ['portes'])])).rejects.toThrow(/déjà enregistrée/);
  });
});
