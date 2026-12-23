/** T105 — le texte de l'écoute, et ce que la dictée garde sur l'appareil. */
import { describe, expect, it } from 'vitest';
import { garderPhrase, oublierPhrase, phrasesGardees, retirerAccord, type PhraseGardee, type StockageDictee } from './attente.ts';
import { assembler } from './micro.ts';

const morceau = (transcript: string, isFinal = true) => Object.assign([{ transcript }], { isFinal });

describe('T105 : micro', () => {
  it('assemble les morceaux et le provisoire', () => {
    expect(assembler([morceau(' En E1 '), morceau('rangs 1 et 2'), morceau('cœur de', false)])).toBe('En E1 rangs 1 et 2 cœur de');
  });
  it('un morceau qui prolonge le précédent le remplace (Android)', () => {
    expect(assembler([morceau('récolté'), morceau('récolté douze'), morceau('Récolté douze kilos')])).toBe('Récolté douze kilos');
  });
});

describe('T105 : phrases gardées', () => {
  const memoire = new Map<string, string>();
  const stockage: StockageDictee = { getItem: (c) => memoire.get(c) ?? null, setItem: (c, v) => void memoire.set(c, v), removeItem: (c) => void memoire.delete(c) };
  const p: PhraseGardee = { id: 'a', texte: 'phrase', jour: '2026-12-22', ici: null, automatique: true };

  it('par compte et par ferme, avec leur jour et leur planche ; retirer l’accord les efface toutes', () => {
    const autre = { ...p, id: 'b', texte: 'autre', ici: { id: 'p1', nom: 'E1 P1' }, automatique: false };
    garderPhrase(stockage, 'u1', 'f1', p);
    garderPhrase(stockage, 'u1', 'f1', autre);
    garderPhrase(stockage, 'u1', 'f2', autre);
    garderPhrase(stockage, 'u1', 'f1', { ...p, automatique: false });
    expect(phrasesGardees(stockage, 'u1', 'f1')).toEqual([{ ...p, automatique: false }, autre]);
    expect(phrasesGardees(stockage, 'u1', 'f2')).toEqual([autre]);
    expect(phrasesGardees(stockage, 'u2', 'f1')).toEqual([]);
    oublierPhrase(stockage, 'u1', 'f1', 'a');
    expect([...memoire.values()].join()).not.toContain('"phrase"');
    retirerAccord(stockage);
    expect(memoire.size).toBe(0);
  });
  it('stockage illisible : rien, sans exception', () => {
    expect(phrasesGardees({ ...stockage, getItem: () => '{cassé' }, 'u1', 'f1')).toEqual([]);
    expect(garderPhrase({ ...stockage, setItem: () => { throw new Error('plein'); } }, 'u1', 'f1', p)).toBe(false);
  });
});
