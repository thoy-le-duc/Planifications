/** T128 — « Dupliquer » une serre copie sa couverture, celle du brouillon comprise ; la copie s'écrit avec elle. */
import { expect, it } from 'vitest';
import { changementsDuBrouillon } from './brouillon.ts';
import type { Batiment, Zone } from './donnees.ts';
import { analyserSource, preparerDuplication } from './duplication.tsx';

const zone: Zone = { id: 'z', nom: 'Serre', contour: null, parenteId: null, typeAbri: 'serre' };
const serre: Batiment = { id: 'b', nom: 'Serre', type: 'serre_chapelle', centre: { x: 0, y: 0 }, orientationDeg: 0, longueurM: 40, largeurM: 19.2, hauteurM: 6, zoneId: 'z', couverture: 'verre_solaire', nouveau: false };

it('T128 : la copie d’une serre garde sa couverture', () => {
  const contexte = { batiments: [serre], planches: [], emplacements: [], infos: new Map([['z', { zone, affiche: null, abritee: true, aire: 0 }]]), racineId: 'z' };
  const source = analyserSource(contexte);
  if (typeof source === 'string') throw new Error(source);
  let n = 0;
  const { batiments } = preparerDuplication(contexte, source, { nombre: 2, ecartM: 4 }, () => `n${String((n += 1))}`);
  expect(batiments.map((b) => b.couverture)).toEqual(['verre_solaire', 'verre_solaire']);
  const ecrits = changementsDuBrouillon({ batiments: [serre], brouillonBatiments: new Map(batiments.map((b) => [b.id, b])), zones: [zone], planches: [], emplacements: [], brouillonPlanches: new Map(), brouillonZones: new Map(), zonesAbritees: new Set(['z']) });
  expect(ecrits.map((c) => c.sorte === 'batiment' && c.valeurs.couverture)).toEqual(['verre_solaire', 'verre_solaire']);
});
