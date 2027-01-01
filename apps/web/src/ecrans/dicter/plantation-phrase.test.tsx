// @vitest-environment happy-dom
/**
 * T183c — à l'écran : planter et semer suivent la phrase. Vrai écran, vraie vérification du cœur ; seule la réponse du
 * modèle est écrite à la main. Ferme : ./test/ferme-plantations.ts, aujourd'hui 2026-09-30.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { attendre, bouton, texte, toucher } from '../serie/test/outils.ts';
import type { BancDicter } from './test/banc.tsx';
import { bancPlantations, fermePlantations, T } from './test/ferme-plantations.ts';
import { dicter, type Mots } from './test/ferme-perennes.ts';

const bancs: BancDicter[] = [];
afterEach(() => {
  for (const b of bancs.splice(0)) b.fermer();
});
async function banc(): Promise<BancDicter> {
  const b = await bancPlantations();
  bancs.push(b);
  return b;
}
const salades = (planches: readonly string[] | null, plus: Mots = {}): Mots => ({ type: 'planter', espece: 'salade', zone: 'Jardin', planches, temps: 'passe', ...plus });
const dire = (b: BancDicter, phrase: string, ...modele: readonly Mots[]) => dicter(b, phrase, modele, fermePlantations());
/** Les planches des nouvelles séries encore là. */
const plantees = (b: BancDicter) =>
  b.b.base
    .lireDirect<{ emplacement_id: string }>('SELECT o.emplacement_id FROM occupation o JOIN serie s ON s.id = o.serie_id WHERE s.id <> ? AND s.supprime_le IS NULL AND o.supprime_le IS NULL AND s.cree_le > ? ORDER BY 1', [T.choux, '2026-01-01'])
    .map((l) => l.emplacement_id);

describe('l’assistant se trompe de planche', () => {
  it('la ligne suit la phrase, dit l’écart, « Valider » confirme ; « Annuler » défait tout', async () => {
    const b = await banc();
    await dire(b, 'planté des salades au jardin planche 2', salades(['1']));
    expect(texte(b.ligne())).toContain('J-02');
    expect(texte(b.ligne())).toMatch(/assistant/i);
    expect(b.b.transactions()).toBe(0);
    expect(b.bloque()).toBe(false);
    await b.noter();
    expect(plantees(b)).toEqual([T.j[1]]);
    await toucher(bouton('Annuler', b.un('bandeau-dictee') ?? b.conteneur));
    await attendre(() => plantees(b).length === 0, 'plantation annulée');
  });
});

describe('rien d’écrit à tort, jamais une impasse', () => {
  it.each<[string, Mots]>([
    ['j’ai pas planté les salades au jardin planche 2', salades(['2'])],
    ['planté des échalotes au jardin planche 1', salades(['1'])],
    ['planté des trucs au jardin planche 2', salades(['2'])],
  ])('« %s » : « Valider » bloqué, rien de coché, de quoi corriger', async (phrase, modele) => {
    const b = await banc();
    await dire(b, phrase, modele);
    expect(b.bloque()).toBe(true);
    expect(b.b.transactions()).toBe(0);
    expect(b.conteneur.querySelectorAll('input[type="checkbox"]:checked').length).toBe(0);
    expect(b.ligne().querySelectorAll('button, select, input').length).toBeGreaterThan(0);
    expect(b.phrase()).toBe(phrase);
  });

  it('l’autre ferme : sa planche « J-01 » du « Jardin » n’est jamais écrite', async () => {
    const b = await banc();
    await dire(b, 'planté des salades au jardin planche 1', salades(['1']));
    await b.noter();
    expect(plantees(b)).toEqual([T.j[0]]);
  });
});
