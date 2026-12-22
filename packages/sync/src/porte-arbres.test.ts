/**
 * Tests d'acceptation T111 — la porte écrit les arbres et les surfaces du plan, mêmes règles que les chemins (T61).
 *
 * ── Contrat : `porte.placer` accepte deux sortes de changement de plus ──
 *   { sorte: 'arbre',        id, valeurs: { x_m?, y_m?, rayon_m?, hauteur_m?, sorte?, groupe?, supprime_le? } }
 *   { sorte: 'surface_plan', id, valeurs: { genre?, nom?, contour?: {x, y}[], supprime_le? } }
 * Création (id inconnu) : `groupe` absent vaut null ; annuler = suppression douce ; annuler une modification = les valeurs
 * d'avant. `contour` rangé en texte JSON, au format de validerContour. Une seule transaction, tout ou rien.
 * Rejet, rien d'écrit : non gérant ; règles du cœur ; ligne d'une autre ferme ; sans origine du plan ; origine déplacée tant
 * qu'un arbre ou une surface vivants existent ; plus de 2 000 arbres VIVANTS dans la ferme à la fin de l'appel (message qui dit
 * « 2 000 arbres »).
 */
import { type Id } from '@planif/core';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerBaseMemoire, type BaseMemoire } from './test/base-memoire.ts';
import { chargerSync, type ModuleSync } from './test/contrat.ts';

interface Changement {
  readonly sorte: string;
  readonly id?: string;
  readonly valeurs?: Record<string, unknown>;
  readonly origine?: { readonly latitude: number; readonly longitude: number } | null;
}
type Placer = (c: readonly Changement[]) => Promise<readonly Changement[]>;

const id = (n: number) => `0192f0c1-1111-7cc3-9b1e-${n.toString(16).padStart(12, '0')}`;
const GERANT = id(0x1) as Id<'Utilisateur'>;
const EQUIPIER = id(0x2) as Id<'Utilisateur'>;
const FERME = id(0x10) as Id<'Ferme'>;
const VOISINE = id(0x11);
const ARBRE_VOISIN = id(0x20);
const SURFACE_VOISINE = id(0x21);
const NEUF = (n: number) => id(0x10000 + n);
const INSTANT = new Date('2026-12-22T06:00:00.000Z');
const ORIGINE = { latitude: 44, longitude: 1.5 };
const carre = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
const valeursArbre = (o: Record<string, unknown> = {}) => ({ x_m: 1, y_m: 2, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', ...o });
const arbre = (n: number, o: Record<string, unknown> = {}): Changement => ({ sorte: 'arbre', id: NEUF(n), valeurs: valeursArbre(o) });
const surface = (n: number, o: Record<string, unknown> = {}): Changement => ({ sorte: 'surface_plan', id: NEUF(n), valeurs: { genre: 'bassin', nom: 'Bassin A', contour: carre, ...o } });

describe('T111 : la porte écrit arbres et surfaces', () => {
  let sync: ModuleSync;
  let base: BaseMemoire;

  beforeAll(async () => {
    sync = await chargerSync();
  });

  beforeEach(() => {
    base = creerBaseMemoire(sync.SCHEMA_LOCAL);
    for (const [f, nom] of [[FERME, 'Ferme d’essai'], [VOISINE, 'Ferme voisine']] as const) {
      base.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, ?, 'Europe/Paris', NULL, ?, '{"longueur":"m","masse":"kg"}')`, [f, nom, JSON.stringify(ORIGINE)]);
    }
    base.recevoir(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m1', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, FERME]);
    base.recevoir(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m2', ?, ?, 'equipier', 'accepte', NULL)`, [EQUIPIER, FERME]);
    base.recevoir(`INSERT INTO membre (id, utilisateur_id, ferme_id, role, etat, supprime_le) VALUES ('m3', ?, ?, 'gerant', 'accepte', NULL)`, [GERANT, VOISINE]);
    base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, 1, 2, 4, 9, 'noyer', NULL, NULL)`, [ARBRE_VOISIN, VOISINE]);
    base.recevoir(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour, supprime_le) VALUES (?, ?, 'cour', 'Cour voisine', ?, NULL)`, [SURFACE_VOISINE, VOISINE, JSON.stringify(carre)]);
  });

  afterEach(() => {
    base.fermer();
  });

  const placer = (c: readonly Changement[], utilisateurId: Id<'Utilisateur'> = GERANT): Promise<readonly Changement[]> => {
    const porte = sync.creerPorte(base, { utilisateurId, fermeId: FERME, maintenant: () => INSTANT });
    return (porte as unknown as { placer: Placer }).placer(c);
  };
  const lignes = (table: string, f: string = FERME) => base.lireDirect<Record<string, unknown>>(`SELECT * FROM ${table} WHERE ferme_id = ? ORDER BY id`, [f]);
  const vivants = (table = 'arbre') => lignes(table).filter((l) => l.supprime_le === null);
  const tout = () => ['arbre', 'surface_plan'].map((t) => base.lireDirect(`SELECT * FROM ${t} ORDER BY id`));
  async function rejete(c: readonly Changement[], attendu: RegExp, qui: Id<'Utilisateur'> = GERANT): Promise<void> {
    const avant = tout();
    await expect(placer(c, qui)).rejects.toThrow(attendu);
    expect(tout(), 'rien n’est écrit').toEqual(avant);
  }
  const remplir = (n: number, f: string = FERME, supprime: string | null = null, debut = 0): void => {
    for (let i = 0; i < n; i++) base.recevoir(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, ?, 0, 1, 2, 'arbuste', NULL, ?)`, [NEUF(50_000 + debut + i), f, i, supprime]);
  };

  it('pose un arbre et un bassin : écrits dans la ferme de la porte ; l’annulation est une suppression douce', async () => {
    const annuler = await placer([arbre(1, { groupe: 'Rangée A' }), surface(2)]);
    expect(vivants()).toEqual([expect.objectContaining({ id: NEUF(1), ferme_id: FERME, x_m: 1, y_m: 2, rayon_m: 4, hauteur_m: 9, sorte: 'noyer', groupe: 'Rangée A' })]);
    const s = vivants('surface_plan');
    expect(s).toEqual([expect.objectContaining({ genre: 'bassin', nom: 'Bassin A' })]);
    expect(JSON.parse(String(s[0]?.contour))).toEqual(carre);
    await placer(annuler);
    expect(vivants()).toEqual([]);
    expect(vivants('surface_plan')).toEqual([]);
    expect(lignes('arbre')[0]?.supprime_le).toBe(INSTANT.toISOString());
  });

  it('déplacer puis retirer un arbre : l’annulation rend la position et l’arbre', async () => {
    await placer([arbre(1)]);
    const deplacement = await placer([{ sorte: 'arbre', id: NEUF(1), valeurs: { x_m: 7, y_m: 8 } }]);
    expect(vivants()[0]).toMatchObject({ x_m: 7, y_m: 8, rayon_m: 4 });
    await placer(deplacement);
    expect(vivants()[0]).toMatchObject({ x_m: 1, y_m: 2 });
    const retrait = await placer([{ sorte: 'arbre', id: NEUF(1), valeurs: { supprime_le: INSTANT.toISOString() } }]);
    expect(vivants()).toEqual([]);
    await placer(retrait);
    expect(vivants()).toHaveLength(1);
  });

  it.each([
    ['rayon 15,1 m', arbre(1, { rayon_m: 15.1 }), /rayon|couronne/i],
    ['hauteur 0,4 m', arbre(1, { hauteur_m: 0.4 }), /haut/i],
    ['sorte inconnue', arbre(1, { sorte: 'palmier' }), /sorte/i],
    ['à plus de 5 km', arbre(1, { x_m: 9000 }), /5 km/i],
    ['surface de 2 points', surface(1, { contour: carre.slice(0, 2) }), /point|sommet|contour/i],
    ['surface sans nom', surface(1, { nom: ' ' }), /nom/i],
    ['genre inconnu', surface(1, { genre: 'mare' }), /bassin|genre/i],
  ])('règles du cœur : %s, rien d’écrit', async (_c, changement, attendu) => {
    await rejete([arbre(9), changement], attendu);
  });

  it('équipier : rejet', async () => {
    await rejete([arbre(1)], /gérant/i, EQUIPIER);
    await rejete([surface(1)], /gérant/i, EQUIPIER);
  });

  it('isolement : un arbre ou une surface d’une autre ferme ne se modifie pas, et sa ferme ne change pas', async () => {
    await rejete([{ sorte: 'arbre', id: ARBRE_VOISIN, valeurs: { x_m: 50 } }], /introuvable/i);
    await rejete([{ sorte: 'surface_plan', id: SURFACE_VOISINE, valeurs: { supprime_le: INSTANT.toISOString() } }], /introuvable/i);
    await placer([arbre(1)]);
    await rejete([{ sorte: 'arbre', id: NEUF(1), valeurs: { ferme_id: VOISINE } }], /inconnue|ferme/i);
    expect(lignes('arbre', VOISINE)).toHaveLength(1);
  });

  it('sans origine du plan : ni arbre ni surface', async () => {
    base.recevoir(`UPDATE ferme SET origine_plan = NULL WHERE id = ?`, [FERME]);
    await rejete([arbre(1)], /origine|départ/i);
    await rejete([surface(1)], /origine|départ/i);
  });

  it.each([arbre(1), surface(1)])('origine figée tant qu’un élément vivant existe (%o)', async (c) => {
    await placer([c]);
    await rejete([{ sorte: 'origine', origine: { latitude: 45, longitude: 2 } }], /origine|départ/i);
  });

  it('2 000 arbres vivants au plus : le 2 000e passe, le 2 001e non ; les retirés et ceux d’une autre ferme ne comptent pas', async () => {
    remplir(1999);
    remplir(30, FERME, INSTANT.toISOString(), 3000);
    remplir(30, VOISINE, null, 4000);
    await placer([arbre(1)]);
    expect(vivants()).toHaveLength(2000);
    await rejete([arbre(2)], /2\s?000 arbres/);
    // Rétablir un arbre retiré compte aussi.
    await rejete([{ sorte: 'arbre', id: NEUF(53_000), valeurs: { supprime_le: null } }], /2\s?000 arbres/);
    // Retirer puis poser dans le même appel : permis.
    await placer([{ sorte: 'arbre', id: NEUF(1), valeurs: { supprime_le: INSTANT.toISOString() } }, arbre(2)]);
    expect(vivants()).toHaveLength(2000);
  });

  it('1 999 arbres, deux d’un coup : tout est refusé', async () => {
    remplir(1999);
    await rejete([arbre(1), arbre(2)], /2\s?000 arbres/);
  });

  it('171 arbres, 3 bassins et 3 cours en un appel, annulés en un geste', async () => {
    const changements = [
      ...Array.from({ length: 171 }, (_, i) => arbre(100 + i, { x_m: i })),
      ...Array.from({ length: 6 }, (_, i) => surface(400 + i, { genre: i < 3 ? 'bassin' : 'cour', nom: `Surface ${String(i)}` })),
    ];
    const annuler = await placer(changements);
    expect([vivants().length, vivants('surface_plan').length]).toEqual([171, 6]);
    await placer(annuler);
    expect([vivants().length, vivants('surface_plan').length]).toEqual([0, 0]);
  });
});
