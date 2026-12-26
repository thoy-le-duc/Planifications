// @vitest-environment happy-dom
/** T154 — préparer un arrachage ou une correction : ce que l'écran et la dictée écrivent, et leur annulation. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { FERME } from '../serie/test/ferme-serie.ts';
import { creerBanc, verifierOrdres, type Banc, type Ligne } from '../serie/test/outils.ts';
import { ordresPlantation, PlantationChangee, preparerArrachages, preparerCorrection } from './ecritures.ts';

let b: Banc;
let id = '';
const rang = (i: number): string => A.rangs[i] ?? '';
beforeEach(async () => {
  b = await creerBanc();
  await ajouterAsperges(b.base);
  const p = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: 300, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: [0, 1, 2, 3].map((i) => ({ id: rang(i), longueurM: 30 })) });
  id = p.id;
  await b.porte.ecrireEnsemble(p.ordres);
  b.remiseAZero();
});
afterEach(() => {
  b.base.fermer();
});
const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? AND supprime_le IS NULL ORDER BY id', [A.asperge]);
const occupations = () => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE plantation_id IS NOT NULL AND supprime_le IS NULL AND emplacement_id IN (?, ?, ?, ?) ORDER BY emplacement_id', [0, 1, 2, 3].map(rang));
const sansHoraire = (l: readonly Ligne[]) => l.map((x) => ({ ...x, modifie_le: null }));

describe('T154 : écritures', () => {
  it('« les 2 de gauche hier, le reste aujourd’hui » : une copie, puis l’origine finie ; l’annulation rend tout', async () => {
    const avant = [sansHoraire(plantations()), sansHoraire(occupations())];
    const c = await preparerArrachages(b.porte, [
      { plantationId: id, date: '2026-09-29', emplacementIds: [rang(0), rang(1)] },
      { plantationId: id, date: '2026-09-30', emplacementIds: [rang(2), rang(3)] },
    ]);
    // L'ordre que le serveur accepte (arrachage-suites.integration.test.ts).
    const tables = (o: typeof c.ordres) => o.map(({ sql }) => (sql.startsWith('INSERT') ? 'copie' : (/^UPDATE (\w+)/.exec(sql)?.[1] ?? '')));
    expect(tables(c.ordres)).toEqual(['copie', 'occupation', 'occupation', 'occupation', 'occupation', 'plantation']);
    await b.porte.ecrireEnsemble(c.ordres);
    expect(tables(await c.retablir())).toEqual(['plantation', 'occupation', 'occupation', 'occupation', 'occupation', 'plantation']);
    const p = plantations();
    expect(p.map((x) => [x.id === id, x.date_arrachage, x.nombre_plants]).sort()).toEqual([[false, '2026-09-29', null], [true, '2026-09-30', 300]]);
    expect(occupations().map((o) => [o.plantation_id === id, o.reel_au])).toEqual([[false, '2026-09-29'], [false, '2026-09-29'], [true, '2026-09-30'], [true, '2026-09-30']]);
    await b.porte.ecrireEnsemble(await c.retablir());
    expect([sansHoraire(plantations()), sansHoraire(occupations())]).toEqual(avant);
    verifierOrdres(b);
  });

  it('corrigée entre-temps : l’annulation de l’arrachage refuse, rien n’est défait à moitié', async () => {
    const c = await preparerArrachages(b.porte, [{ plantationId: id, date: '2026-09-30', emplacementIds: [rang(0)] }]);
    await b.porte.ecrireEnsemble(c.ordres);
    const [o] = occupations();
    await b.base.writeTransaction((tx) => tx.execute('UPDATE occupation SET reel_au = ? WHERE id = ?', ['2026-09-01', o?.id ?? '']));
    await expect(c.retablir()).rejects.toThrow(PlantationChangee);
  });

  it('la même planche deux fois, ou déjà arrachée ailleurs : refusé, rien de préparé', async () => {
    const demande = { plantationId: id, date: '2026-09-30', emplacementIds: [rang(0)] };
    await expect(preparerArrachages(b.porte, [demande, demande])).rejects.toThrow(PlantationChangee);
  });

  it('la variété seule : les occupations ne sont pas touchées', async () => {
    const c = await preparerCorrection(b.porte, id, { nombrePlants: 280 }, '2026-09-30');
    expect(c.ordres).toHaveLength(1);
    await b.porte.ecrireEnsemble(c.ordres);
    expect(plantations()[0]?.nombre_plants).toBe(280);
  });

  it('reportée à plus tard : plus de début réel ; après l’arrachage : refusé', async () => {
    const c = await preparerCorrection(b.porte, id, { datePlantation: '2027-03-15', precisionDate: 'jour' }, '2026-09-30');
    await b.porte.ecrireEnsemble(c.ordres);
    expect(occupations().map((o) => [o.prevu_du, o.reel_du])).toEqual(Array(4).fill(['2027-03-15', null]));
    await b.porte.ecrireEnsemble(await c.retablir());
    const a = await preparerArrachages(b.porte, [{ plantationId: id, date: '2020-06-01', emplacementIds: [0, 1, 2, 3].map(rang) }]);
    await b.porte.ecrireEnsemble(a.ordres);
    await expect(preparerCorrection(b.porte, id, { datePlantation: '2021-01-01', precisionDate: 'annee' }, '2026-09-30')).rejects.toThrow('apres_arrachage');
  });
});

describe('T161 : une récolte sans campagne compte aussi', () => {
  it('la date de plantation ne passe pas après une récolte notée sur ses planches', async () => {
    await b.base.writeTransaction((tx) =>
      tx.execute(
        `INSERT INTO evenement (id, ferme_id, type, date, horodatage, serie_id, campagne_id, emplacement_ids, detail) VALUES ('0192f0c1-6164-7000-8000-000000000001', ?, 'recolte', '2020-04-10', '2020-04-10T07:00:00.000Z', NULL, NULL, ?, '{"quantite":30,"unite":"kg"}')`,
        [FERME, JSON.stringify([rang(1)])],
      ),
    );
    await expect(preparerCorrection(b.porte, id, { datePlantation: '2021-01-01', precisionDate: 'annee' }, '2026-09-30')).rejects.toThrow('apres_recolte');
  });
});
