/**
 * Tests d'acceptation T112 règle 4 — import : une zone du fichier de plan sous une serre à grille peut déclarer ses chapelles
 * (`chapelles: "4-7"`, ou `"5"` pour une seule), pour que le plan se réimporte directement en module (docs/plan-prepare.md).
 *
 * ── Contrat (dans packages/core/src/placement/plan-prepare.ts) ──
 *   PlanZone.chapelles: { debut: number; fin: number } | null     (absent du fichier : null ; chapelles comptées de 1)
 *   lirePlanPrepare refuse, avec le chemin `zones[i].chapelles` :
 *     - un texte qui n'est pas « N » ou « N-M » (entiers ≥ 1, N ≤ M) : « 7-4 », « 0-2 », « a », « 4- », « 1.5 », un nombre au lieu d'un texte ;
 *     - une zone dont le `parent` n'est pas la zone abritée d'un bâtiment qui a une grille ;
 *     - une fin au-delà de nb_chapelles du bâtiment.
 *   Chevauchement de deux zones : permis (elles peuvent être sur des tronçons différents).
 * Exemples fictifs.
 */
import { describe, expect, it } from 'vitest';
import { lirePlanPrepare, type PlanPrepare } from '@planif/core/placement';

type Objet = Record<string, unknown>;

function exemple(): Objet {
  return {
    format: 'planifications/plan',
    version: 1,
    nom: 'Grande serre fictive',
    batiments: [
      { ref: 'b1', nom: 'Grande serre', type: 'serre_chapelle', x: 62.4, y: 20, longueurM: 40, largeurM: 124.8, hauteurM: 6, orientationDeg: 90, zone: 'z1',
        grille: { nb_chapelles: 13, nb_troncons: 1, largeur_allee_m: 0 } },
    ],
    zones: [
      { ref: 'z1', nom: 'Grande serre', typeAbri: 'serre', contour: [[0, 0], [40, 0], [40, 124.8], [0, 124.8]] },
      { ref: 'z2', nom: 'Pivoines', parent: 'z1', chapelles: '1-2', contour: [[0, 0], [40, 0], [40, 19.2], [0, 19.2]] },
      { ref: 'z3', nom: 'Attente', parent: 'z1', chapelles: '3', contour: [[0, 19.2], [40, 19.2], [40, 28.8], [0, 28.8]] },
      { ref: 'z4', nom: 'Asperges 1', parent: 'z1', chapelles: '4-7', contour: [[0, 28.8], [40, 28.8], [40, 67.2], [0, 67.2]] },
    ],
    planches: [{ zone: 'z4', code: 'A1-1', x: 20, y: 40, longueurM: 38, largeurM: 1.2, orientationDeg: 90 }],
  };
}

const lire = (o: Objet): ReturnType<typeof lirePlanPrepare> => lirePlanPrepare(JSON.stringify(o));
function plan(o: Objet): PlanPrepare {
  const r = lire(o);
  if (!r.ok) throw new Error(`plan refusé : ${r.erreurs.join(' | ')}`);
  return r.plan;
}
function erreurs(o: Objet): readonly string[] {
  const r = lire(o);
  return r.ok ? [] : r.erreurs;
}
function avecChapelles(valeur: unknown): Objet {
  const o = exemple();
  (o.zones as Objet[])[3] = { ...(o.zones as Objet[])[3], chapelles: valeur };
  return o;
}
const chapellesDe = (p: PlanPrepare, i: number): unknown => (p.zones[i] as unknown as { chapelles?: unknown }).chapelles;

describe('T112 règle 4 : `chapelles` dans le fichier de plan', () => {
  it('« 1-2 », « 3 » et « 4-7 » sont lus ; une zone sans la clé a chapelles null (la grande serre elle-même)', () => {
    const p = plan(exemple());
    expect(chapellesDe(p, 0)).toBeNull();
    expect(chapellesDe(p, 1)).toEqual({ debut: 1, fin: 2 });
    expect(chapellesDe(p, 2)).toEqual({ debut: 3, fin: 3 });
    expect(chapellesDe(p, 3)).toEqual({ debut: 4, fin: 7 });
  });

  it('la dernière chapelle (13) est permise ; 13 sur 13 chapelles : « 11-13 »', () => {
    expect(chapellesDe(plan(avecChapelles('11-13')), 3)).toEqual({ debut: 11, fin: 13 });
  });

  it.each(['7-4', '0-2', 'a', '4-', '-4', '1.5', '2-3-4', '', ' 4-7 x'])('« %s » est refusé, avec le chemin zones[3].chapelles', (valeur) => {
    const e = erreurs(avecChapelles(valeur));
    expect(e.length).toBeGreaterThan(0);
    expect(e.some((l) => l.startsWith('zones[3].chapelles'))).toBe(true);
  });

  it('un nombre au lieu d\'un texte (4) est refusé', () => {
    expect(erreurs(avecChapelles(4)).some((l) => l.startsWith('zones[3].chapelles'))).toBe(true);
  });

  it('une fin au-delà des 13 chapelles de la grille (« 10-14 ») est refusée, le message donne 13', () => {
    const e = erreurs(avecChapelles('10-14')).filter((l) => l.startsWith('zones[3].chapelles'));
    expect(e).toHaveLength(1);
    expect(e[0]).toContain('13');
  });

  it('une zone dont le parent n\'est pas abrité par une serre à grille : refusée', () => {
    const o = exemple();
    (o.batiments as Objet[])[0] = { ...(o.batiments as Objet[])[0], grille: null };
    expect(erreurs(o).some((l) => l.startsWith('zones[1].chapelles'))).toBe(true);
  });

  it('une zone sans parent (parcelle) qui déclare des chapelles : refusée', () => {
    const o = exemple();
    (o.zones as Objet[]).push({ ref: 'z9', nom: 'Parcelle', chapelles: '1-2', contour: [[200, 0], [220, 0], [220, 20], [200, 20]] });
    expect(erreurs(o).some((l) => l.startsWith('zones[4].chapelles'))).toBe(true);
  });

  it('deux zones qui se recoupent en chapelles sont permises (tronçons différents)', () => {
    const o = exemple();
    (o.zones as Objet[])[2] = { ...(o.zones as Objet[])[2], chapelles: '2-3' };
    expect(erreurs(o)).toEqual([]);
    expect(chapellesDe(plan(o), 2)).toEqual({ debut: 2, fin: 3 });
  });
});
