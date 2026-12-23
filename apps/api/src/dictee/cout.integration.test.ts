/** T105 — suivi du coût : deux nombres par appel, jamais la phrase ; modèle et adresse configurables. */
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature } from '../auth/index.ts';
import { lireConfig } from '../config.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, decrireAvecBase, type BaseJetable } from '../sync/test/base-jetable.ts';
import { creerFauxDeepSeek, type FauxDeepSeek } from './test/faux-deepseek.ts';

decrireAvecBase('T105')('T105 : coût et modèle', () => {
  let base: BaseJetable;
  let faux: FauxDeepSeek;
  beforeAll(async () => {
    faux = await creerFauxDeepSeek();
    base = await creerBaseJetable('t105c');
  }, 120_000);
  afterAll(async () => {
    await faux.fermer();
    await base.supprimer();
  });

  it('garde le nombre de jetons seul, et le modèle configuré part dans la requête', async () => {
    const ferme = await creerFerme(base.pool, 'Ferme');
    const moi = await creerUtilisateur(base.pool);
    await ajouterMembre(base.pool, moi.id, ferme);
    const cles = { active: await genererCleSignature('cle-t105c'), precedentes: [] };
    const jeton = { cles, emetteur: 'https://api.test', audience: 'aud' };
    const maintenant = new Date('2026-12-22T08:00:00Z');
    await base.pool.query(`INSERT INTO securite.appel_assistant (id, utilisateur_id, cree_le) VALUES (gen_random_uuid(), $1, '2025-01-01')`, [moi.id]);
    const app = creerApp({ db: drizzle(base.pool), ...jeton, maintenant: () => maintenant, assistant: { cle: 'factice', urlBase: faux.url, modele: 'modele-choisi' } });
    faux.repondre({
      corpsBrut: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"actions":[]}' } }], usage: { prompt_tokens: 812, completion_tokens: 45 } }),
    });
    const r = await app.request(`/fermes/${ferme}/dictee`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await emettreJetonAcces(jeton, moi.id, maintenant)}` },
      body: JSON.stringify({ texte: 'phrase-temoin', aujourdhui: '2026-12-22' }),
    });
    expect(r.status).toBe(200);
    const envoye = JSON.parse(faux.requetes[0]?.brut ?? '{}') as { model: string; thinking: unknown };
    expect([envoye.model, envoye.thinking]).toEqual(['modele-choisi', { type: 'disabled' }]);
    const { rows } = await base.pool.query<Record<string, unknown>>('SELECT * FROM securite.appel_assistant');
    // La ligne de plus de 400 jours est partie au passage.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ utilisateur_id: moi.id, jetons_entree: 812, jetons_sortie: 45 });
    expect(JSON.stringify(rows)).not.toContain('phrase-temoin');
  });

  it('DEEPSEEK_URL : https seulement, et le message ne cite pas la clé', () => {
    const env = { DATABASE_URL: 'x', JWT_CLES_PRIVEES: '{}', JWT_EMETTEUR: 'e', JWT_AUDIENCE: 'a', DEEPSEEK_API_KEY: 'cle-factice' };
    expect(lireConfig({ ...env, DEEPSEEK_URL: 'https://exemple.test/v1', DEEPSEEK_MODELE: 'm' }).assistant).toEqual({ cle: 'cle-factice', urlBase: 'https://exemple.test/v1', modele: 'm' });
    for (const url of ['http://exemple.test', 'https://exemple.test/', 'nimporte']) {
      expect(() => lireConfig({ ...env, DEEPSEEK_URL: url })).toThrow(/^DEEPSEEK_URL invalide(?!.*cle-factice)/);
    }
  });
});
