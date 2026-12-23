/**
 * Tests d'acceptation T122a (règle 3) : chaque culture citée a sa silhouette, reconnaissable sans lire ; une espèce inconnue
 * prend la silhouette de sa famille de formes (T32a). Règle 4 : les fruits mûrs prennent leur couleur. Pur.
 */
import { FORMES_PLANT, PROFILS_PAR_DEFAUT, type FormePlant } from '@planif/core/croissance';
import { describe, expect, it } from 'vitest';
import { allureDe, SILHOUETTES, silhouetteParForme, type Silhouette } from './silhouettes.ts';
import { FAMILLES } from '../../ui/jetons.ts';

const CITEES: readonly (readonly [string, FormePlant, Silhouette])[] = [
  ['Tomate', 'erige-tuteure', 'tomate'],
  ['Concombre', 'erige-tuteure', 'concombre'],
  ['Laitue', 'rosette', 'salade'],
  ['Carotte', 'bulbe-ou-racine', 'carotte'],
  ['Radis', 'bulbe-ou-racine', 'racine'],
  ['Chou pommé', 'rosette', 'chou'],
  ['Courgette', 'buisson', 'courgette'],
  ['Fraisier', 'touffe', 'fraisier'],
  ['Poireau', 'touffe', 'poireau'],
  ['Oignon', 'bulbe-ou-racine', 'oignon'],
  ['Asperge', 'touffe', 'asperge'],
  ['Pivoine', 'touffe', 'pivoine'],
  ['Kiwi', 'arbre-ou-liane', 'kiwi'],
];

const canaux = (h: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

describe('T122a : la silhouette de chaque culture', () => {
  it.each(CITEES)('%s a sa silhouette', (espece, forme, attendue) => {
    expect(allureDe(espece, forme).silhouette).toBe(attendue);
  });

  it('les cultures citées ont toutes des silhouettes différentes', () => {
    expect(new Set(CITEES.map(([e, f]) => allureDe(e, f).silhouette)).size).toBe(CITEES.length);
  });

  it('casse, accents, pluriel et précision ignorés', () => {
    expect(allureDe('  TOMATES cerises ', 'erige-tuteure').silhouette).toBe('tomate');
    expect(allureDe('Fraise', 'touffe').silhouette).toBe('fraisier');
    expect(allureDe('Batavia', 'rosette').silhouette).toBe('salade');
    expect(allureDe('Chou-fleur', 'rosette').silhouette).toBe('chou');
    expect(allureDe('poireaux', 'touffe').silhouette).toBe('poireau');
  });

  it.each(FORMES_PLANT)('une espèce inconnue de forme %s prend la silhouette de cette forme', (forme) => {
    const a = allureDe('Plante de Mars', forme);
    expect(a.silhouette).toBe(silhouetteParForme(forme));
    expect(SILHOUETTES).toContain(a.silhouette);
  });

  it('toute la bibliothèque commune a une silhouette et des couleurs lisibles', () => {
    for (const p of PROFILS_PAR_DEFAUT) {
      const a = allureDe(p.espece, p.profil.forme);
      expect(SILHOUETTES, p.espece).toContain(a.silhouette);
      for (const c of [a.feuille, a.fruit]) expect(c, p.espece).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});

describe('T122a : des couleurs naturelles, pas une légende', () => {
  it('le feuillage est vert (le vert domine), jamais la couleur de la famille', () => {
    const bandes = new Set<string>(Object.values(FAMILLES).map((f) => f.bande.toUpperCase()));
    for (const p of PROFILS_PAR_DEFAUT) {
      const { feuille } = allureDe(p.espece, p.profil.forme);
      const [r, v, b] = canaux(feuille);
      expect(v, `${p.espece} ${feuille}`).toBeGreaterThan(r);
      expect(v, `${p.espece} ${feuille}`).toBeGreaterThan(b);
      expect(bandes.has(feuille)).toBe(false);
    }
  });

  it('tomate et fraise mûres sont rouges, la carotte orange, la courgette verte, la pivoine rose', () => {
    for (const [e, f] of [['Tomate', 'erige-tuteure'], ['Fraisier', 'touffe'], ['Radis', 'bulbe-ou-racine']] as const) {
      const [r, v, b] = canaux(allureDe(e, f).fruit);
      expect(r, e).toBeGreaterThan(1.8 * Math.max(v, b));
    }
    const [cr, cv, cb] = canaux(allureDe('Carotte', 'bulbe-ou-racine').fruit);
    expect(cr > cv && cv > cb).toBe(true);
    const [gr, gv] = canaux(allureDe('Courgette', 'buisson').fruit);
    expect(gv).toBeGreaterThan(gr);
    const [pr, pv, pb] = canaux(allureDe('Pivoine', 'touffe').fruit);
    expect(pr > pb && pb > pv).toBe(true);
  });
});
