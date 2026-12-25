/**
 * T152 (relecture critique, points 1 et 2) — la porte n'écrit jamais ce que le serveur refuserait :
 * une transaction qui laisserait, en cours ou à venir, une culture en mètres sur une gouttière, ou en
 * pains sur une planche, est annulée en entier (`UniteImpossible`), quel que soit l'écran.
 * L'erreur porte `gerant` (rôle lu en base) et `cultures` : les lignes telles qu'elles auraient été
 * écrites. Ce qui était déjà dans ce cas ne bloque rien.
 */
import type { Id } from '@planif/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, UniteImpossible, type PorteDonnees } from './index.ts';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';

const F = 'f';
const U = 'u';
let base: BaseMemoire;
let porte: PorteDonnees;
const sql = (texte: string, p: readonly unknown[] = []) => base.writeTransaction(async (tx) => { await tx.execute(texte, [...p]); });
const emplacement = (id: string, sorte: string) => sql('INSERT INTO emplacement (id, ferme_id, code, sorte, longueur_m, nombre_pains) VALUES (?, ?, ?, ?, 30, ?)', [id, F, id.toUpperCase(), sorte, sorte === 'gouttiere' ? 30 : null]);
const occupation = (id: string, sur: string, unite: 'm' | 'pains', reelAu: string | null = null) =>
  sql('INSERT INTO occupation (id, ferme_id, emplacement_id, plantation_id, longueur_m, nombre_places, prevu_du, prevu_au, reel_du, reel_au) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, F, sur, 'pl', unite === 'm' ? 30 : null, unite === 'm' ? null : 30, '2025-03-01', '9999-12-31', '2025-03-01', reelAu]);
const lue = (id: string) => base.lireDirect<Record<string, unknown>>('SELECT reel_au, longueur_m, nombre_places FROM occupation WHERE id = ?', [id])[0];
const rouvrir = (id: string) => ({ sql: 'UPDATE occupation SET reel_au = NULL WHERE id = ?', parametres: [id] });
async function refus(p: Promise<void>): Promise<UniteImpossible> {
  const e: unknown = await p.then(() => null, (x: unknown) => x);
  if (!(e instanceof UniteImpossible)) throw new Error(`UniteImpossible attendue, reçu ${String(e)}`);
  return e;
}

beforeEach(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  porte = creerPorte(base, { utilisateurId: U as Id<'Utilisateur'>, fermeId: F as Id<'Ferme'>, maintenant: () => new Date('2026-12-24T10:00:00') });
  await sql("INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat) VALUES ('m', ?, ?, 'gerant', 'accepte')", [U, F]);
  await emplacement('g', 'gouttiere');
  await emplacement('p', 'planche');
});
afterEach(() => {
  base.fermer();
});

describe('T152 : la porte garde l’unité de chaque emplacement', () => {
  it('culture en mètres rouverte sur une gouttière : rien n’est écrit, l’erreur dit laquelle', async () => {
    await occupation('o', 'g', 'm', '2026-12-01');
    const e = await refus(porte.ecrireEnsemble([rouvrir('o')]));
    expect(e.gerant).toBe(true);
    expect(e.message).toMatch(/G.*pains/);
    expect(e.cultures).toMatchObject([{ id: 'o', emplacement_id: 'g', code: 'G', reel_au: null, longueur_m: 30, nombre_pains: 30 }]);
    expect(lue('o')).toMatchObject({ reel_au: '2026-12-01' });
  });

  it('culture en pains rouverte sur une planche : de même', async () => {
    await occupation('o', 'p', 'pains', '2026-12-01');
    expect((await refus(porte.ecrireEnsemble([rouvrir('o')]))).message).toMatch(/P.*mètres/);
  });

  it('changer la sorte d’un emplacement cultivé, dans un sens ou dans l’autre : refusé', async () => {
    await occupation('o1', 'p', 'm');
    await occupation('o2', 'g', 'pains');
    await refus(porte.ecrireEnsemble([{ sql: "UPDATE emplacement SET sorte = 'gouttiere', nombre_pains = 30 WHERE id = 'p'" }]));
    await refus(porte.ecrireEnsemble([{ sql: "UPDATE emplacement SET sorte = 'planche', nombre_pains = NULL WHERE id = 'g'" }]));
  });

  it('avec la conversion dans la même transaction : écrit', async () => {
    await occupation('o', 'g', 'm', '2026-12-01');
    await porte.ecrireEnsemble([rouvrir('o'), { sql: "UPDATE occupation SET longueur_m = NULL, nombre_places = 30 WHERE id = 'o'" }]);
    expect(lue('o')).toEqual({ reel_au: null, longueur_m: null, nombre_places: 30 });
  });

  it('équipier : l’erreur le sait et envoie vers le gérant', async () => {
    await sql("UPDATE membre SET role = 'equipier'");
    await occupation('o', 'g', 'm', '2026-12-01');
    const e = await refus(porte.ecrireEnsemble([rouvrir('o')]));
    expect(e.gerant).toBe(false);
    expect(e.message).toMatch(/[Dd]emandez au gérant/);
  });

  it('gouttière déjà en défaut : ses autres écritures passent', async () => {
    await occupation('o', 'g', 'm');
    await porte.ecrireEnsemble([{ sql: "UPDATE emplacement SET code = 'NEUF' WHERE id = 'g'" }, { sql: "UPDATE occupation SET reel_du = '2025-03-02' WHERE id = 'o'" }]);
    await porte.ecrireEnsemble([{ sql: "UPDATE occupation SET reel_au = '2026-12-01' WHERE id = 'o'" }]);
    expect(lue('o')).toMatchObject({ reel_au: '2026-12-01' });
  });
});
