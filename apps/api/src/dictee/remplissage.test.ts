/** T144 — la consigne envoyée au modèle sait dire un nombre de plants à placer, et rien de plus de la ferme ne part. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { interroger } from './deepseek.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('T144 : la consigne', () => {
  it('décrit la clé "plants", avec un exemple de nombre de plants à planter', async () => {
    let envoye = '';
    vi.stubGlobal('fetch', (_: string, init: { body: string }) => {
      envoye = init.body;
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"actions":[]}' } }] })));
    });
    await interroger({ cle: 'cle-factice' }, 'j’ai 300 plants de tomates à mettre en E1', { zones: [], emplacements: [], especes: [], varietes: [], itineraires: [] });
    const corps = JSON.parse(envoye) as { messages: { content: string }[] };
    expect(corps.messages[0]?.content).toContain('"plants"');
    expect(Object.keys(JSON.parse(corps.messages[1]?.content ?? '{}') as object)).toEqual(['phrase', 'zones', 'cultures']);
  });
});
