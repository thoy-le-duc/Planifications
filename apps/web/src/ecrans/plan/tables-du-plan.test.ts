/**
 * T111 (relecture, bloquant 1) : le plan gardé en mémoire (./cache.ts) se relit quand l'une des tables qu'il lit change. Un arbre, une surface
 * ou un chemin écrit seul (saisie ou synchro) doit arriver à l'écran et à la 3D sans recharger la page.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { obtenirPlan, planEnCache, surChangement, type PlanLu } from './cache.ts';
import type { SaisonPlan } from './calculs.ts';

const uuid = (n: number): string => `0192f0c1-1115-7000-8000-${n.toString(16).padStart(12, '0')}`;
const FERME = uuid(1);
const JOUR = '2026-12-22';
const S: SaisonPlan = { id: uuid(2), nom: '2026', debut: '2026-01-01', fin: '2026-12-31' };
let base: BaseMemoire;
let porte: PorteDonnees;
/** Tables suivies par le cache, et tables que ses lectures citent. */
let suivies: readonly string[] = [];
const lues = new Set<string>();

beforeAll(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  base.recevoir(`INSERT INTO ferme (id, nom, fuseau_horaire, position, origine_plan, unites) VALUES (?, 'Ferme', 'Europe/Paris', NULL, NULL, '{}')`, [FERME]);
  base.recevoir('INSERT INTO saison (id, ferme_id, nom, debut, fin, supprime_le) VALUES (?, ?, ?, ?, ?, NULL)', [S.id, FERME, S.nom, S.debut, S.fin]);
  const reelle = creerPorte(base, { utilisateurId: uuid(3) as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  porte = {
    ...reelle,
    lire: (sql, p) => {
      for (const m of sql.matchAll(/\b(?:FROM|JOIN) ([a-z_]+)/g)) lues.add(m[1] ?? '');
      return reelle.lire(sql, p);
    },
    surveiller: (r, rappel) => {
      suivies = r.tables;
      return reelle.surveiller(r, rappel);
    },
  };
  await obtenirPlan(porte, FERME, S, JOUR);
});
afterAll(() => {
  base.fermer();
});

/** Écrit une ligne comme le ferait la synchro, et attend le plan relu. */
async function apres(sql: string, parametres: readonly unknown[]): Promise<PlanLu | null> {
  await new Promise<void>((servir, refuser) => {
    const minuterie = setTimeout(() => {
      arreter();
      refuser(new Error('le plan n’a pas été relu'));
    }, 2_500);
    const arreter = surChangement(porte, FERME, () => {
      clearTimeout(minuterie);
      arreter();
      servir();
    });
    base.recevoir(sql, parametres);
  });
  return planEnCache(porte, FERME, S, JOUR);
}
const CARRE = JSON.stringify([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }]);

describe('T111 : le plan se relit quand le décor ou les chemins changent', () => {
  it('un arbre seul, puis une surface seule, puis un chemin seul', async () => {
    const a = await apres(`INSERT INTO arbre (id, ferme_id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe, supprime_le) VALUES (?, ?, 1, 2, 3, 7, 'noyer', NULL, NULL)`, [uuid(10), FERME]);
    expect(a?.plan.arbres?.map((x) => x.id)).toEqual([uuid(10)]);
    const s = await apres(`INSERT INTO surface_plan (id, ferme_id, genre, nom, contour, supprime_le) VALUES (?, ?, 'bassin', 'Bassin', ?, NULL)`, [uuid(11), FERME, CARRE]);
    expect(s?.plan.surfaces?.map((x) => x.id)).toEqual([uuid(11)]);
    const c = await apres('INSERT INTO chemin (id, ferme_id, nom, points, largeur_m, supprime_le) VALUES (?, ?, NULL, ?, 2, NULL)', [uuid(12), FERME, CARRE]);
    expect(c?.plan.chemins?.map((x) => x.id)).toEqual([uuid(12)]);
  });

  it('garde-fou : toute table lue par le plan est suivie', () => {
    expect(lues.size).toBeGreaterThan(5);
    expect([...lues].filter((t) => !suivies.includes(t))).toEqual([]);
  });
});
