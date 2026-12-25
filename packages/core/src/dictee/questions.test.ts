/** Tests d'acceptation T143 — ce que le code accepte d'une question rendue par le modèle. Contrat : ../outils/test/contrat.ts. */
import { describe, expect, it } from 'vitest';
import { verifierProposition, type FermeDictee } from './index.ts';

const FERME: FermeDictee = {
  zones: [{ id: 'z1', nom: 'E1' }],
  emplacements: [{ id: 'p1', zoneId: 'z1', code: 'P1' }],
  especes: [{ id: 'tomate', nom: 'Tomate' }],
  varietes: [],
  itineraires: [],
};
const lire = (brut: unknown) =>
  verifierProposition(brut, FERME, { aujourdhui: '2026-06-10', ici: null }) as unknown as { ok: boolean; actions?: unknown[]; questions?: unknown; incompris?: unknown };

describe('T143 : questions du modèle', () => {
  it.each<[string, Record<string, string | null>]>([
    ['place_libre', { zone: 'E1', quand: 'la semaine prochaine', planche: null }],
    ['ce_qu_il_y_a', { culture: 'tomates' }],
    ['a_faire', { zone: 'serre à légumes', quand: 'aujourd’hui' }],
    ['total_recolte', { culture: 'fraises', quand: 'cette semaine' }],
    ['recolte_possible', { culture: 'tomates', zone: 'E1' }],
  ])('%s : gardée, avec ses mots', (outil, args) => {
    const r = lire({ actions: [], questions: [{ outil, args }] });
    expect(r.ok, 'réponse acceptée').toBe(true);
    expect(r.questions).toEqual([{ outil, args: Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null)) }]);
    expect(r.incompris).toBeUndefined();
  });

  it('phrase qui mêle question et saisie : les deux', () => {
    const r = lire({ actions: [{ type: 'planter', espece: 'tomate', zone: 'E1' }], questions: [{ outil: 'place_libre', args: { zone: 'E1' } }] });
    expect(r.ok).toBe(true);
    expect(r.actions).toHaveLength(1);
    expect(r.questions).toEqual([{ outil: 'place_libre', args: { zone: 'E1' } }]);
  });

  it.each<[string, unknown]>([
    ['outil inventé', { outil: 'vider_la_ferme', args: {} }],
    ['outil d’écriture', { outil: 'planter', args: { zone: 'E1' } }],
    ['outil « inconnu » (question non prévue)', { outil: 'inconnu', args: {} }],
    ['argument inventé', { outil: 'place_libre', args: { zone: 'E1', fermeId: 'ferme-voisine' } }],
    ['identifiant en argument', { outil: 'place_libre', args: { emplacementId: 'p1' } }],
    ['argument qui n’est pas un texte', { outil: 'place_libre', args: { zone: 3 } }],
    ['réponse soufflée par le modèle', { outil: 'place_libre', args: { zone: 'E1' }, reponse: '12 m' }],
    ['pas un objet', 'place_libre'],
  ])('%s : question écartée et signalée, les actions restent', (_nom, question) => {
    const r = lire({ actions: [{ type: 'planter', espece: 'tomate', zone: 'E1' }], questions: [question] });
    expect(r.ok, 'réponse acceptée').toBe(true);
    expect(r.actions).toHaveLength(1);
    expect(r.questions ?? []).toEqual([]);
    expect(r.incompris).toBe(true);
  });

  it('sans question : ni `questions` ni `incompris` ; `questions` mal formé ou démesuré : hors schéma', () => {
    expect(lire({ actions: [], questions: [] })).toEqual({ ok: true, actions: [] });
    expect(lire({ actions: [], questions: 'combien' }).ok).toBe(false);
    expect(lire({ actions: [], questions: Array.from({ length: 6 }, () => ({ outil: 'a_faire', args: {} })) }).ok).toBe(false);
  });
});
