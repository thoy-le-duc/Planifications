/**
 * Tests d'acceptation T103 — « la ferme vit » : une vanne est « en cours » si un apport saisi couvre
 * l'heure affichée (T100) ; sans apport, rien n'est inventé. Partie pure (plan3d/vannes.ts).
 * 8 h à 9 h (UTC) : 8 h 30 est dedans, 9 h 30 est dehors, 9 h pile aussi (la fin est exclue).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { COULEUR_ESTOMPEE, type SceneFiltree, type VolumeFiltre } from './scene.ts';
import type { ModuleVannes3d } from './test/contrat-vannes.ts';

interface ModuleEnCours {
  vannesEnCours(irrigations: readonly { readonly secteurId: string; readonly horodatage: string; readonly dureeMinutes: number }[], instantMs: number): Set<string>;
  planchesEnCours(reperes: readonly { readonly id: string; readonly planches: readonly string[] }[], enCours: ReadonlySet<string>): Set<string>;
  phraseArrosage(irrigation: { readonly horodatage: string; readonly dureeMinutes: number } | null): string | null;
  colorer: ModuleVannes3d['colorer'] extends (f: infer F, o: infer O) => infer R ? (f: F, o: O & { readonly arrosage?: ReadonlySet<string> | null }) => R : never;
}

let m: ModuleEnCours;
beforeAll(async () => {
  m = (await import(/* @vite-ignore */ './vannes.ts')) as unknown as ModuleEnCours;
});

const T = (h: number, mn = 0): number => Date.UTC(2026, 9, 19, h, mn);
const APPORT = { secteurId: 'v12', horodatage: '2026-10-19T08:00:00.000Z', dureeMinutes: 60 };

describe('T103 : vanne « en cours » d’après l’apport saisi', () => {
  it('apport de 8 h à 9 h : en cours à 8 h 30', () => {
    expect([...m.vannesEnCours([APPORT], T(8, 30))]).toEqual(['v12']);
  });

  it('apport de 8 h à 9 h : pas en cours à 9 h 30, ni à 9 h pile, ni à 7 h 59 ; en cours à 8 h pile', () => {
    expect(m.vannesEnCours([APPORT], T(9, 30)).size).toBe(0);
    expect(m.vannesEnCours([APPORT], T(9)).size).toBe(0);
    expect(m.vannesEnCours([APPORT], T(7, 59)).size).toBe(0);
    expect(m.vannesEnCours([APPORT], T(8)).has('v12')).toBe(true);
  });

  it('sans apport, rien n’est inventé ; une durée nulle ou un horodatage illisible ne comptent pas', () => {
    expect(m.vannesEnCours([], T(8, 30)).size).toBe(0);
    expect(m.vannesEnCours([{ ...APPORT, dureeMinutes: 0 }], T(8)).size).toBe(0);
    expect(m.vannesEnCours([{ ...APPORT, horodatage: 'pas une date' }], T(8, 30)).size).toBe(0);
  });

  it('plusieurs vannes : seules celles couvertes sont en cours', () => {
    const autre = { secteurId: 'v13', horodatage: '2026-10-19T10:00:00.000Z', dureeMinutes: 30 };
    expect([...m.vannesEnCours([APPORT, autre], T(10, 10))]).toEqual(['v13']);
  });

  it('les planches d’une vanne en cours : celles de son repère, pas les autres', () => {
    const reperes = [
      { id: 'v12', planches: ['p3', 'p4'] },
      { id: 'v13', planches: ['pc1'] },
    ];
    expect([...m.planchesEnCours(reperes, new Set(['v12']))].sort()).toEqual(['p3', 'p4']);
    expect(m.planchesEnCours(reperes, new Set()).size).toBe(0);
  });

  it('la phrase de la fiche dit l’heure de fin (heure de Paris) ; aucune phrase sans apport', () => {
    expect(m.phraseArrosage(APPORT)).toBe('arrose en ce moment, jusqu’à 11 h');
    expect(m.phraseArrosage({ horodatage: '2026-10-19T08:00:00.000Z', dureeMinutes: 90 })).toBe('arrose en ce moment, jusqu’à 11 h 30');
    expect(m.phraseArrosage(null)).toBeNull();
  });

  it('coloration : les planches arrosées prennent une teinte d’eau, sans être estompées ; les autres ne changent pas', () => {
    const volume = (id: string): VolumeFiltre => ({ id, code: id, zoneId: 'z', x: 0, z: 0, longueur: 30, largeur: 0.8, hauteur: 0.3, angle: 0, placee: true, couleur: '#aa0000', cleFamille: null, culture: 'Tomate', occupationId: null, estompe: false, hauteurRendue: 0.3 });
    const filtree: SceneFiltree = { semaine: 0, libelleSemaine: 'S43', socles: [], batiments: [], volumes: [volume('p3'), volume('p4')] };
    const r = m.colorer(filtree, { irrigation: null, evidence: null, arrosage: new Set(['p3']) });
    const [p3, p4] = r.volumes;
    expect(p3?.couleur).not.toBe('#aa0000');
    expect(p3?.estompe).toBe(false);
    expect(p3?.couleur).not.toBe(COULEUR_ESTOMPEE);
    expect(p4?.couleur).toBe('#aa0000');
    // Aucun arrosage, aucun filtre : la scène elle-même.
    expect(m.colorer(filtree, { irrigation: null, evidence: null, arrosage: new Set() })).toBe(filtree);
  });
});
