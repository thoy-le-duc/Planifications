import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decoderSuite, encoderSuite, pageDe, TAILLE_PAGE } from './pagination.ts';

describe('pagination des réponses de l’agent (T104, règle 4)', () => {
  const ferme = randomUUID();

  it('pageDe : 200 lignes au plus, suite seulement s’il reste une ligne', () => {
    const lignes = Array.from({ length: TAILLE_PAGE + 1 }, (_, i) => i);
    expect(pageDe(lignes, 0)).toEqual({ lignes: lignes.slice(0, TAILLE_PAGE), prochain: TAILLE_PAGE });
    expect(pageDe(lignes.slice(0, TAILLE_PAGE), 400)).toEqual({ lignes: lignes.slice(0, TAILLE_PAGE), prochain: null });
    expect(pageDe([], 0).prochain).toBeNull();
  });

  it('un jeton relu par la même ferme, le même outil et les mêmes arguments rend son décalage', () => {
    const s = encoderSuite(ferme, 'series', { zone_id: 'z', du: '2026-01-01' }, 200);
    expect(decoderSuite(s, ferme, 'series', { du: '2026-01-01', zone_id: 'z', suite: s })).toBe(200);
    expect(s).not.toContain(ferme);
    expect(Buffer.from(s, 'base64url').toString('utf8')).not.toContain(ferme);
  });

  it('autre ferme, autre outil, autres arguments ou jeton forgé : invalide', () => {
    const s = encoderSuite(ferme, 'series', {}, 200);
    expect(decoderSuite(s, randomUUID(), 'series', {})).toBeNull();
    expect(decoderSuite(s, ferme, 'vannes', {})).toBeNull();
    expect(decoderSuite(s, ferme, 'series', { zone_id: 'z' })).toBeNull();
    for (const faux of ['curseur-bidon', '', '!!!', Buffer.from('{"e":"x","d":200}').toString('base64url'), 'a'.repeat(300)]) {
      expect(decoderSuite(faux, ferme, 'series', {})).toBeNull();
    }
    for (const d of [0, -200, 1.5, 1e12]) expect(decoderSuite(encoderSuite(ferme, 'series', {}, d), ferme, 'series', {})).toBeNull();
  });
});
