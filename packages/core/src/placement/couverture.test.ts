/**
 * Tests d'acceptation T128 — la couverture d'un bâtiment dans le cœur : règle, plan préparé, regroupement. Données fictives.
 *
 * ── Contrat (@planif/core/placement) ──
 *   COUVERTURES_SERRE = ['bache', 'verre', 'verre_solaire'] ; COUVERTURES_BATIMENT = ['tuile', 'tole_rouge', 'tole_grise', 'solaire']
 *   type Couverture ; couvertureAcceptee(type: TypeBatiment, v: unknown): boolean
 *       null et undefined → vrai ; serre_tunnel et serre_chapelle : les couvertures de serre ; les autres types : celles de bâtiment.
 *   validerPlacement({ table: 'batiment', ligne }) : lit `ligne.couverture` ; rend `valeur.couverture` (omise ou nulle sans couverture) ;
 *       refuse (message qui dit « couverture ») une valeur inconnue ou qui ne va pas avec le type.
 *   lirePlanPrepare : `batiments[i].couverture` facultative ; PlanBatiment.couverture (ABSENTE sans la clé ou nulle) ; refus nommé
 *       « batiments[0].couverture ».
 *   regrouperEnModule : BatimentPourModule.couverture?: Couverture | null ; le module la garde si elle est la même sur toutes les
 *       serres choisies, sinon il n'en a pas (omise ou nulle).
 */
import { describe, expect, it } from 'vitest';
import * as placement from '@planif/core/placement';

type Objet = Record<string, unknown>;
const M = placement as unknown as {
  COUVERTURES_SERRE?: readonly string[];
  COUVERTURES_BATIMENT?: readonly string[];
  couvertureAcceptee?: (type: string, v: unknown) => boolean;
};
const SERRES = ['serre_tunnel', 'serre_chapelle'] as const;
const AUTRES = ['hangar', 'local', 'chambre_froide', 'magasin', 'autre'] as const;
const DE_SERRE = ['bache', 'verre', 'verre_solaire'] as const;
const DE_BATI = ['tuile', 'tole_rouge', 'tole_grise', 'solaire'] as const;

describe('T128 : quelle couverture va avec quel bâtiment', () => {
  it('les deux listes', () => {
    expect(M.COUVERTURES_SERRE).toEqual(DE_SERRE);
    expect(M.COUVERTURES_BATIMENT).toEqual(DE_BATI);
  });
  it('serre ↔ bâche, verre, verre solaire ; autre bâtiment ↔ tuile, tôle, solaire ; absente partout', () => {
    expect(typeof M.couvertureAcceptee).toBe('function');
    for (const type of [...SERRES, ...AUTRES]) {
      const serre = (SERRES as readonly string[]).includes(type);
      expect(M.couvertureAcceptee?.(type, null), type).toBe(true);
      expect(M.couvertureAcceptee?.(type, undefined), type).toBe(true);
      for (const v of DE_SERRE) expect(M.couvertureAcceptee?.(type, v), `${type} ${v}`).toBe(serre);
      for (const v of DE_BATI) expect(M.couvertureAcceptee?.(type, v), `${type} ${v}`).toBe(!serre);
      for (const v of ['', 'Verre', 'ardoise', 'tole', 1, true, {}, ['verre']]) expect(M.couvertureAcceptee?.(type, v), `${type} ${JSON.stringify(v)}`).toBe(false);
    }
  });
});

describe('T128 : validerPlacement', () => {
  const LIGNE = { nom: 'B', longueur_m: 40, largeur_m: 8, hauteur_m: 3.5, centre_x_m: 0, centre_y_m: 0, orientation_deg: 17 };
  const valider = (type: string, couverture: unknown) => placement.validerPlacement({ table: 'batiment', ligne: { ...LIGNE, type, couverture } });

  it.each<[string, string]>([['serre_chapelle', 'verre_solaire'], ['serre_tunnel', 'bache'], ['serre_tunnel', 'verre'], ['hangar', 'solaire'], ['autre', 'tole_rouge'], ['magasin', 'tuile'], ['local', 'tole_grise']])('%s en %s : acceptée et rendue', (type, c) => {
    const r = valider(type, c);
    expect(r.ok && (r.valeur as unknown as Objet).couverture).toBe(c);
  });
  it('absente ou nulle : acceptée, sans couverture', () => {
    for (const c of [null, undefined]) {
      const r = valider('serre_chapelle', c);
      expect(r.ok).toBe(true);
      expect(r.ok && ((r.valeur as unknown as Objet).couverture ?? null)).toBeNull();
    }
  });
  it.each<[string, unknown]>([['hangar', 'verre'], ['hangar', 'bache'], ['serre_chapelle', 'tuile'], ['serre_tunnel', 'solaire'], ['serre_chapelle', 'ardoise'], ['hangar', ''], ['serre_chapelle', 2]])('%s avec %j : refusée', (type, c) => {
    const r = valider(type, c);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toMatch(/couverture/i);
  });
});

describe('T128 : plan préparé', () => {
  const batiment = (o: Objet = {}): Objet => ({ ref: 's', nom: 'Serre', type: 'serre_chapelle', x: 0, y: 0, longueurM: 40, largeurM: 19.2, hauteurM: 6, orientationDeg: 0, ...o });
  const lire = (b: readonly Objet[]) => placement.lirePlanPrepare(JSON.stringify({ format: 'planifications/plan', version: 1, nom: 'Plan fictif', batiments: b, zones: [], planches: [] }));
  const lus = (b: readonly Objet[]): Objet[] => {
    const r = lire(b);
    if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
    return r.plan.batiments as unknown as Objet[];
  };

  it('la couverture est lue', () => {
    const [s, h] = lus([batiment({ couverture: 'verre_solaire' }), batiment({ ref: 'h', nom: 'Hangar', type: 'hangar', couverture: 'tole_rouge' })]);
    expect([s?.couverture, h?.couverture]).toEqual(['verre_solaire', 'tole_rouge']);
  });
  it('absente ou nulle : pas de clé (les anciens fichiers se lisent à l’identique)', () => {
    for (const b of lus([batiment(), batiment({ ref: 't', nom: 'Autre', couverture: null })])) expect('couverture' in b).toBe(false);
  });
  it.each<[string, Objet]>([['inconnue', { couverture: 'ardoise' }], ['de bâtiment sur une serre', { couverture: 'tuile' }], ['de serre sur un hangar', { type: 'hangar', couverture: 'verre' }], ['pas un texte', { couverture: 3 }]])('%s : le plan est refusé et le champ nommé', (_nom, o) => {
    const r = lire([batiment(o)]);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.erreurs.join(' | ')).toMatch(/batiments\[0\]\.couverture/);
  });
});

describe('T128 : regrouper des serres', () => {
  const serre = (i: number, couverture: string | null | undefined) => ({
    id: `s${String(i)}`, nom: `S${String(i)}`, centre: { x: 19.2 * i, y: 0 }, orientationDeg: 0, longueurM: 40, largeurM: 19.2, hauteurM: 6,
    nbChapelles: 2, nbTroncons: 1, largeurAlleeM: null, zoneId: `z${String(i)}`, ...(couverture === undefined ? {} : { couverture }),
  });
  const module = (couvertures: readonly (string | null | undefined)[]): unknown => {
    const ferme = { batiments: couvertures.map((c, i) => serre(i, c)), zones: couvertures.map((_, i) => ({ id: `z${String(i)}`, nom: `Z${String(i)}`, parentId: null })) };
    const r = placement.regrouperEnModule(ferme, ferme.batiments.map((b) => b.id), { nom: 'M', batimentId: 'm', zoneId: 'zm' });
    if (!r.ok) throw new Error(r.refus);
    return (r.batiment as unknown as Objet).couverture ?? null;
  };

  it('la même partout : gardée', () => {
    expect(module(['verre_solaire', 'verre_solaire', 'verre_solaire'])).toBe('verre_solaire');
    expect(module(['bache', 'bache'])).toBe('bache');
  });
  it('différentes, ou une seule serre renseignée, ou aucune : vide', () => {
    expect(module(['verre', 'verre_solaire'])).toBeNull();
    expect(module(['verre', 'verre', null])).toBeNull();
    expect(module([undefined, 'verre'])).toBeNull();
    expect(module([null, undefined])).toBeNull();
  });
});
