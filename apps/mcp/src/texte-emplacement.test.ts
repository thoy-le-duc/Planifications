import { describe, expect, it } from 'vitest';
import { codesPossibles, formeCode, formeZone, lireTexteEmplacement, normaliser } from './texte-emplacement.ts';

describe('lecture d’un emplacement dicté (T104, trouver_emplacement)', () => {
  it('normalise sans casse, sans accents, espaces resserrés', () => {
    expect(normaliser('  Serre à  Légumes E ')).toBe('serre a legumes e');
    expect(formeCode(' e 1 ')).toBe('e1');
    expect(formeZone('La Serre E')).toBe('serre e');
    expect(formeZone('l’abri')).toBe('abri');
  });

  it('« planche N », « rang N », « pN » et « N » donnent P N et N, avec leurs zéros', () => {
    for (const t of ['planche 3', 'Rang 3', 'p3', 'P03', '3']) expect(codesPossibles(t)).toEqual(['p3', 'p03', 'p003', '3', '03', '003']);
    expect(codesPossibles('E12')).toEqual(['e12']);
    expect(codesPossibles('T2-P03')).toEqual(['t2-p03']);
  });

  it('« planche 3 du tunnel 2 » : codes et zone ; le texte entier reste aussi un code possible', () => {
    const l = lireTexteEmplacement('Planche 3 du Tunnel 2');
    expect(l.codeEntier).toBe('planche3dutunnel2');
    expect(l.avecZone).toEqual({ codes: ['p3', 'p03', 'p003', '3', '03', '003'], zone: 'tunnel 2' });
  });

  it('séparateurs : de la, de l’, dans le, en', () => {
    expect(lireTexteEmplacement('E1 de la serre E').avecZone?.zone).toBe('serre e');
    expect(lireTexteEmplacement("rang 4 de l'abri nord").avecZone).toEqual({ codes: ['p4', 'p04', 'p004', '4', '04', '004'], zone: 'abri nord' });
    expect(lireTexteEmplacement('E1 dans le tunnel 1').avecZone?.zone).toBe('tunnel 1');
    expect(lireTexteEmplacement('E1 en serre fraise').avecZone?.zone).toBe('serre fraise');
  });

  it('un code seul n’a pas de zone ; « E1 » ne devient jamais « E12 »', () => {
    const l = lireTexteEmplacement(' e1 ');
    expect(l.codeEntier).toBe('e1');
    expect(l.avecZone).toBeNull();
    expect(l.sansZone).toEqual(['e1']);
  });
});
