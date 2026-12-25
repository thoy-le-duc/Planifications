/**
 * Tests d'acceptation T144 — « j'ai 300 plants de tomates à mettre en E1 » : la dictée vérifiée par le cœur.
 *
 * En plus du contrat de T105 : ActionModele accepte la clé facultative `plants` (entier de 1 à
 * 1 000 000 ; autre chose : 'hors_schema'), pour 'planter' ; ActionProposee la recopie (`plants`).
 * Les emplacements proposés sont ceux du lieu dit, dans l'ordre des numéros : c'est le groupe à
 * remplir. Aucune répartition ici, aucune écriture : une proposition.
 */
import { beforeAll, describe, expect, it } from 'vitest';

interface Proposee {
  readonly type: string;
  readonly especeId: string | null;
  readonly emplacementIds: readonly string[];
  readonly problemes: readonly string[];
  readonly plants?: number;
  readonly quantite: number | null;
}
type Resultat = { readonly ok: true; readonly actions: readonly Proposee[] } | { readonly ok: false; readonly erreur: string };
const CHEMIN = './index.ts';
let verifier: (brut: unknown, ferme: unknown, contexte: unknown) => Resultat;
beforeAll(async () => {
  verifier = ((await import(/* @vite-ignore */ CHEMIN)) as { verifierProposition: typeof verifier }).verifierProposition;
});

const ferme = {
  zones: [{ id: 'e1', nom: 'E1' }, { id: 'e2', nom: 'E2' }],
  emplacements: [3, 1, 2].map((i) => ({ id: `p${String(i)}`, zoneId: 'e1', code: `E1-P${String(i)}` })).concat([{ id: 'q1', zoneId: 'e2', code: 'E2-P1' }]),
  especes: [{ id: 'tomate', nom: 'Tomate' }],
  varietes: [],
  itineraires: [{ especeId: 'tomate', varieteId: null, rangsParPlanche: 1 }],
};
const dire = (action: Record<string, unknown>): Resultat => verifier({ actions: [action] }, ferme, { aujourdhui: '2027-05-03', ici: null });
const PHRASE = { type: 'planter', espece: 'tomates', zone: 'E1', temps: 'futur' };

describe('T144 dictée : un nombre de plants à placer', () => {
  it('« 300 plants de tomates à mettre en E1 » : les planches d’E1 dans l’ordre, les 300 plants gardés', () => {
    const r = dire({ ...PHRASE, plants: 300 });
    expect(r.ok, r.ok ? '' : r.erreur).toBe(true);
    if (!r.ok) return;
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ type: 'planter', especeId: 'tomate', emplacementIds: ['p1', 'p2', 'p3'], plants: 300, quantite: null, problemes: [] });
  });

  it('sans nombre : rien de changé ; nombre invalide : tout est rejeté', () => {
    const sans = dire({ ...PHRASE, plants: null });
    expect(sans.ok && sans.actions[0]?.plants).toBeUndefined();
    expect(dire({ ...PHRASE, plants: 12 }).ok).toBe(true);
    for (const plants of [0, -3, 2.5, '300', 2_000_000]) expect(dire({ ...PHRASE, plants }), String(plants)).toEqual({ ok: false, erreur: 'hors_schema' });
  });
});
