/**
 * T123, relecture : une copie qui a fondu ne fait pas effacer les bonnes (scripts/sauvegarde/effacement.ts).
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CHEMIN = fileURLToPath(new URL('../../../scripts/sauvegarde/effacement.ts', import.meta.url));

interface Objet {
  readonly nom: string;
  readonly taille: number;
}
interface Menage {
  readonly baisse: { readonly nom: string; readonly taille: number } | null;
  readonly aEffacer: readonly string[];
}
type Prevoir = (objets: readonly Objet[], nouvelle: string, maintenant: Date) => Menage;

async function prevoir(): Promise<Prevoir> {
  const module = (await import(/* @vite-ignore */ CHEMIN)) as { prevoirMenage?: unknown };
  expect(typeof module.prevoirMenage).toBe('function');
  return module.prevoirMenage as Prevoir;
}

const MAINTENANT = new Date('2027-02-10T02:00:00Z');
const jour = (ilYa: number): string => new Date(MAINTENANT.getTime() - ilYa * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
const copie = (ilYa: number, taille: number): Objet => ({ nom: `planif-${jour(ilYa)}T014300Z.dump.age`, taille });
const nom = (ilYa: number): string => copie(ilYa, 0).nom;
/** 40 nuits de copies de 1000 octets, jusqu'à il y a `jusque` jours. */
const nuits = (jusque: number): Objet[] => Array.from({ length: 40 }, (_, i) => copie(i + jusque, 1000));

describe('T123 : prevoirMenage', () => {
  it('taille habituelle : la règle des 30 jours s’applique', async () => {
    const plan = (await prevoir())([copie(0, 990), ...nuits(1)], nom(0), MAINTENANT);
    expect(plan.baisse).toBeNull();
    expect(plan.aEffacer).toEqual([40, 39, 38, 37, 36, 35, 34, 33, 32, 31, 30].map(nom));
  });

  it('première copie : rien à comparer', async () => {
    expect((await prevoir())([copie(0, 10)], nom(0), MAINTENANT)).toEqual({ baisse: null, aEffacer: [] });
  });

  it('moitié pile : acceptée ; en dessous : baisse, rien à effacer', async () => {
    const menage = await prevoir();
    expect(menage([copie(0, 500), ...nuits(1)], nom(0), MAINTENANT).baisse).toBeNull();
    expect(menage([copie(0, 499), ...nuits(1)], nom(0), MAINTENANT)).toEqual({ baisse: { nom: nom(1), taille: 1000 }, aEffacer: [] });
  });

  it('nuits suivantes : toujours comparées à la dernière bonne copie, pas à la copie qui a fondu', async () => {
    const plan = (await prevoir())([copie(0, 310), copie(1, 300), copie(2, 300), ...nuits(3)], nom(0), MAINTENANT);
    expect(plan).toEqual({ baisse: { nom: nom(3), taille: 1000 }, aEffacer: [] });
  });

  it('données revenues : le ménage reprend, et la copie qui a fondu ne compte pas parmi les 7 dernières', async () => {
    const objets = [copie(0, 1000), copie(1, 300), ...[40, 50, 60, 70, 80, 90, 100].map((j) => copie(j, 1000))];
    const plan = (await prevoir())(objets, nom(0), MAINTENANT);
    expect(plan.baisse).toBeNull();
    expect(plan.aEffacer).toEqual([nom(100)]);
  });

  it('une vieille copie qui a fondu finit par partir', async () => {
    const plan = (await prevoir())([copie(0, 1000), copie(41, 300), copie(42, 1000)], nom(0), MAINTENANT);
    expect(plan.aEffacer).toEqual([nom(41)]);
  });

  it.each(['', '.txt'])('baisse voulue, fichier témoin « planif-baisse-voulue-AAAAMMJJ%s » : le ménage reprend', async (suffixe) => {
    const objets = [copie(0, 310), copie(1, 300), ...nuits(2), { nom: `planif-baisse-voulue-${jour(1)}${suffixe}`, taille: 0 }];
    const plan = (await prevoir())(objets, nom(0), MAINTENANT);
    expect(plan.baisse).toBeNull();
    expect(plan.aEffacer[0]).toBe(nom(41));
    expect(plan.aEffacer).not.toContain(objets.at(-1)?.nom);
  });

  it('témoin : ne couvre pas une baisse suivante ; futur ou mal daté, il est ignoré', async () => {
    const menage = await prevoir();
    const temoin = (texte: string): Objet => ({ nom: `planif-baisse-voulue-${texte}`, taille: 0 });
    expect(menage([copie(0, 100), copie(1, 300), ...nuits(2), temoin(jour(1))], nom(0), MAINTENANT).baisse?.nom).toBe(nom(1));
    for (const date of [jour(-1), '20270230', 'demain']) {
      expect(menage([copie(0, 300), ...nuits(1), temoin(date)], nom(0), MAINTENANT).baisse?.nom, date).toBe(nom(1));
    }
  });

  it('nouvelle copie absente de la liste : erreur, plutôt que d’effacer à l’aveugle', async () => {
    const menage = await prevoir();
    expect(() => menage(nuits(1), nom(0), MAINTENANT)).toThrow();
  });
});
