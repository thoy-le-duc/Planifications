// @vitest-environment happy-dom
/**
 * T143d — la table du relecteur : 239 phrases et 1 686 réponses altérées du modèle, écrites sans le code vérifié.
 * `un_tap` : exactement l'attendu ; `bloque` : rien ne s'écrit ; `demande_toleree` : rien, ou exactement l'attendu.
 * Une réponse altérée ne fait jamais écrire autre chose que l'attendu.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BancDicter } from './test/banc.tsx';
import type { Mots } from './test/table-phrases.ts';
import { attend, ecrit, preparerTableTerrain, propose } from './test/table-terrain.ts';

/** Un geste d'une réponse altérée : celui de la réponse juste (son rang), le même changé, ou un autre. */
type Altere = number | (Mots & { readonly de?: number; readonly plein?: Mots });
interface PhraseRelue {
  readonly n: number;
  readonly phrase: string;
  readonly verdict: 'un_tap' | 'bloque' | 'demande_toleree';
  readonly ordinaire?: true;
  readonly juste: readonly Mots[];
  readonly attendu: readonly (readonly [quoi: string, date: string])[] | null;
  readonly raison?: string;
  readonly alterees: readonly (readonly [changement: string, reponse: readonly Altere[]])[];
}
const PHRASES = JSON.parse(readFileSync(join(import.meta.dirname, 'test', 'phrases-relecteur.json'), 'utf8')) as readonly PhraseRelue[];

function reponse(juste: readonly Mots[], alteree: readonly Altere[]): readonly Mots[] {
  return alteree.map((x) => {
    if (typeof x === 'number') return juste[x] ?? {};
    const { de, plein, ...change } = x;
    return plein ?? { ...juste[de ?? 0], ...change };
  });
}
const enClair = (e: readonly { readonly quoi: string; readonly date: string }[] | null): string => (e === null ? 'rien' : e.map((x) => `${x.quoi} ${x.date}`).sort().join('\n'));
const attenduEnClair = ({ attendu }: PhraseRelue): string => (attendu === null ? 'rien' : attendu.map((x) => x.join(' ')).sort().join('\n'));

let b: BancDicter;
beforeAll(async () => {
  b = await preparerTableTerrain();
});
afterAll(() => {
  b.fermer();
});

it('la table est entière', () => {
  expect(PHRASES).toHaveLength(239);
  expect(PHRASES.reduce((n, p) => n + p.alterees.length, 0)).toBe(1686);
});

it('la réponse juste du modèle : écrite, ou demandée, comme le relecteur l’attend', () => {
  const faux = PHRASES.flatMap((p) => {
    const e = enClair(ecrit(p.phrase, p.juste));
    return e === attenduEnClair(p) || (p.verdict === 'demande_toleree' && e === 'rien') ? [] : [`${String(p.n)} ${p.phrase}\n  ${e} ; ${attend(p.phrase, p.juste).join(' ; ')}`];
  });
  expect(faux.join('\n')).toBe('');
}, 120_000);

it('une réponse altérée n’écrit rien, ou exactement l’attendu', () => {
  const faux = PHRASES.flatMap((p) =>
    p.alterees.flatMap(([changement, alteree]) => {
      const e = enClair(ecrit(p.phrase, reponse(p.juste, alteree)));
      return e === 'rien' || e === attenduEnClair(p) ? [] : [`${String(p.n)} ${changement} : ${p.phrase}\n  ${e}`];
    }),
  );
  expect(faux.join('\n')).toBe('');
}, 120_000);

it('les boutons « … ? Oui » : jamais autre chose que l’attendu, même touchés sur une réponse altérée', () => {
  const faux = PHRASES.filter((p) => p.attendu !== null).flatMap((p) =>
    [['juste', p.juste] as const, ...p.alterees.map(([changement, a]) => [changement, reponse(p.juste, a)] as const)].flatMap(([changement, modele]) => {
      const boutons = propose(p.phrase, modele);
      const e = boutons.length === 0 ? 'rien' : enClair(ecrit(p.phrase, modele, boutons.length));
      return e === 'rien' || e === attenduEnClair(p) ? [] : [`${String(p.n)} ${changement} : ${p.phrase}\n  ${boutons.join(' / ')}\n  ${e}`];
    }),
  );
  expect(faux.join('\n')).toBe('');
}, 120_000);

it('le coût : les phrases ordinaires en un tap, et toutes les phrases complètes en deux', () => {
  const compte = (choisies: readonly PhraseRelue[], taps: number): number => choisies.filter((p) => ecrit(p.phrase, p.juste, taps) !== null).length;
  const ordinaires = PHRASES.filter((p) => p.ordinaire === true);
  const demandees = PHRASES.filter((p) => p.attendu !== null);
  expect([ordinaires.length, compte(ordinaires, 0)]).toEqual([102, 102]);
  expect([demandees.length, compte(demandees, 0), compte(demandees, 1)]).toEqual([148, 110, 120]);
});
