/**
 * Atelier de la ferme, lecture (décision de Théophane, 2026-12-16 : « que tu puisses agir dedans »).
 * Lit dans la base de production les fermes et leur plan, et télécharge la photo IGN autour de chaque
 * origine de plan. Écrit tout dans un dossier ; le workflow le chiffre avec la clé publique de
 * scripts/atelier/cle-publique.pem avant de le publier (dépôt public : rien en clair).
 * Usage : DATABASE_URL_PRODUCTION=… node apps/api/scripts/atelier-lire.ts <dossier>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const dossier = process.argv[2] ?? 'sortie-atelier';
const url = process.env.DATABASE_URL_PRODUCTION;
if (url === undefined || url === '') throw new Error('DATABASE_URL_PRODUCTION absente');
mkdirSync(join(dossier, 'tuiles'), { recursive: true });

const client = new pg.Client({ connectionString: url });
await client.connect();
const q = async (sql: string, p: unknown[] = []): Promise<Record<string, unknown>[]> => (await client.query(sql, p)).rows as Record<string, unknown>[];

const fermes = await q(`SELECT id, nom, position, origine_plan, cree_le FROM ferme WHERE supprime_le IS NULL ORDER BY cree_le`);
const sortie: Record<string, unknown> = { lu_le: new Date().toISOString(), fermes: [] };
for (const f of fermes) {
  const id = f.id;
  const membres = await q(`SELECT m.role, m.etat, u.nom FROM membre m JOIN utilisateur u ON u.id = m.utilisateur_id WHERE m.ferme_id = $1 AND m.supprime_le IS NULL`, [id]);
  const batiments = await q(`SELECT * FROM batiment WHERE ferme_id = $1 AND supprime_le IS NULL ORDER BY nom`, [id]);
  const zones = await q(`SELECT id, nom, type_abri, equipements_abri, contour, zone_parente_id, chapelle_debut, chapelle_fin, troncon FROM zone WHERE ferme_id = $1 AND supprime_le IS NULL ORDER BY nom`, [id]);
  const emplacements = await q(`SELECT id, zone_id, code, sorte, longueur_m, largeur_m, placement_x_m, placement_y_m, orientation_deg, actif_au FROM emplacement WHERE ferme_id = $1 AND supprime_le IS NULL ORDER BY code`, [id]);
  const chemins = await q(`SELECT * FROM chemin WHERE ferme_id = $1 AND supprime_le IS NULL`, [id]);
  const arbres = await q(`SELECT * FROM arbre WHERE ferme_id = $1 AND supprime_le IS NULL`, [id]);
  const surfaces = await q(`SELECT * FROM surface_plan WHERE ferme_id = $1 AND supprime_le IS NULL`, [id]);
  const evenements = await q(`SELECT id, type, date, horodatage, source, detail, note FROM evenement WHERE ferme_id = $1 ORDER BY horodatage DESC LIMIT 200`, [id]);
  const refus = await q(`SELECT id, nom_table, ligne_id, operation, motif, message, cree_le, archive_le FROM refus_synchro WHERE ferme_id = $1 ORDER BY cree_le DESC LIMIT 300`, [id]);
  const compte = async (table: string): Promise<number> => Number((await q(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ferme_id = $1`, [id]))[0]?.n ?? 0);
  const comptes: Record<string, number> = {};
  for (const t of ['serie', 'occupation', 'assolement', 'evenement', 'chemin', 'point_plan', 'lieu_rangement']) {
    try { comptes[t] = await compte(t); } catch { comptes[t] = -1; }
  }
  (sortie.fermes as unknown[]).push({ ...f, membres, batiments, zones, emplacements, chemins, arbres, surfaces, evenements, refus, comptes });
}
await client.end();
writeFileSync(join(dossier, 'fermes.json'), JSON.stringify(sortie, null, 1));

// Photo IGN (WMTS, jeu PM) autour de chaque origine de plan : zoom 18, 9 × 9 tuiles (~990 m de côté).
const ZOOM = 18;
for (const f of fermes) {
  const o = (f.origine_plan ?? f.position) as { latitude?: number; longitude?: number } | null;
  if (o?.latitude === undefined || o.longitude === undefined) continue;
  const n = 2 ** ZOOM;
  const x = Math.floor(((o.longitude + 180) / 360) * n);
  const lat = (o.latitude * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n);
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const p = new URLSearchParams({ SERVICE: 'WMTS', REQUEST: 'GetTile', VERSION: '1.0.0', LAYER: 'ORTHOIMAGERY.ORTHOPHOTOS', STYLE: 'normal', TILEMATRIXSET: 'PM', TILEMATRIX: String(ZOOM), TILEROW: String(y + dy), TILECOL: String(x + dx), FORMAT: 'image/jpeg' });
      const r = await fetch(`https://data.geopf.fr/wmts?${p.toString()}`);
      if (r.ok) writeFileSync(join(dossier, 'tuiles', `${String(f.id)}_${String(ZOOM)}_${String(x + dx)}_${String(y + dy)}.jpg`), Buffer.from(await r.arrayBuffer()));
    }
  }
}
console.log(`atelier : ${String(fermes.length)} ferme(s) lue(s)`);
