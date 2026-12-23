/**
 * Tests d'acceptation T135 : les trajets, les éclairages et leur préparation par petits morceaux.
 *
 * ── Contrat ──
 *   circulation.ts : `etapesCirculation(entree, graine)` : un générateur qui rend la main entre deux étapes et finit sur la circulation ;
 *     `genererCirculation` rend exactement la même chose, d'un trait.
 *   preparation-ferme.ts : `parTranches(travail, auRepos, suite)` avance le générateur pendant les temps libres, `TRANCHE_MS` au plus
 *     avant de rendre la main, donne le résultat une seule fois, et rend de quoi l'arrêter.
 */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, SCHEMA_LOCAL } from '@planif/sync';
import { creerBaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { placerJeuT07 } from '../../../../../packages/sync/src/test/placement-t07.ts';
import { chargerPlan } from '../plan/calculs.ts';
import { SAISON_2026 } from '../plan/test/petite-ferme.ts';
import { etapesCirculation, genererCirculation, type Circulation } from './circulation.ts';
import { parTranches, TRANCHE_MS } from './preparation-ferme.ts';
import { versScene } from './scene.ts';

/** Au millimètre près. */
const empreinte = (c: Circulation): string =>
  createHash('sha256').update(JSON.stringify(c, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 || 0 : v))).digest('hex').slice(0, 16);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T135 : les trajets par étapes', () => {
  it('T07 placée : les mêmes trajets qu’avant T135, d’un trait ou par étapes, en vingt étapes au moins', async () => {
    const base = creerBaseMemoire(SCHEMA_LOCAL);
    try {
      const jeu = await remplirJeuT07(base);
      await placerJeuT07(base, jeu.principale.fermeId);
      const porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
      const scene = versScene(await chargerPlan(porte, jeu.principale.fermeId, { saison: SAISON_2026, aujourdhui: '2026-06-10' }), 0);
      const dUnTrait = genererCirculation(scene, jeu.principale.fermeId);
      // Relevée sur le moteur d'avant T135 (commit cb68e6a6).
      expect(empreinte(dUnTrait)).toBe('7d4df5f7fa00c875');
      const travail = etapesCirculation(scene, jeu.principale.fermeId);
      let etapes = 0;
      let pas = travail.next();
      while (pas.done !== true) {
        etapes += 1;
        pas = travail.next();
      }
      expect(pas.value).toEqual(dUnTrait);
      expect(etapes).toBeGreaterThanOrEqual(20);
    } finally {
      base.fermer();
    }
  });

  it('sans chemin : fini tout de suite, personne', () => {
    expect(etapesCirculation({ socles: [], volumes: [], batiments: [] }, 'g').next()).toEqual({ done: true, value: { trajets: [], vehicules: [], route: null } });
  });
});

describe('T135 : le travail par tranches', () => {
  /** Des temps libres à la main : `file` tient les appels en attente. */
  function banc(): { file: (() => void)[]; auRepos: (t: () => void) => () => void; avancer: (ms: number) => void } {
    let heure = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => heure);
    const file: (() => void)[] = [];
    return {
      file,
      auRepos: (t) => {
        file.push(t);
        return () => {
          const i = file.indexOf(t);
          if (i >= 0) file.splice(i, 1);
        };
      },
      avancer: (ms) => {
        heure += ms;
      },
    };
  }

  it('rien n’est calculé tout de suite ; chaque tranche rend la main, et le résultat arrive une fois', () => {
    const { file, auRepos, avancer } = banc();
    let faites = 0;
    function* travail(): Generator<undefined, string> {
      for (let i = 0; i < 10; i += 1) {
        avancer(TRANCHE_MS / 2);
        faites += 1;
        yield undefined;
      }
      return 'fini';
    }
    const suite = vi.fn();
    parTranches(travail(), auRepos, suite);
    expect(faites).toBe(0);
    let tranches = 0;
    for (let t = file.shift(); t !== undefined; t = file.shift()) {
      const avant = faites;
      t();
      tranches += 1;
      expect(faites - avant, 'une tranche ne dépasse pas sa durée').toBeLessThanOrEqual(2);
    }
    expect(tranches).toBeGreaterThanOrEqual(5);
    expect(suite.mock.calls).toEqual([['fini']]);
  });

  it('au plus 8 ms par tranche : 32 ms processeur ralenti ×4', () => {
    expect(TRANCHE_MS).toBeLessThanOrEqual(8);
  });

  it('arrêté (vue fermée) : plus aucune étape, aucun résultat, même si le temps libre était déjà demandé', () => {
    const { file, auRepos, avancer } = banc();
    let faites = 0;
    let ferme = false;
    function* travail(): Generator<undefined, string> {
      try {
        for (;;) {
          avancer(TRANCHE_MS);
          faites += 1;
          yield undefined;
        }
      } finally {
        ferme = true;
      }
    }
    const suite = vi.fn();
    const arreter = parTranches(travail(), auRepos, suite);
    file.shift()?.();
    expect(faites).toBeGreaterThanOrEqual(1);
    const avant = faites;
    const enAttente = [...file];
    arreter();
    expect(file, 'le temps libre demandé est rendu').toHaveLength(0);
    for (const t of enAttente) t();
    expect(faites).toBe(avant);
    expect(ferme).toBe(true);
    expect(suite).not.toHaveBeenCalled();
  });
});
