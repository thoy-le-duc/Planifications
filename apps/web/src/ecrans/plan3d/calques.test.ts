/**
 * Tests d'acceptation T117 (règle 2) : les calques de la vue 3D (Noms, Travaux, Vannes, Arrosage et chauffage).
 * À l'ouverture, aucun n'est affiché. Le choix est retenu sur l'appareil (stockage local), sans danger si le
 * stockage est indisponible, plein, ou contient autre chose que ce qu'on y a écrit.
 *
 * Contrat (calques.ts) :
 *   `CALQUES_VIDES` : { noms: false, travaux: false, vannes: false, arrosage: false } ;
 *   `lireCalques(stockage?)` : les calques retenus, ou `CALQUES_VIDES` (jamais d'exception) ;
 *   `ecrireCalques(calques, stockage?)` : retient le choix ; sans effet (et sans exception) si le stockage refuse ;
 *   `stockage` : `{ getItem, setItem }` (défaut : `localStorage`, s'il existe).
 */
import { describe, expect, it } from 'vitest';
import { CALQUES_VIDES, ecrireCalques, lireCalques } from './calques.ts';

function stockageMemoire(): { getItem: (c: string) => string | null; setItem: (c: string, v: string) => void; contenu: Map<string, string> } {
  const contenu = new Map<string, string>();
  return { contenu, getItem: (c) => contenu.get(c) ?? null, setItem: (c, v) => void contenu.set(c, v) };
}

describe('T117 : calques de la 3D', () => {
  it('à l’ouverture, aucun calque n’est affiché', () => {
    expect(CALQUES_VIDES).toEqual({ noms: false, travaux: false, vannes: false, arrosage: false });
    expect(lireCalques(stockageMemoire())).toEqual(CALQUES_VIDES);
  });

  it('le choix est retenu : écrit puis relu à l’identique', () => {
    const s = stockageMemoire();
    ecrireCalques({ noms: true, travaux: false, vannes: true, arrosage: false }, s);
    expect(lireCalques(s)).toEqual({ noms: true, travaux: false, vannes: true, arrosage: false });
    ecrireCalques({ noms: true, travaux: true, vannes: true, arrosage: true }, s);
    expect(lireCalques(s)).toEqual({ noms: true, travaux: true, vannes: true, arrosage: true });
  });

  it('un stockage qui lève une exception (indisponible, plein) ne casse ni la lecture ni l’écriture', () => {
    const casse = {
      getItem: (): string | null => {
        throw new Error('stockage indisponible');
      },
      setItem: (): void => {
        throw new Error('quota dépassé');
      },
    };
    expect(lireCalques(casse)).toEqual(CALQUES_VIDES);
    expect(() => {
      ecrireCalques({ noms: true, travaux: true, vannes: true, arrosage: true }, casse);
    }).not.toThrow();
  });

  it.each(['pas du json', '"texte"', '42', 'null', '[1,2]', '{"noms":"oui","travaux":1}'])('un contenu illisible (%s) donne les calques vides', (brut) => {
    const s = stockageMemoire();
    s.setItem('planif.plan3d.calques', brut);
    expect(lireCalques(s)).toEqual(CALQUES_VIDES);
  });

  it('un contenu partiel garde ce qui est valide et laisse le reste éteint', () => {
    const s = stockageMemoire();
    s.setItem('planif.plan3d.calques', '{"noms":true,"vannes":"x","inconnu":true}');
    expect(lireCalques(s)).toEqual({ noms: true, travaux: false, vannes: false, arrosage: false });
  });

  it('la lecture rend un nouvel objet à chaque fois (jamais la constante partagée)', () => {
    expect(lireCalques(stockageMemoire())).not.toBe(CALQUES_VIDES);
  });
});
