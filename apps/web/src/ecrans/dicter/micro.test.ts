/** T105 — le texte de l'écoute, et ce que la dictée garde sur l'appareil. */
import { describe, expect, it } from 'vitest';
import { garderPhrase, phraseEnAttente, retirerAccord, type StockageDictee } from './attente.ts';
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
  const demande = { texte: 'phrase', aujourdhui: '2026-12-22' };

  it('une phrase par compte et par ferme ; retirer l’accord les efface toutes', () => {
    garderPhrase(stockage, 'u1', 'f1', demande);
    garderPhrase(stockage, 'u1', 'f2', { ...demande, texte: 'autre', ici: 'p1' });
    expect(phraseEnAttente(stockage, 'u1', 'f1')).toEqual(demande);
    expect(phraseEnAttente(stockage, 'u1', 'f2')).toEqual({ ...demande, texte: 'autre', ici: 'p1' });
    expect(phraseEnAttente(stockage, 'u2', 'f1')).toBeNull();
    garderPhrase(stockage, 'u1', 'f1', null);
    expect([...memoire.values()].join()).not.toContain('"phrase"');
    retirerAccord(stockage);
    expect(memoire.size).toBe(0);
  });
  it('stockage illisible : rien, sans exception', () => {
    expect(phraseEnAttente({ ...stockage, getItem: () => '{cassé' }, 'u1', 'f1')).toBeNull();
    expect(garderPhrase({ ...stockage, setItem: () => { throw new Error('plein'); } }, 'u1', 'f1', demande)).toBe(false);
  });
});
