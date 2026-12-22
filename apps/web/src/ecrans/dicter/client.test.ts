/** Tests d'acceptation T105 — client de la route de dictée (faux fetch). Contrat : core/src/dictee/test/contrat.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { DemandeDictee, ResultatDictee } from '../../../../../packages/core/src/dictee/test/contrat.ts';

const CHEMIN = './client.ts';
type Creer = (o: { baseUrl: string; fetch: typeof fetch; jeton: () => Promise<string> }) => { envoyer(fermeId: string, d: DemandeDictee): Promise<ResultatDictee> };
let creer: Creer;
beforeAll(async () => {
  creer = ((await import(/* @vite-ignore */ CHEMIN)) as { creerClientDictee: Creer }).creerClientDictee;
});

const DEMANDE = { texte: 'planté', aujourdhui: '2026-09-30' };
const envoyer = (f: typeof fetch, jeton: () => Promise<string> = () => Promise.resolve('jeton')) => creer({ baseUrl: '/api', fetch: f, jeton }).envoyer('ferme-1', DEMANDE);
const repond = (statut: number, corps: string): typeof fetch => () => Promise.resolve(new Response(corps, { status: statut }));

describe('T105 : client', () => {
  it('POST sur la ferme, avec le jeton et le seul corps de la demande', async () => {
    const vus: { url: string; init: RequestInit | undefined }[] = [];
    const r = await envoyer((url, init) => {
      vus.push({ url: url as string, init });
      return Promise.resolve(new Response('{"actions":[]}', { status: 200 }));
    });
    expect(r).toEqual({ ok: true, actions: [] });
    expect(vus[0]?.url).toBe('/api/fermes/ferme-1/dictee');
    expect(vus[0]?.init?.method).toBe('POST');
    expect(new Headers(vus[0]?.init?.headers).get('authorization')).toBe('Bearer jeton');
    expect(JSON.parse(vus[0]?.init?.body as string)).toEqual(DEMANDE);
  });

  it.each([
    [503, '{"erreur":"assistant_non_configure"}', 'non_configure'],
    [429, '{"erreur":"trop_de_demandes"}', 'trop_de_demandes'],
    [502, '{"erreur":"assistant_indisponible"}', 'indisponible'],
    [502, '{"erreur":"reponse_illisible"}', 'illisible'],
    [504, '{"erreur":"assistant_trop_lent"}', 'trop_lent'],
    [400, '{"erreur":"texte_trop_long"}', 'texte_trop_long'],
    [404, 'Not Found', 'non_disponible'],
    [401, '{"erreur":"non_authentifie"}', 'erreur'],
    [500, 'panne', 'erreur'],
    [200, '<html>', 'illisible'],
    [200, '{"autre":1}', 'illisible'],
  ])('%i %s → %s', async (statut, corps, raison) => {
    expect(await envoyer(repond(statut, corps))).toEqual({ ok: false, raison });
  });

  it('réseau ou jeton en échec : hors ligne, jamais d’exception', async () => {
    const hs: typeof fetch = () => Promise.reject(new TypeError('réseau'));
    expect(await envoyer(hs)).toEqual({ ok: false, raison: 'hors_ligne' });
    expect(await envoyer(repond(200, '{"actions":[]}'), () => Promise.reject(new Error('renouvellement')))).toEqual({ ok: false, raison: 'hors_ligne' });
  });
});
