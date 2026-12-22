/**
 * T123 : la règle d'effacement des sauvegardes (scripts/sauvegarde/CONTRAT.md, « Effacement »).
 * 30 jours, jamais les 7 dernières réussies, jamais un fichier étranger.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CHEMIN = fileURLToPath(new URL('../../../scripts/sauvegarde/effacement.ts', import.meta.url));

type Regle = (noms: readonly string[], maintenant: Date) => string[];

async function regle(): Promise<Regle> {
  expect(existsSync(CHEMIN), 'scripts/sauvegarde/effacement.ts absent').toBe(true);
  const module = (await import(/* @vite-ignore */ CHEMIN)) as { sauvegardesAEffacer?: unknown };
  expect(typeof module.sauvegardesAEffacer).toBe('function');
  return module.sauvegardesAEffacer as Regle;
}

const MAINTENANT = new Date('2026-12-22T02:00:00Z');
const JOUR = 86_400_000;

/** Nom de la sauvegarde faite `ms` millisecondes avant maintenant. */
function ilYa(ms: number): string {
  const d = new Date(MAINTENANT.getTime() - ms).toISOString();
  return `planif-${d.slice(0, 19).replace(/[-:]/g, '')}Z.dump.age`;
}
const jours = (...n: number[]): string[] => n.map((j) => ilYa(j * JOUR));
const suite = (de: number, a: number): number[] => Array.from({ length: a - de + 1 }, (_, i) => de + i);

describe('T123 : sauvegardesAEffacer', () => {
  it('espace vide : rien', async () => {
    expect((await regle())([], MAINTENANT)).toEqual([]);
  });

  it('7 sauvegardes, toutes très vieilles : aucune n’est effacée', async () => {
    expect((await regle())(jours(100, 200, 300, 400, 500, 600, 700), MAINTENANT)).toEqual([]);
  });

  it('8 très vieilles : seule la plus ancienne part', async () => {
    expect((await regle())(jours(100, 200, 300, 400, 500, 600, 700, 800), MAINTENANT)).toEqual(jours(800));
  });

  it('30 jours pile : gardée ; 30 jours et une seconde : effacée', async () => {
    const recentes = jours(...suite(0, 6));
    const pile = ilYa(30 * JOUR);
    const passee = ilYa(30 * JOUR + 1000);
    expect((await regle())([...recentes, pile, passee], MAINTENANT)).toEqual([passee]);
  });

  it('40 nuits d’affilée : les 9 de plus de 30 jours, de la plus ancienne à la plus récente', async () => {
    expect((await regle())(jours(...suite(0, 39)), MAINTENANT)).toEqual(jours(...suite(31, 39).reverse()));
  });

  it('une par mois (pannes) : les 7 dernières restent, même vieilles de 6 mois', async () => {
    const noms = jours(...suite(1, 10).map((m) => m * 31));
    expect((await regle())(noms, MAINTENANT)).toEqual(jours(310, 279, 248));
  });

  it('moins de 30 jours : jamais effacées, même au-delà de 7 (plusieurs le même jour)', async () => {
    const noms = suite(0, 19).map((h) => ilYa(h * 3_600_000));
    expect((await regle())(noms, MAINTENANT)).toEqual([]);
  });

  it('les fichiers étrangers ne sont ni effacés ni comptés parmi les 7', async () => {
    const etrangers = [
      'notes.txt',
      'planif.dump.age',
      'planif-2025.sql',
      'planif-20250101T020000Z.dump',
      'planif-20250101T020000Z.dump.age.bak',
      'copie-planif-20250101T020000Z.dump.age',
      'archives/planif-20250101T020000Z.dump.age',
      'planif-20251301T020000Z.dump.age',
      'planif-20250230T020000Z.dump.age',
      'Planif-20250101T020000Z.dump.age',
    ];
    const efface = await regle();
    expect(efface([...etrangers, ...jours(...suite(100, 106))], MAINTENANT)).toEqual([]);
    expect(efface([...etrangers, ...jours(...suite(100, 107))], MAINTENANT)).toEqual(jours(107));
  });

  it('une date dans le futur (horloge fausse) n’est jamais effacée', async () => {
    const futures = jours(...suite(-10, -1));
    expect((await regle())(futures, MAINTENANT)).toEqual([]);
  });

  it('ne dépend pas de l’ordre reçu et ne modifie pas la liste', async () => {
    const noms = jours(500, 100, 800, 300, 200, 700, 400, 600, 900);
    const copie = [...noms];
    expect((await regle())(noms, MAINTENANT)).toEqual(jours(900, 800));
    expect(noms).toEqual(copie);
  });

  it('date du jour invalide : erreur, plutôt que d’effacer au hasard', async () => {
    const efface = await regle();
    expect(() => efface(jours(100, 200, 300, 400, 500, 600, 700, 800), new Date('pas une date'))).toThrow();
  });
});
