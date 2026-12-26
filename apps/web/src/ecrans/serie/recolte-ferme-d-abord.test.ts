/** T168 — « pour l'an prochain » : à la saisie d'une série, l'itinéraire de la ferme passe avant celui de la bibliothèque. */
import { describe, expect, it } from 'vitest';
import { itinerairePropose, itinerairesDe, type Bibliotheque, type ItineraireLu } from './calculs.ts';

const it_ = (id: string, nom: string, commun: boolean): ItineraireLu => ({ id, especeId: 'e', varieteId: null, nom, commun, parametresTexte: '{}' });

describe('T168 : itinéraire proposé', () => {
  it('« Batavia (ma ferme) » avant « Batavia » de la bibliothèque', () => {
    const bib = { itineraires: [it_('1', 'Batavia', true), it_('2', 'Batavia (ma ferme)', false)] } as unknown as Bibliotheque;
    expect(itinerairePropose(itinerairesDe(bib, { especeId: 'e', varieteId: null }), '2027-W14')?.id).toBe('2');
  });
});
