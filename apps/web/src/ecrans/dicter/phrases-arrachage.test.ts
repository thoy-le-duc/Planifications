// @vitest-environment happy-dom
/**
 * T183 — le banc d'arrachage (./test/table-arrachage.ts). Une réponse fausse du modèle n'écrit rien, ou exactement
 * ce que la phrase dit ; une réponse juste s'écrit en un tap, ou la phrase est dans la liste de celles qui demandent
 * un geste.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fermerTout } from './test/ferme-perennes.ts';
import { PHRASES_ARRACHAGE, reponsesFausses, TableArrachage, type PhraseArrachage } from './test/table-arrachage.ts';

let table: TableArrachage;
beforeAll(async () => {
  table = await TableArrachage.creer();
});
afterAll(() => {
  fermerTout();
});

const justes = PHRASES_ARRACHAGE.filter((p) => p.demande === undefined);
const demandes = PHRASES_ARRACHAGE.filter((p) => p.demande !== undefined);

describe('T183 : le banc d’arrachage', () => {
  it('assez de phrases, et la liste de celles qui demandent un geste reste courte', () => {
    expect(PHRASES_ARRACHAGE.filter((p) => p.juste.some((m) => m.type === 'arracher' || m.tache === 'arrachage')).length).toBeGreaterThanOrEqual(40);
    expect(demandes.length).toBeLessThanOrEqual(10);
  });

  const ratees = (phrases: readonly PhraseArrachage[]): string =>
    phrases
      .flatMap((p) => {
        const { ecrit, pourquoi } = table.lire(p.phrase, p.juste);
        const attendu = [...p.attendu].sort();
        return JSON.stringify(ecrit) === JSON.stringify(attendu) ? [] : [`${p.phrase}\n  ${ecrit?.join(' ; ') ?? 'rien'} ${pourquoi.join(' ; ')}`];
      })
      .join('\n');
  const serie = (p: PhraseArrachage): boolean => p.juste.some((m) => m.tache === 'arrachage');

  it('pérennes, et phrases sans arrachage : la réponse juste s’écrit en un tap, telle que la phrase le dit', () => {
    expect(ratees(justes.filter((p) => !serie(p)))).toBe('');
  });

  it('séries : la réponse juste s’écrit en un tap, telle que la phrase le dit', () => {
    expect(justes.filter(serie).length).toBeGreaterThanOrEqual(10);
    expect(ratees(justes.filter(serie))).toBe('');
  });

  it('phrase qui demande un geste : la réponse juste n’écrit rien en un tap', () => {
    const faux = demandes.flatMap((p) => {
      const { ecrit } = table.lire(p.phrase, p.juste);
      return ecrit === null ? [] : [`${p.phrase} (${p.demande ?? ''})\n  ${ecrit.join(' ; ')}`];
    });
    expect(faux.join('\n')).toBe('');
  });

  it('réponse fausse : aucun arrachage faux écrit en silence', () => {
    const erreurs: string[] = [];
    const familles: Record<string, number> = {};
    let essais = 0;
    for (const p of PHRASES_ARRACHAGE) {
      const attendu = JSON.stringify([...p.attendu].sort());
      for (const [famille, modele] of reponsesFausses(p)) {
        essais++;
        const { ecrit } = table.lire(p.phrase, modele);
        if (ecrit === null || JSON.stringify(ecrit) === attendu) continue;
        familles[famille] = (familles[famille] ?? 0) + 1;
        erreurs.push(`${famille} · ${p.phrase} → ${JSON.stringify(modele)}\n  ${ecrit.join(' ; ')}`);
      }
    }
    expect(essais).toBeGreaterThan(5_000);
    expect(erreurs.length, `${String(erreurs.length)} erreurs muettes sur ${String(essais)} : ${JSON.stringify(familles)}\n${erreurs.slice(0, 40).join('\n')}`).toBe(0);
  }, 120_000);
});
