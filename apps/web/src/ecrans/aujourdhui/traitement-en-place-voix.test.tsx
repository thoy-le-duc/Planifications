// @vitest-environment happy-dom
/** T176, règle 3 : dicter un traitement sur une culture dont la fin est passée donne la même culture. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { D } from '../dicter/test/ferme-dictee.ts';
import { JOUR, type BancDicter } from '../dicter/test/banc.tsx';
import { texte } from '../serie/test/outils.ts';
import { bancSaisies, dicter, ecrits, problemes, S } from '../dicter/test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
  // Fin prévue le 15 septembre, pas d'arrachage noté ; aujourd'hui le 30.
  await b.b.base.execute('UPDATE serie SET prevu_debut_recolte = ?, prevu_fin_recolte = ? WHERE id = ?', ['2026-09-01', '2026-09-15', S.sTomate]);
  await b.b.base.execute('UPDATE occupation SET prevu_au = ? WHERE serie_id = ?', ['2026-09-15', S.sTomate]);
  b.b.remiseAZero();
});
afterEach(() => {
  b.fermer();
});

it('« traité les tomates de E1 » : la série, ses deux planches, sans rien à corriger', async () => {
  await dicter(b, 'traité les tomates de E1 à la bouillie bordelaise, 2 kilos hectare, mildiou', { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' });
  expect(problemes(b)).toEqual([]);
  await b.noter();
  expect(ecrits(b)).toEqual([
    {
      type: 'traitement', date: JOUR, source: 'voix', serie_id: S.sTomate, campagne_id: null, emplacement_ids: [D.planches[0], D.planches[1]], note: null, remplace_sorte: null,
      detail: { produitPhytoId: S.bordelaise, dose: { valeur: 2, unite: 'kg/ha' }, surfaceTraiteeM2: 48, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-10-21' },
    },
  ]);
});

it('fin passée depuis plus d’un an : pas proposée, et le message dit pourquoi', async () => {
  await b.b.base.execute('UPDATE serie SET prevu_debut_recolte = ?, prevu_fin_recolte = ? WHERE id = ?', ['2025-09-01', '2025-09-15', S.sTomate]);
  await b.b.base.execute('UPDATE occupation SET prevu_du = ?, prevu_au = ? WHERE serie_id = ?', ['2025-06-01', '2025-09-15', S.sTomate]);
  await dicter(b, 'traité les tomates de E1 à la bouillie bordelaise, 2 kilos hectare, mildiou', { type: 'traiter', zone: 'E1', espece: 'tomate', produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' });
  expect(problemes(b)).toContain('culture_introuvable');
  expect(texte(b.ligne())).toContain('Tomate : culture finie depuis plus d’un an, pas proposée. Notez son arrachage dans Planches.');
});
