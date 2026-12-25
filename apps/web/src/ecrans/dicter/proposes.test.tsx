// @vitest-environment happy-dom
/** T143d (contre-relecture) — « Tomate en E1 ? Oui » : ce qui vient d'être dit se propose d'un bouton, et ne s'écrit jamais sans lui. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bouton, texte, toucher } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { D } from './test/ferme-dictee.ts';
import { bancSaisies, dicter, ecrits, problemes, S } from './test/ferme-saisies.ts';

let b: BancDicter;
beforeEach(async () => {
  b = await bancSaisies();
});
afterEach(() => {
  b.fermer();
});
const taille = { type: 'fait', tache: 'taille', espece: 'tomate', zone: 'E1', temps: 'passe' };
const vu = { type: 'observer', espece: 'tomate', zone: 'E1', nature: 'ravageur', temps: 'passe' };
const traite = { type: 'traiter', espece: 'tomate', zone: 'E1', produit: 'Success 4', dose: 2, doseUnite: 'L/ha', cible: 'thrips', temps: 'passe' };
const boutons = (i: number): string[] => [...b.ligne(i).querySelectorAll('[aria-label="Dit juste avant"] button')].map(texte);

describe('T143d : ce qui vient d’être dit, en un bouton', () => {
  for (const modele of [traite, { ...traite, espece: null, zone: null }]) {
    it(`« taillé les tomates de E1, traité au Success 4 », culture ${modele.espece === null ? 'absente' : 'rendue'} : proposée, écrite après le tap`, async () => {
      await dicter(b, 'taillé les tomates de E1, traité au Success 4, 2 litres hectare, thrips', taille, modele);
      expect(boutons(1)).toEqual(['Tomate en E1 ? Oui']);
      expect(b.bloque()).toBe(true);
      expect(texte(b.ligne(1))).not.toContain('Oui, Tomate');
      await toucher(bouton('Tomate en E1 ? Oui', b.ligne(1)));
      expect([problemes(b, 1), boutons(1)]).toEqual([[], []]);
      await b.noter();
      const traitement = ecrits(b).find((e) => e.type === 'traitement');
      expect([traitement?.serie_id, traitement?.emplacement_ids]).toEqual([S.sTomate, [D.planches[0], D.planches[1]]]);
    });
  }
  it('« vu des pucerons sur les tomates de E1, traité… » : le motif aussi', async () => {
    await dicter(b, 'vu des pucerons sur les tomates de E1, traité au Success 4, 2 litres hectare', vu, { ...traite, cible: 'pucerons' });
    expect(boutons(1)).toEqual(['Tomate en E1 ? Oui', 'Contre les pucerons ? Oui']);
    await toucher(bouton('Contre les pucerons ? Oui', b.ligne(1)));
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Tomate en E1 ? Oui', b.ligne(1)));
    await b.noter();
    expect(ecrits(b).find((e) => e.type === 'traitement')?.detail).toMatchObject({ cible: 'pucerons' });
  });
  it('une planche seule juste après : sa zone', async () => {
    await dicter(b, 'traité les tomates de E1 au Success 4, 2 litres hectare, thrips, désherbé la planche 1', traite, { type: 'fait', tache: 'désherbage', espece: 'tomate', zone: 'E1', planches: ['1'], temps: 'passe' });
    expect(boutons(1)).toEqual(['Tomate en E1, P1 ? Oui']);
    expect(b.bloque()).toBe(true);
    await toucher(bouton('Tomate en E1, P1 ? Oui', b.ligne(1)));
    await b.noter();
    expect(ecrits(b).find((e) => e.type === 'intervention')?.emplacement_ids).toEqual([D.planches[0]]);
  });
  it('deux cultures juste avant : laquelle ? Rien n’est proposé', async () => {
    await dicter(b, 'taillé les tomates de E1 et les fraises du tunnel 2, traité au Success 4, 2 litres hectare, thrips', taille, { ...taille, espece: 'fraise', zone: 'Tunnel 2' }, { ...traite, espece: null, zone: null });
    expect(boutons(2)).toEqual([]);
    expect(b.bloque()).toBe(true);
  });
});
