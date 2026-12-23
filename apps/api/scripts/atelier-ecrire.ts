/**
 * Atelier de la ferme, écriture (décision de Théophane, 2026-12-16 : « que tu puisses agir dedans »).
 * Écrit un plan (zones, bâtiments, planches, chemins, arbres, surfaces) dans une ferme de production en passant par la même route que
 * le téléphone (POST /sync/upload, toutes les règles du serveur), avec un jeton du gérant émis par une clé
 * jetable, propre à ce lancement. Le plan est chiffré (AES-256-GCM, clé = SHA-256 de l'identifiant de la
 * ferme visée, qui n'est jamais dans le dépôt) : il ne s'ouvre que pour cette ferme.
 * Garde-fous : chaque table écrite doit n'avoir aucune ligne vivante dans la ferme ; rien n'est supprimé. Un plan
 * marqué `complement` s'ajoute à ce qui existe, à condition qu'aucun de ses identifiants ne soit déjà pris.
 * Un plan à `lots` modifie l'existant (regroupement de serres) : chaque ligne touchée doit être vivante et avoir exactement
 * les valeurs d'avant notées dans le plan, sinon rien n'est écrit. Un lot part en un seul envoi, comme depuis le téléphone.
 * N'affiche que des comptes et les motifs de refus.
 * Usage : DATABASE_URL_PRODUCTION=… node apps/api/scripts/atelier-ecrire.ts <plan.enc>
 */
import { createDecipheriv, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { creerApp } from '../src/app.ts';
import { emettreJetonAcces, genererCleSignature, type ExpediteurCourriel } from '../src/auth/index.ts';

type Ligne = Record<string, unknown>;
/** Tables écrites, dans l'ordre d'envoi : zones (parentes d'abord), bâtiments, planches, chemins, arbres, surfaces. Chacune facultative. */
const TABLES = [['zones', 'zone'], ['batiments', 'batiment'], ['emplacements', 'emplacement'], ['chemins', 'chemin'], ['arbres', 'arbre'], ['surfaces', 'surface_plan']] as const;
interface Ecriture {
  readonly op: 'PUT' | 'PATCH';
  readonly table: string;
  readonly id: string;
  readonly donnees: Ligne;
}
interface Lot {
  readonly nom: string;
  readonly ecritures: readonly Ecriture[];
  /** Valeurs attendues en base avant l'écriture, pour chaque ligne modifiée. */
  readonly avant: readonly { readonly table: string; readonly id: string; readonly valeurs: Ligne }[];
}
type Plan = Partial<Record<(typeof TABLES)[number][0], Ligne[]>> & {
  /** Ajout à des tables déjà remplies : lignes neuves seulement. */
  readonly complement?: true;
  /** Modifications de l'existant ; un tel plan n'a rien d'autre. */
  readonly lots?: readonly Lot[];
  /** Refus causés par l'atelier, à archiver comme le téléphone le fait après lecture ; un tel plan n'a rien d'autre. */
  readonly refusAArchiver?: readonly string[];
};

const url = process.env.DATABASE_URL_PRODUCTION;
if (url === undefined || url === '') throw new Error('DATABASE_URL_PRODUCTION absente');
const chiffre = readFileSync(process.argv[2] ?? 'scripts/atelier/plan.enc');

function ouvrir(fermeId: string): Plan | null {
  const cle = createHash('sha256').update(fermeId).digest();
  try {
    const d = createDecipheriv('aes-256-gcm', cle, chiffre.subarray(0, 12));
    d.setAuthTag(chiffre.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(chiffre.subarray(28)), d.final()]).toString('utf8')) as Plan;
  } catch {
    return null;
  }
}

const pool = new pg.Pool({ connectionString: url, max: 4 });
const q = async (sql: string, p: unknown[] = []): Promise<Ligne[]> => (await pool.query(sql, p)).rows as Ligne[];

let fermeId = '';
let plan: Plan | null = null;
for (const f of await q(`SELECT id FROM ferme WHERE supprime_le IS NULL`)) {
  plan = ouvrir(String(f.id));
  if (plan !== null) {
    fermeId = String(f.id);
    break;
  }
}
if (plan === null) throw new Error('aucune ferme ne correspond au plan chiffré');

const ecrites = TABLES.filter(([cle]) => (plan[cle]?.length ?? 0) > 0);
for (const [cle, t] of ecrites) {
  if (plan.complement === true) {
    const pris = Number((await q(`SELECT count(*)::int AS n FROM ${t} WHERE id = ANY($1::uuid[])`, [(plan[cle] ?? []).map((l) => String(l.id))]))[0]?.n ?? -1);
    if (pris !== 0) throw new Error(`${String(pris)} ${t} du plan existent déjà : rien n'est écrit`);
    continue;
  }
  const n = Number((await q(`SELECT count(*)::int AS n FROM ${t} WHERE ferme_id = $1 AND supprime_le IS NULL`, [fermeId]))[0]?.n ?? -1);
  if (n !== 0) throw new Error(`la ferme a déjà ${String(n)} ${t} vivant(s) : rien n'est écrit`);
}
const gerant = (await q(`SELECT utilisateur_id FROM membre WHERE ferme_id = $1 AND role = 'gerant' AND etat = 'accepte' AND supprime_le IS NULL ORDER BY cree_le LIMIT 1`, [fermeId]))[0];
if (gerant === undefined) throw new Error('pas de gérant');

const EMETTEUR = 'https://atelier.local';
const AUDIENCE = 'atelier';
const cles = { active: await genererCleSignature('atelier'), precedentes: [] };
const expediteur: ExpediteurCourriel = { envoyer: () => Promise.resolve() };
const app = creerApp({ db: drizzle(pool), expediteur, cles, emetteur: EMETTEUR, audience: AUDIENCE, maintenant: () => new Date(), envoisMaxParMinute: 1_000 });
const jeton = await emettreJetonAcces({ cles, emetteur: EMETTEUR, audience: AUDIENCE }, String(gerant.utilisateur_id), new Date());

const ecriture = (table: string, l: Ligne): Ecriture => {
  const donnees: Ligne = {};
  for (const [k, v] of Object.entries(l)) if (!['id', 'cree_le', 'modifie_le'].includes(k)) donnees[k] = v;
  donnees.ferme_id = fermeId;
  return { op: 'PUT', table, id: String(l.id), donnees };
};
const ecritures = ecrites.flatMap(([cle, t]) => (plan[cle] ?? []).map((l) => ecriture(t, l)));
const lots = plan.lots ?? [];
if (lots.length > 0 && ecritures.length > 0) throw new Error('un plan à lots ne porte rien d’autre : rien n’est écrit');

/** Même valeur, que la base rende un nombre en texte ou un objet JSON. */
const forme = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  const t = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '?';
  return t.trim() !== '' && Number.isFinite(Number(t)) ? String(Number(t)) : t;
};
const refusAArchiver = plan.refusAArchiver ?? [];
if (refusAArchiver.length > 0 && (lots.length > 0 || ecritures.length > 0)) throw new Error('un plan qui archive des refus ne porte rien d’autre : rien n’est écrit');
const connues = new Set<string>(TABLES.map(([, t]) => t));
for (const lot of lots) {
  if (lot.ecritures.length === 0 || lot.ecritures.length > 500 || lot.ecritures.some((e) => !connues.has(e.table))) throw new Error('lot vide, trop gros ou table inconnue : rien n’est écrit');
  const attendues = new Map(lot.avant.map((x) => [x.id, x]));
  for (const e of lot.ecritures) {
    const ligne = (await q(`SELECT * FROM ${e.table} WHERE id = $1`, [e.id]))[0];
    if (e.op === 'PUT') {
      if (ligne !== undefined) throw new Error(`une ligne neuve de ${e.table} existe déjà : rien n'est écrit`);
      continue;
    }
    const attendue = attendues.get(e.id);
    if (ligne === undefined || attendue === undefined) throw new Error(`une ligne de ${e.table} manque : rien n'est écrit`);
    if (ligne.ferme_id !== fermeId || ligne.supprime_le !== null || Object.keys(e.donnees).some((k) => !(k in attendue.valeurs)) || Object.entries(attendue.valeurs).some(([k, v]) => forme(ligne[k]) !== forme(v))) {
      throw new Error(`une ligne de ${e.table} a changé depuis la préparation du plan : rien n'est écrit`);
    }
  }
}

let refus = 0;
async function envoyer(nom: string, lot: readonly Ecriture[]): Promise<boolean> {
  const res = await app.request('/sync/upload', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` }, body: JSON.stringify({ ecritures: lot }) });
  const corps = (await res.json()) as { refus?: { id: string; motif: string }[] };
  const r = corps.refus ?? [];
  refus += r.length;
  console.log(`${nom} : statut ${String(res.status)}, ${String(lot.length - r.length)} acceptées, ${String(r.length)} refusées`);
  const motifs = new Map<string, number>();
  for (const x of r) {
    const cle = `${lot.find((e) => e.id === x.id)?.table ?? '?'} : ${x.motif}`;
    motifs.set(cle, (motifs.get(cle) ?? 0) + 1);
  }
  for (const [cle, n] of motifs) console.log(`  refus ${cle} (${String(n)})`);
  if (res.status !== 200) refus += 1;
  return res.status === 200;
}
for (let i = 0; i < ecritures.length; i += 100) {
  if (!(await envoyer(`lot ${String(i / 100 + 1)}`, ecritures.slice(i, i + 100)))) break;
}
for (const [i, lot] of lots.entries()) {
  const ecrits = lot.ecritures.map((e) => (e.op === 'PUT' ? { ...e, donnees: { ...e.donnees, ferme_id: fermeId } } : e));
  // Un lot refusé, même en partie, arrête tout : le suivant ne part pas.
  if (!(await envoyer(`lot ${String(i + 1)}`, ecrits)) || refus > 0) break;
}
for (let i = 0; i < refusAArchiver.length; i += 100) {
  const archives = refusAArchiver.slice(i, i + 100).map((id): Ecriture => ({ op: 'PATCH', table: 'refus_synchro', id, donnees: { archive_le: new Date().toISOString() } }));
  if (!(await envoyer(`archivage ${String(i / 100 + 1)}`, archives))) break;
}
for (const [, t] of TABLES) {
  const n = Number((await q(`SELECT count(*)::int AS n FROM ${t} WHERE ferme_id = $1 AND supprime_le IS NULL`, [fermeId]))[0]?.n ?? -1);
  console.log(`${t} vivants : ${String(n)}`);
}
await pool.end();
if (refus > 0) process.exitCode = 1;
