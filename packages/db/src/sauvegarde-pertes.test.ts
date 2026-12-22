/**
 * T123b : pertes partielles. Une copie garde le nombre de lignes de quatre tables ; une forte baisse
 * par rapport au maximum des 30 jours de bonnes copies suspend l'effacement, comme la baisse du poids.
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CHEMIN = fileURLToPath(new URL('../../../scripts/sauvegarde/effacement.ts', import.meta.url));

interface Lignes {
  readonly ferme: number;
  readonly serie: number;
  readonly evenement: number;
  readonly emplacement: number;
}
interface Objet {
  readonly nom: string;
  readonly taille: number;
  readonly lignes?: Lignes;
}
interface Menage {
  readonly baisse: { readonly nom: string; readonly taille: number } | null;
  readonly pertes?: readonly { readonly table: string; readonly avant: number; readonly maintenant: number }[];
  readonly aEffacer: readonly string[];
}
type Prevoir = (objets: readonly Objet[], nouvelle: string, maintenant: Date) => Menage;
const { prevoirMenage: prevoir } = (await import(/* @vite-ignore */ CHEMIN)) as { prevoirMenage: Prevoir };

const MAINTENANT = new Date('2027-03-10T02:00:00Z');
const NORMAL: Lignes = { ferme: 1, serie: 120, evenement: 900, emplacement: 80 };
const jour = (ilYa: number): string => new Date(MAINTENANT.getTime() - ilYa * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
const nom = (ilYa: number): string => `planif-${jour(ilYa)}T014300Z.dump.age`;
const copie = (ilYa: number, lignes: Partial<Lignes> | null = {}, taille = 1000): Objet => ({
  nom: nom(ilYa),
  taille,
  ...(lignes === null ? {} : { lignes: { ...NORMAL, ...lignes } }),
});
const nuits = (de: number, a: number, lignes: Partial<Lignes> | null = {}): Objet[] =>
  Array.from({ length: a - de + 1 }, (_, i) => copie(de + i, lignes));
const juger = (nouvelle: Objet, avant: readonly Objet[]): Menage => prevoir([nouvelle, ...avant], nouvelle.nom, MAINTENANT);

describe('T123b : nombre de lignes', () => {
  it('toutes les séries effacées, poids presque inchangé (74 %) : perte vue, rien à effacer', () => {
    const plan = juger(copie(0, { serie: 0 }, 740), nuits(1, 40));
    expect(plan.pertes).toEqual([{ table: 'serie', avant: 120, maintenant: 0 }]);
    expect(plan.aEffacer).toEqual([]);
  });

  it('ferme recréée dans une base vidée : autant de fermes, plus rien dedans', () => {
    const plan = juger(copie(0, { serie: 0, evenement: 0, emplacement: 0 }), nuits(1, 40));
    expect(plan.pertes?.map(({ table }) => table)).toEqual(['serie', 'evenement', 'emplacement']);
  });

  it.each([
    ['petite ferme, 6 séries puis 4', { serie: 6 }, { serie: 4 }],
    ['petite ferme, 9 séries de moins', { serie: 14 }, { serie: 5 }],
    ['une saison sur cinq nettoyée à la main', { serie: 500 }, { serie: 400 }],
    ['un quart pile', { emplacement: 80 }, { emplacement: 60 }],
    ['4 séries puis aucune (début de saisie)', { serie: 4 }, { serie: 0 }],
    ['rien ne baisse', {}, { serie: 130, evenement: 950 }],
  ])('pas d’alerte : %s', (_, avant, apres) => {
    const plan = juger(copie(0, apres), nuits(1, 40, avant));
    expect(plan.pertes).toBeUndefined();
    expect(plan.baisse).toBeNull();
    expect(plan.aEffacer.length).toBeGreaterThan(0);
  });

  it.each([
    ['plus d’un quart et au moins 10 lignes', { emplacement: 80 }, { emplacement: 59 }, 'emplacement'],
    ['petite table tombée à zéro', { serie: 5 }, { serie: 0 }, 'serie'],
    ['une ferme sur deux : jamais effacée par l’appli', { ferme: 2 }, { ferme: 1 }, 'ferme'],
    ['un seul événement : le journal ne fait que grandir', { evenement: 900 }, { evenement: 899 }, 'evenement'],
  ])('alerte : %s', (_, avant, apres, table) => {
    expect(juger(copie(0, apres), nuits(1, 40, avant)).pertes?.map((p) => p.table)).toEqual([table]);
  });

  it('paliers 1000 → 550 → 300, en lignes : vus, même un par un', () => {
    expect(juger(copie(0, { serie: 550 }), nuits(1, 20, { serie: 1000 })).pertes?.[0]).toMatchObject({ avant: 1000, maintenant: 550 });
    const plan = juger(copie(0, { serie: 300 }), [copie(1, { serie: 550 }), ...nuits(2, 20, { serie: 1000 })]);
    expect(plan.pertes?.[0]).toMatchObject({ avant: 1000, maintenant: 300 });
    // Petits paliers sous le seuil : c'est le maximum de 30 jours qui compte, pas la veille.
    const lent = [800, 850, 900, 950, 1000].map((serie, i) => copie(i + 1, { serie }));
    expect(juger(copie(0, { serie: 740 }), lent).pertes?.[0]).toMatchObject({ avant: 1000, maintenant: 740 });
  });

  it('paliers 1000 → 550 → 300, en poids : comparé au maximum des 30 jours', () => {
    const plan = juger(copie(0, null, 300), [copie(1, null, 550), ...nuits(2, 20, null)]);
    expect(plan.baisse).toEqual({ nom: nom(2), taille: 1000 });
    expect(plan.aEffacer).toEqual([]);
  });

  it('alerte ignorée deux mois : toujours rouge, les bonnes copies ne partent jamais', () => {
    const plan = juger(copie(0, { serie: 0 }), [...nuits(1, 60, { serie: 0 }), ...nuits(61, 95)]);
    expect(plan.pertes?.[0]).toMatchObject({ avant: 120 });
    expect(plan.aEffacer).toEqual([]);
  });

  it('un maximum de plus de 30 jours ne compte plus, si les copies suivantes étaient bonnes', () => {
    expect(juger(copie(0, { serie: 80 }), [...nuits(1, 40, { serie: 100 }), ...nuits(41, 50, { serie: 130 })]).pertes).toBeUndefined();
  });

  it('copies d’avant T123b, sans comptage : ni alerte ni blocage, elles s’effacent à leur tour', () => {
    const plan = juger(copie(0, { serie: 3 }), nuits(1, 40, null));
    expect(plan.pertes).toBeUndefined();
    expect(plan.aEffacer).toContain(nom(40));
    expect(juger(copie(0, { serie: 0 }), [copie(1, null), ...nuits(2, 10)]).pertes?.[0]).toMatchObject({ avant: 120 });
  });

  it('nuits sans comptage après une perte : la référence reste celle des dernières copies comptées', () => {
    const plan = juger(copie(0, { serie: 0 }), [...nuits(1, 45, null), ...nuits(46, 60)]);
    expect(plan.pertes?.[0]).toMatchObject({ avant: 120, maintenant: 0 });
  });

  it.each(['', '.txt', '.txt.txt', '.TXT', '.rtf'])('baisse voulue, témoin « …AAAAMMJJ%s » : accepté', (suffixe) => {
    const temoin = { nom: `planif-baisse-voulue-${jour(1)}${suffixe}`, taille: 5 };
    const plan = juger(copie(0, { serie: 0 }, 300), [temoin, copie(1, { serie: 0 }, 300), ...nuits(2, 45)]);
    expect(plan).toMatchObject({ baisse: null });
    expect(plan.pertes).toBeUndefined();
    expect(plan.aEffacer).toContain(nom(45));
  });
});
