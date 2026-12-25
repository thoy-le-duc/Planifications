/** Tests d'acceptation T143 — registre unique des outils et dates relatives. Contrat : ./test/contrat.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { charger } from './test/charger.ts';
import { NOMS_QUESTIONS, type Outil } from './test/contrat.ts';

interface Module {
  readonly OUTILS: readonly Outil[];
  readonly periodeDite: (quand: string | null | undefined, aujourdhui: string) => { du: string; au: string } | null;
}
const charge = () => charger<Module>('../index.ts', 'le registre des outils', ['OUTILS', 'periodeDite']);

describe('T143 : registre unique', () => {
  let m: Module;
  beforeAll(async () => {
    m = await charge();
  });

  it('les cinq questions, chacune une fois, toutes en lecture', () => {
    const noms = m.OUTILS.map((o) => o.nom);
    expect(new Set(noms).size, 'noms uniques').toBe(noms.length);
    for (const nom of NOMS_QUESTIONS) expect(m.OUTILS.find((o) => o.nom === nom)?.acces, nom).toBe('lecture');
  });

  it('chaque outil : description, schéma fermé de chaînes, aucune entrée de ferme ni d’identifiant, fonction', () => {
    for (const o of m.OUTILS) {
      expect(o.description.length, o.nom).toBeGreaterThan(20);
      expect(['lecture', 'ecriture'], o.nom).toContain(o.acces);
      expect([o.entree.type, o.entree.additionalProperties], o.nom).toEqual(['object', false]);
      for (const [cle, p] of Object.entries(o.entree.properties)) {
        expect(p.type, `${o.nom}.${cle}`).toBe('string');
        expect(cle, o.nom).not.toMatch(/ferme|utilisateur|(^|_)id$|Id$/);
      }
      expect(typeof o.executer, o.nom).toBe('function');
    }
  });

  it('les entrées de chaque question', () => {
    const entrees = Object.fromEntries(m.OUTILS.map((o) => [o.nom, Object.keys(o.entree.properties).sort()]));
    expect(entrees).toMatchObject({
      place_libre: ['planche', 'quand', 'zone'],
      ce_qu_il_y_a: ['culture', 'planche', 'quand', 'zone'],
      a_faire: ['quand', 'zone'],
      total_recolte: ['culture', 'planche', 'quand', 'zone'],
      recolte_possible: ['culture', 'planche', 'quand', 'zone'],
    });
  });
});

describe('T143 : dates relatives (mercredi 2026-06-10)', () => {
  let m: Module;
  beforeAll(async () => {
    m = await charge();
  });

  it.each<[string | null, string, string]>([
    [null, '2026-06-10', '2026-06-10'],
    ['', '2026-06-10', '2026-06-10'],
    ['aujourd’hui', '2026-06-10', '2026-06-10'],
    ['demain', '2026-06-11', '2026-06-11'],
    ['hier', '2026-06-09', '2026-06-09'],
    ['cette semaine', '2026-06-08', '2026-06-14'],
    ['la semaine prochaine', '2026-06-15', '2026-06-21'],
    ['la semaine dernière', '2026-06-01', '2026-06-07'],
    ['semaine 15', '2026-04-06', '2026-04-12'],
    ['ce mois-ci', '2026-06-01', '2026-06-30'],
    ['le mois dernier', '2026-05-01', '2026-05-31'],
    ['le mois prochain', '2026-07-01', '2026-07-31'],
    ['le 15 juin', '2026-06-15', '2026-06-15'],
  ])('« %s » : du %s au %s', (quand, du, au) => {
    expect(m.periodeDite(quand, '2026-06-10')).toEqual({ du, au });
  });

  it('semaine prochaine au changement d’année', () => {
    expect(m.periodeDite('la semaine prochaine', '2026-12-31')).toEqual({ du: '2027-01-04', au: '2027-01-10' });
  });

  it.each(['bientôt', 'quand il fera beau', 'mardi ou jeudi'])('« %s » ne se lit pas : null, jamais aujourd’hui par défaut', (quand) => {
    expect(m.periodeDite(quand, '2026-06-10')).toBeNull();
  });
});
