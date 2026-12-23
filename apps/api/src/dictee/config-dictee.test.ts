/** Tests d'acceptation T105 (règle 8) — la clé se lit dans DEEPSEEK_API_KEY, facultative. */
import { describe, expect, it } from 'vitest';
import { lireConfig } from '../config.ts';

const ENV = { DATABASE_URL: 'postgres://x/y', JWT_CLES_PRIVEES: '{}', JWT_EMETTEUR: 'https://api.test', JWT_AUDIENCE: 'aud' };
const assistant = (env: Record<string, string>): unknown => (lireConfig({ ...ENV, ...env }) as unknown as { assistant?: unknown }).assistant;

describe('T105 : configuration de l’assistant', () => {
  it('DEEPSEEK_API_KEY donnée : config.assistant', () => {
    const cle = 'cle-factice-de-test';
    expect(assistant({ DEEPSEEK_API_KEY: cle })).toEqual({ cle });
  });
  it('absente ou vide : pas d’assistant, et l’API démarre quand même', () => {
    expect(assistant({})).toBeUndefined();
    expect(assistant({ DEEPSEEK_API_KEY: '' })).toBeUndefined();
  });
});
