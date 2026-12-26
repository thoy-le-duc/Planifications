// @vitest-environment happy-dom
/**
 * T182 — le banc d'altération des récoltes (./test/table-recoltes.ts). Une réponse fausse du modèle n'écrit rien, ou
 * exactement ce que la phrase dit. Avec une pérenne dans la phrase : zéro erreur muette. Séries seules : le plafond
 * d'aujourd'hui, qui ne peut que baisser (T183).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { PHRASES_RECOLTES, reponsesFausses, TableRecoltes, type PhraseRecolte } from './test/table-recoltes.ts';

/** Erreurs muettes tolérées sur les séries seules, et sur les phrases d’arrachage : à baisser avec T183, jamais à relever. */
const PLAFOND_SERIES = 80;
const PLAFOND_ARRACHAGES = 103;

// La zone porte le nom de la culture, ou non : le mot ne se lit pas pareil.
describe.each(['Asperges', 'Grand champ'])('zone des asperges : « %s »', (champ) => {
  let table: TableRecoltes;
  beforeAll(async () => {
    table = await TableRecoltes.creer(champ);
  });
  afterAll(() => {
    fermerTout();
  });

  it('la réponse juste s’écrit telle quelle', () => {
    const faux = PHRASES_RECOLTES.flatMap((p) => {
      const { ecrit, pourquoi } = table.lire(p.phrase, p.juste);
      const attendu = p.demande === undefined ? [...p.attendu].sort() : null;
      return JSON.stringify(ecrit) === JSON.stringify(attendu) ? [] : [`${p.phrase}\n  ${ecrit?.join(' ; ') ?? 'rien'} ${pourquoi.join(' ; ')}`];
    });
    expect(faux.join('\n')).toBe('');
  });

  const muettes = (phrases: readonly PhraseRecolte[]): { readonly essais: number; readonly erreurs: readonly string[] } => {
    const erreurs: string[] = [];
    let essais = 0;
    for (const p of phrases) {
      const attendu = JSON.stringify([...p.attendu].sort());
      for (const [nom, modele] of reponsesFausses(p, champ)) {
        essais++;
        const { ecrit } = table.lire(p.phrase, modele);
        if (ecrit !== null && JSON.stringify(ecrit) !== attendu) erreurs.push(`${p.phrase} | ${nom}\n  ${ecrit.join(' ; ') || 'rien'}`);
      }
    }
    return { essais, erreurs };
  };

  it('une pérenne dans la phrase : aucune erreur muette', () => {
    const { essais, erreurs } = muettes(PHRASES_RECOLTES.filter((p) => p.serie !== true && p.arrachage !== true && p.jours !== true));
    expect(essais).toBeGreaterThan(5_000);
    expect(`${String(erreurs.length)} sur ${String(essais)}\n${erreurs.join('\n')}`).toBe(`0 sur ${String(essais)}\n`);
  }, 240_000);

  it('deux gestes, chacun son jour (récoltes, serre) : aucune erreur muette, séries comprises', () => {
    const { essais, erreurs } = muettes(PHRASES_RECOLTES.filter((p) => p.jours === true));
    expect(essais).toBeGreaterThan(1_500);
    expect(erreurs.join('\n')).toBe('');
  }, 240_000);

  it('une phrase d’arrachage : jamais une récolte ; les arrachages mal rendus, pas plus qu’aujourd’hui (T183)', () => {
    const { essais, erreurs } = muettes(PHRASES_RECOLTES.filter((p) => p.arrachage === true));
    expect(essais).toBeGreaterThan(500);
    expect(erreurs.filter((e) => / (?:kg|botte|piece|barquette) /.test(e.split('\n')[1] ?? ''))).toEqual([]);
    expect(erreurs.length, erreurs.join('\n')).toBeLessThanOrEqual(PLAFOND_ARRACHAGES);
  }, 240_000);

  it('séries seules : pas plus d’erreurs muettes qu’aujourd’hui (T183)', () => {
    const { essais, erreurs } = muettes(PHRASES_RECOLTES.filter((p) => p.serie === true));
    expect(essais).toBeGreaterThan(1_000);
    expect(erreurs.length, erreurs.join('\n')).toBeLessThanOrEqual(PLAFOND_SERIES);
  }, 240_000);
});
