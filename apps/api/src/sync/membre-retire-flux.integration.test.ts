/**
 * T125, règles 4 et 7 — contre le VRAI service PowerSync : membre de deux fermes, retiré de l'une
 * par l'API, abonnement encore ouvert. Exécution et saut : comme
 * refus-ferme-quittee.integration.test.ts. Contrat : ../auth/test/contrat-membres.ts.
 *
 * Le téléphone est ici un client brut du protocole : aucun code neuf sur l'appareil, donc la même
 * chose vaut pour un téléphone pas encore mis à jour.
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { creerApp } from '../app.ts';
import { emettreJetonAcces, genererCleSignature, jwksPublic, type TrousseauCles } from '../auth/index.ts';
import { MESSAGE_ANCIEN_MEMBRE } from '../auth/test/contrat-membres.ts';
import { ajouterMembre, creerBaseJetable, creerFerme, creerUtilisateur, EN_CI, peuplerFerme, URL_BASE, type BaseJetable } from './test/base-jetable.ts';
import { attendreSynchro, demarrerPowerSync, dockerDisponible, servirJwks, type LigneRecue, type ServicePowerSync } from './test/powersync.ts';

const EMETTEUR = 'https://api.planif.test';
const AUDIENCE = 'powersync-planif';

const manques: string[] = [];
if (URL_BASE === '') manques.push('DATABASE_URL absente');
else {
  const c = new pg.Client({ connectionString: URL_BASE });
  await c.connect();
  const r = await c.query<{ wal_level: string }>('SHOW wal_level');
  await c.end();
  if (r.rows[0]?.wal_level !== 'logical') manques.push('Postgres sans wal_level=logical');
}
if (!dockerDisponible()) manques.push('Docker indisponible');
if (manques.length > 0) {
  if (EN_CI) {
    describe('T125 : membre retiré (PowerSync)', () => {
      it('prérequis réunis en CI', () => {
        throw new Error(`Prérequis manquants en CI : ${manques.join(', ')}.`);
      });
    });
  } else console.warn(`[T125] tests PowerSync sautés : ${manques.join(', ')}.`);
}
const decrire = manques.length > 0 ? describe.skip : describe;

interface Message {
  readonly checkpoint?: { readonly buckets: readonly { readonly bucket: string }[] };
  readonly checkpoint_diff?: { readonly removed_buckets?: readonly string[] };
  readonly checkpoint_complete?: unknown;
  readonly data?: {
    readonly bucket: string;
    readonly data?: readonly { readonly op: string; readonly object_type?: string; readonly object_id?: string; readonly data?: string | null }[];
  };
}

/** Un téléphone qui reste abonné : ce qu'il garde, point de contrôle après point de contrôle. */
async function abonner(url: string, jeton: string): Promise<{ jusqua(condition: (lignes: readonly LigneRecue[]) => boolean): Promise<LigneRecue[]>; fermer(): Promise<void> }> {
  const res = await fetch(`${url}/sync/stream`, {
    method: 'POST',
    headers: { authorization: `Token ${jeton}`, 'content-type': 'application/json' },
    body: JSON.stringify({ buckets: [], include_checksum: true, raw_data: true, client_id: randomUUID(), streams: { include_defaults: true, subscriptions: [] } }),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status !== 200 || res.body === null) throw new Error(`synchro refusée : ${String(res.status)}`);
  const lecteur = (res.body as ReadableStream<Uint8Array>).getReader();
  const decodeur = new TextDecoder();
  const buckets = new Map<string, Map<string, LigneRecue>>();
  let tampon = '';
  return {
    async jusqua(condition) {
      for (;;) {
        const fin = tampon.indexOf('\n');
        if (fin < 0) {
          const { value, done } = await lecteur.read();
          if (done) throw new Error('flux terminé');
          tampon += decodeur.decode(value, { stream: true });
          continue;
        }
        const texte = tampon.slice(0, fin).trim();
        tampon = tampon.slice(fin + 1);
        if (texte === '') continue;
        const m = JSON.parse(texte) as Message;
        if (m.checkpoint !== undefined) {
          const gardes = new Set(m.checkpoint.buckets.map((b) => b.bucket));
          for (const b of [...buckets.keys()]) if (!gardes.has(b)) buckets.delete(b);
        }
        for (const b of m.checkpoint_diff?.removed_buckets ?? []) buckets.delete(b);
        if (m.data !== undefined) {
          const lignes = buckets.get(m.data.bucket) ?? new Map<string, LigneRecue>();
          buckets.set(m.data.bucket, lignes);
          for (const op of m.data.data ?? []) {
            const cle = `${op.object_type ?? ''}:${op.object_id ?? ''}`;
            if (op.op === 'PUT' && op.object_type !== undefined && op.object_id !== undefined) {
              lignes.set(cle, { table: op.object_type, id: op.object_id, donnees: typeof op.data === 'string' ? (JSON.parse(op.data) as Record<string, unknown>) : {} });
            } else if (op.op === 'REMOVE') lignes.delete(cle);
            else if (op.op === 'CLEAR') lignes.clear();
          }
        }
        if (m.checkpoint_complete !== undefined) {
          const toutes = [...buckets.values()].flatMap((b) => [...b.values()]);
          if (condition(toutes)) return toutes;
        }
      }
    },
    async fermer() {
      await lecteur.cancel().catch(() => undefined);
    },
  };
}

decrire('T125 : membre retiré, contre le service PowerSync', { timeout: 90_000 }, () => {
  let source: BaseJetable | undefined;
  let stockage: BaseJetable | undefined;
  let jwks: Awaited<ReturnType<typeof servirJwks>> | undefined;
  let service: ServicePowerSync | undefined;
  let cles: TrousseauCles;
  let app: ReturnType<typeof creerApp>;
  const ids = { a: '', b: '', paul: '', gerant: '', membreA: '', serieA: '', serieB: '' };
  const jetons = { paul: '', gerant: '' };

  const deA = (l: LigneRecue): boolean => (l.table === 'ferme' && l.id === ids.a) || l.donnees.ferme_id === ids.a;
  const deB = (lignes: readonly LigneRecue[]): string[] =>
    lignes
      .filter((l) => (l.table === 'ferme' && l.id === ids.b) || l.donnees.ferme_id === ids.b)
      .map((l) => `${l.table}:${l.id}`)
      .sort();

  beforeAll(async () => {
    const s = await creerBaseJetable('t125_flux');
    source = s;
    const st = await creerBaseJetable('t125_flux_ps', false);
    stockage = st;
    ids.a = await creerFerme(s.pool, 'Ferme quittée');
    ids.b = await creerFerme(s.pool, 'Ferme gardée');
    ids.paul = (await creerUtilisateur(s.pool)).id;
    ids.gerant = (await creerUtilisateur(s.pool)).id;
    await ajouterMembre(s.pool, ids.gerant, ids.a, { role: 'gerant' });
    await ajouterMembre(s.pool, ids.paul, ids.a);
    await ajouterMembre(s.pool, ids.paul, ids.b);
    ids.serieA = (await peuplerFerme(s.pool, ids.a)).serie;
    ids.serieB = (await peuplerFerme(s.pool, ids.b)).serie;
    const { rows } = await s.pool.query<{ id: string }>(`SELECT id FROM membre WHERE ferme_id = $1 AND utilisateur_id = $2`, [ids.a, ids.paul]);
    ids.membreA = rows[0]?.id ?? '';
    cles = { active: await genererCleSignature('cle-t125-flux'), precedentes: [] };
    app = creerApp({ db: drizzle(s.pool), cles, emetteur: EMETTEUR, audience: AUDIENCE });
    for (const q of ['paul', 'gerant'] as const) jetons[q] = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, ids[q], new Date());
    jwks = await servirJwks(await jwksPublic(cles));
    service = await demarrerPowerSync({ urlSource: s.url, urlStockage: st.url, jwksUri: jwks.url, audience: AUDIENCE });
    await attendreSynchro(service.url, jetons.paul, (l) => l.some((x) => x.id === ids.serieA) && l.some((x) => x.id === ids.serieB), 60_000);
  }, 180_000);

  afterAll(async () => {
    service?.arreter();
    await jwks?.fermer();
    await source?.supprimer();
    await stockage?.supprimer();
  }, 60_000);

  it('abonnement ouvert : la ferme quittée disparaît, l’autre reste entière, la saisie hors ligne est refusée et le message arrive', async () => {
    if (service === undefined) throw new Error('service absent');
    const telephone = await abonner(service.url, jetons.paul);
    try {
      const avant = await telephone.jusqua((l) => l.some((x) => x.id === ids.serieA) && l.some((x) => x.id === ids.serieB));
      expect(avant.some(deA)).toBe(true);

      const retrait = await app.request(`/fermes/${ids.a}/membres/${ids.membreA}`, { method: 'DELETE', headers: { authorization: `Bearer ${jetons.gerant}` } });
      expect(retrait.status).toBe(204);
      const apres = await telephone.jusqua((l) => !l.some(deA));
      expect(deB(apres)).toEqual(deB(avant));

      // Saisie faite hors ligne avant de savoir : refusée, et le refus redescend.
      const id = randomUUID();
      const donnees = { ferme_id: ids.a, type: 'observation', date: '2026-10-01', horodatage: '2026-10-01T06:00:00.000Z', auteur_id: ids.paul, source: 'tap', serie_id: ids.serieA, emplacement_ids: '[]', photos: '[]', detail: JSON.stringify({ nature: 'autre' }), note: 'x' };
      const envoi = await app.request('/sync/upload', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${jetons.paul}` },
        body: JSON.stringify({ ecritures: [{ op: 'PUT', table: 'evenement', id, donnees }] }),
      });
      expect(await envoi.json()).toEqual({ refus: [{ table: 'evenement', id, motif: 'ferme_interdite' }] });
      const fin = await telephone.jusqua((l) => l.some((x) => x.table === 'refus_synchro'));
      const refus = fin.filter((x) => x.table === 'refus_synchro');
      expect(refus.map((r) => [r.donnees.message, r.donnees.ferme_id])).toEqual([[MESSAGE_ANCIEN_MEMBRE, null]]);
      expect(fin.some(deA), 'rien de la ferme quittée').toBe(false);
      expect(JSON.stringify(refus)).not.toContain('Ferme quittée');
    } finally {
      await telephone.fermer();
    }
  });
});
