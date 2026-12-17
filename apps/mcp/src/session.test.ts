import { exportJWK, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vitest';
import { emettreJetonAcces, genererCleSignature, jwksPublic, trousseauPublicDepuisJwks, verifierJetonAcces } from '../../api/src/auth/index.ts';
import { sessionDepuisEnv, variablesManquantes } from './session.ts';

const P = { emetteur: 'https://api.planif.test', audience: 'powersync-planif' };
const MAINTENANT = new Date('2026-10-10T08:00:00Z');
const UTILISATEUR = '0b6f2c1e-8a8e-4c55-9f53-5f0d3c3a1a01';

describe('session du serveur MCP : clés publiques seules (T104, relecture)', () => {
  it('le JWKS public de l’API vérifie les jetons qu’elle signe', async () => {
    const k1 = await genererCleSignature('k1');
    const trousseau = { active: await genererCleSignature('k2'), precedentes: [k1] };
    const publiques = await trousseauPublicDepuisJwks(JSON.stringify(await jwksPublic(trousseau)));
    expect(Object.keys(publiques.active)).toEqual(['kid', 'publique']);
    const jeton = await emettreJetonAcces({ cles: trousseau, ...P }, UTILISATEUR, MAINTENANT);
    expect(await verifierJetonAcces({ cles: publiques, ...P }, jeton, MAINTENANT)).toBe(UTILISATEUR);
    const ancien = await emettreJetonAcces({ cles: { active: k1, precedentes: [] }, ...P }, UTILISATEUR, MAINTENANT);
    expect(await verifierJetonAcces({ cles: publiques, ...P }, ancien, MAINTENANT)).toBe(UTILISATEUR);
  });

  it('une clé privée dans JWT_CLES_PUBLIQUES est refusée, sans la recopier dans le message', async () => {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const prive = { ...(await exportJWK(privateKey)), kid: 'k1', alg: 'RS256' };
    const json = JSON.stringify({ keys: [prive] });
    await expect(trousseauPublicDepuisJwks(json)).rejects.toThrow(/JWT_CLES_PUBLIQUES : la clé « k1 » est privée/);
    const message = await trousseauPublicDepuisJwks(json).then(
      () => '',
      (e: unknown) => (e instanceof Error ? e.message : ''),
    );
    expect(message).not.toContain(String(prive.d));
    for (const faux of ['', '{', '{"keys":[]}', '{"keys":[{"kid":"x","kty":"EC"}]}']) await expect(trousseauPublicDepuisJwks(faux)).rejects.toThrow(/JWT_CLES_PUBLIQUES/);
  });

  it('JWT_CLES_PRIVEES n’est jamais lue : sans JWT_CLES_PUBLIQUES, pas de session', async () => {
    const env = { DATABASE_URL: 'postgres://x@localhost/x', JWT_CLES_PRIVEES: '{"keys":[]}', JWT_EMETTEUR: 'e', JWT_AUDIENCE: 'a', PLANIF_JETON: 'j', PLANIF_FERME_ID: UTILISATEUR };
    expect(variablesManquantes(env)).toEqual(['JWT_CLES_PUBLIQUES']);
    expect(await sessionDepuisEnv(env)).toBeUndefined();
  });

  it('avec le JWKS public, la session est prête ; avec une clé privée, refus au lancement', async () => {
    const trousseau = { active: await genererCleSignature('k1'), precedentes: [] };
    const env = { DATABASE_URL: 'postgres://x@localhost/x', JWT_CLES_PUBLIQUES: JSON.stringify(await jwksPublic(trousseau)), JWT_EMETTEUR: 'e', JWT_AUDIENCE: 'a', PLANIF_JETON: 'j', PLANIF_FERME_ID: UTILISATEUR };
    const s = await sessionDepuisEnv(env);
    expect(s?.fermeId).toBe(UTILISATEUR);
    expect(s?.cles.active.kid).toBe('k1');
    await s?.pool.end();
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const prive = JSON.stringify({ keys: [{ ...(await exportJWK(privateKey)), kid: 'k1' }] });
    await expect(sessionDepuisEnv({ ...env, JWT_CLES_PUBLIQUES: prive })).rejects.toThrow(/privée/);
  });
});
