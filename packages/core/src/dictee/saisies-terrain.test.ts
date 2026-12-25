/** Tests d'acceptation T143b (coupe B) — le cœur : irriguer, fertiliser, abri, observer. Contrat : ../outils/test/contrat-saisies.ts. */
import { describe, expect, it } from 'vitest';
import { verifierProposition } from './index.ts';
import { CONTEXTE, FERME_COEUR } from './test/ferme-saisies.ts';

type Action = Readonly<Record<string, unknown>> & { readonly mots?: Readonly<Record<string, unknown>> };
function lue(a: unknown): Action {
  const r = verifierProposition({ actions: [a] }, FERME_COEUR, CONTEXTE);
  expect(r.ok, 'le cœur lit ce geste').toBe(true);
  return (r.ok ? r.actions[0] : {}) as unknown as Action;
}

describe('T143b : les gestes de terrain', () => {
  it.each<[string, Record<string, unknown>]>([
    ['irriguer', { vanne: '12', duree: 20 }],
    ['fertiliser', { zone: 'E1', produit: 'compost', dose: 2, doseUnite: 't' }],
    ['abri', { zone: 'Serre à légumes E', equipement: 'portes', actif: false }],
    ['observer', { espece: 'tomate', zone: 'E1', nature: 'ravageur', gravite: 'forte', note: 'pucerons' }],
  ])('%s : phrase complète, mots gardés', (type, mots) => {
    const a = lue({ type, ...mots });
    const attendus = Object.fromEntries(Object.entries(mots).filter(([k]) => k !== 'zone' && k !== 'espece'));
    expect(a.type).toBe(type);
    expect(a.mots).toMatchObject(attendus);
  });

  it.each<[string, readonly string[]]>([
    ['irriguer', ['vanne', 'duree', 'recette', 'volume']],
    ['fertiliser', ['produit', 'dose', 'doseUnite']],
    ['abri', ['equipement', 'actif']],
    ['observer', ['nature', 'gravite', 'note']],
  ])('%s : phrase vide, tout reste à null', (type, cles) => {
    const a = lue({ type });
    for (const k of cles) expect(a.mots?.[k], k).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['irriguer', { duree: 0 }],
    ['irriguer', { duree: 1441 }],
    ['irriguer', { duree: 2.5 }],
    ['abri', { equipement: 'fenêtres' }],
    ['abri', { actif: 'oui' }],
    ['observer', { nature: 'oiseau' }],
  ])('%s %o : hors schéma, le geste sans la valeur passe', (type, p) => {
    expect(verifierProposition({ actions: [{ type, ...p }] }, FERME_COEUR, CONTEXTE).ok).toBe(false);
    lue({ type });
  });
});
