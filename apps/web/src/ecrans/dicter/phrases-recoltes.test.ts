// @vitest-environment happy-dom
/**
 * T182 — le banc d'altération des récoltes (./test/table-recoltes.ts). Une réponse fausse du modèle n'écrit rien, ou
 * exactement ce que la phrase dit. Avec une pérenne dans la phrase : zéro erreur muette. Séries seules : le plafond
 * d'aujourd'hui, qui ne peut que baisser (T183).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { PHRASES_RECOLTES, reponsesFausses, TableRecoltes, type PhraseRecolte } from './test/table-recoltes.ts';

/** Erreurs muettes tolérées sur les séries seules : à baisser avec T183b, jamais à relever. Les arrachages sont à zéro. */
const PLAFOND_SERIES = 0;

// La zone porte le nom de la culture, ou non : le mot ne se lit pas pareil.
describe.each(['Asperges', 'Grand champ'])('zone des asperges : « %s »', (champ) => {
  let table: TableRecoltes;
  beforeAll(async () => {
    table = await TableRecoltes.creer(champ);
  });
  afterAll(() => {
    fermerTout();
  });

  const cas = (phrases: readonly PhraseRecolte[]) => phrases.map((p) => [p.phrase, p] as const);
  it.each(cas(PHRASES_RECOLTES))('« %s » : la réponse juste s’écrit telle quelle', (_, p) => {
    const { ecrit, pourquoi } = table.lire(p.phrase, p.juste);
    expect(ecrit, pourquoi.join(' ; ')).toEqual(p.demande === undefined ? [...p.attendu].sort() : null);
  });

  // Une phrase à beaucoup de réponses se juge en plusieurs cas : 5 s par cas, sur une machine de CI lente.
  const LOT = 60;
  const parLots = (phrases: readonly PhraseRecolte[]) =>
    phrases.flatMap((p) => Array.from({ length: Math.max(1, Math.ceil(reponsesFausses(p, champ).length / LOT)) }, (_, k) => [`${p.phrase} (${String(k + 1)})`, p, k] as const));
  const muettes = (p: PhraseRecolte, lot: number): readonly string[] => {
    const attendu = JSON.stringify([...p.attendu].sort());
    return reponsesFausses(p, champ).slice(lot * LOT, (lot + 1) * LOT).flatMap(([nom, modele]) => {
      const { ecrit } = table.lire(p.phrase, modele);
      return ecrit !== null && JSON.stringify(ecrit) !== attendu ? [`${p.phrase} | ${nom}\n  ${ecrit.join(' ; ') || 'rien'}`] : [];
    });
  };
  const essais = (phrases: readonly PhraseRecolte[]): number => phrases.reduce((n, p) => n + reponsesFausses(p, champ).length, 0);
  const perennes = PHRASES_RECOLTES.filter((p) => p.serie !== true && p.arrachage !== true && p.jours !== true);
  const jours = PHRASES_RECOLTES.filter((p) => p.jours === true);
  const arrachages = PHRASES_RECOLTES.filter((p) => p.arrachage === true);
  const series = PHRASES_RECOLTES.filter((p) => p.serie === true);
  it('assez de réponses fausses de chaque sorte', () => {
    expect([essais(perennes) > 5_000, essais(jours) > 1_500, essais(arrachages) > 500, essais(series) > 1_000]).toEqual([true, true, true, true]);
  });

  it.each(parLots(perennes))('« %s », une pérenne dans la phrase : aucune erreur muette', (_, p, lot) => {
    expect(muettes(p, lot).join('\n')).toBe('');
  });
  it.each(parLots(jours))('« %s », chacun son jour (récoltes, serre) : aucune erreur muette, séries comprises', (_, p, lot) => {
    expect(muettes(p, lot).join('\n')).toBe('');
  });
  it.each(parLots(arrachages))('« %s » : jamais une récolte, jamais un arrachage faux (T183)', (_, p, lot) => {
    expect(muettes(p, lot).join('\n')).toBe('');
  });

  /** Le plafond vaut pour toutes ensemble : chaque phrase ajoute les siennes. */
  let connues = 0;
  it.each(parLots(series))('« %s », série seule : pas plus d’erreurs muettes qu’aujourd’hui (T183b)', (_, p, lot) => {
    const erreurs = muettes(p, lot);
    connues += erreurs.length;
    expect(connues, erreurs.join('\n')).toBeLessThanOrEqual(PLAFOND_SERIES);
  });
});
