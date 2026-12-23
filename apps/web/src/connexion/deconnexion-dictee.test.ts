/** T105 — téléphone partagé : l'accord et les phrases dictées en attente partent avec la session. */
import { expect, it } from 'vitest';
import { deconnecter } from './deconnexion.ts';

it('T105 : la déconnexion efface tout ce que la dictée a gardé', async () => {
  const m = new Map([
    ['planif.dictee.accord', '1'],
    ['planif.dictee.attente', '{}'],
    ['planif.theme', 'sombre'],
  ]);
  const stockage = {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (c: string) => m.get(c) ?? null,
    setItem: (c: string, v: string) => void m.set(c, v),
    removeItem: (c: string) => void m.delete(c),
  };
  const session = { utilisateurId: 'u1', email: 'a@b.fr', jetonAcces: 'x', jetonRenouvellement: 'y' };
  await deconnecter(session, { urlApi: '/api', fetch: () => Promise.resolve(new Response()), stockage, effacerBaseLocale: () => Promise.resolve() });
  expect([...m.keys()]).toEqual(['planif.theme']);
});
