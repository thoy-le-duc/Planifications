/**
 * T123 : aides des tests de sauvegarde : lancement des scripts dans un environnement propre et
 * faux serveur S3 local, qui vérifie la signature SigV4. Aucune clé n'est écrite ici : elles sont
 * tirées au hasard à chaque lancement.
 */
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RACINE = fileURLToPath(new URL('../../../../', import.meta.url));
export const SAUVEGARDER = `${RACINE}scripts/sauvegarde/sauvegarder.sh`;
export const RESTAURER = `${RACINE}scripts/sauvegarde/restaurer.sh`;
export const AUCUNE = 'AUCUNE SAUVEGARDE FAITE';

export const REGLAGES = [
  'DATABASE_URL_PRODUCTION',
  'SAUVEGARDE_CLE_PUBLIQUE',
  'SAUVEGARDE_S3_ADRESSE',
  'SAUVEGARDE_S3_REGION',
  'SAUVEGARDE_S3_ESPACE',
  'SAUVEGARDE_S3_CLE_ID',
  'SAUVEGARDE_S3_CLE_SECRETE',
] as const;

export interface Resultat {
  readonly code: number | null;
  readonly sortie: string;
  /** Ce qui restait dans TMPDIR à la sortie du script. */
  readonly restes: readonly string[];
}

/** Environnement du test sans adresses de base, réglages de sauvegarde ni mandataire. */
function environnementPropre(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([nom]) => !/^(DATABASE_URL|SAUVEGARDE_|PG)|_proxy$/i.test(nom)),
  );
}

/** Asynchrone : le faux serveur S3 répond depuis ce même processus. */
export async function lancer(script: string, reglages: NodeJS.ProcessEnv, args: readonly string[] = []): Promise<Resultat> {
  if (!existsSync(script)) throw new Error(`script absent : ${script.slice(RACINE.length)}`);
  const temporaire = mkdtempSync(join(tmpdir(), 't123-tmp-'));
  try {
    const enfant = spawn('bash', [script, ...args], {
      env: { ...environnementPropre(), NO_PROXY: '127.0.0.1,localhost', TMPDIR: temporaire, ...reglages },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let sortie = '';
    for (const flux of [enfant.stdout, enfant.stderr]) flux.on('data', (bloc: Buffer) => (sortie += bloc.toString('utf8')));
    const minuteur = setTimeout(() => enfant.kill('SIGKILL'), 90_000);
    const code = await new Promise<number | null>((resolve, reject) => {
      enfant.on('error', reject);
      enfant.on('close', resolve);
    });
    clearTimeout(minuteur);
    return { code, sortie, restes: readdirSync(temporaire) };
  } finally {
    rmSync(temporaire, { recursive: true, force: true });
  }
}

export type Panne = 'envoi' | 'taille' | 'liste' | 'effacement';

export interface FauxS3 {
  readonly objets: Map<string, Buffer>;
  /** « METHODE nom » de chaque requête reçue, dans l'ordre (« LISTE » pour la liste). */
  readonly journal: string[];
  /** Signatures refusées. */
  readonly refus: string[];
  readonly reglages: NodeJS.ProcessEnv;
  panne: Panne | null;
  fermer(): Promise<void>;
}

const sha256 = (donnees: string | Buffer): string => createHash('sha256').update(donnees).digest('hex');
const hmac = (cle: string | Buffer, texte: string): Buffer => createHmac('sha256', cle).update(texte).digest();
const encoder = (texte: string): string =>
  encodeURIComponent(texte).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function signatureValide(requete: IncomingMessage, corps: Buffer, id: string, secrete: string, region: string): boolean {
  const entete = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]{64})$/.exec(
    requete.headers.authorization ?? '',
  );
  if (entete === null) return false;
  const [, recu, date = '', zone, signes = '', signature] = entete;
  if (recu !== id || zone !== region) return false;
  const url = new URL(requete.url ?? '/', 'http://local');
  const parametres = [...url.searchParams]
    .map(([c, v]) => `${encoder(c)}=${encoder(v)}`)
    .sort()
    .join('&');
  const entetes = signes
    .split(';')
    .map((nom) => `${nom}:${String(requete.headers[nom] ?? '').trim()}\n`)
    .join('');
  const annonce = requete.headers['x-amz-content-sha256'];
  if (typeof annonce === 'string' && annonce !== 'UNSIGNED-PAYLOAD' && annonce !== sha256(corps)) return false;
  const canonique = [requete.method, url.pathname, parametres, entetes, signes, typeof annonce === 'string' ? annonce : sha256(corps)].join('\n');
  const portee = `${date}/${region}/s3/aws4_request`;
  const aSigner = ['AWS4-HMAC-SHA256', String(requete.headers['x-amz-date'] ?? ''), portee, sha256(canonique)].join('\n');
  const cle = hmac(hmac(hmac(hmac(`AWS4${secrete}`, date), region), 's3'), 'aws4_request');
  return hmac(cle, aSigner).toString('hex') === signature;
}

export async function demarrerFauxS3(): Promise<FauxS3> {
  const id = `id-${randomUUID()}`;
  const secrete = `cle-${randomUUID()}`;
  const region = 'region-essai';
  const espace = 'espace-essai';
  const objets = new Map<string, Buffer>();
  const journal: string[] = [];
  const refus: string[] = [];

  const serveur = createServer((requete, reponse) => {
    const blocs: Buffer[] = [];
    requete.on('data', (bloc: Buffer) => blocs.push(bloc));
    requete.on('end', () => {
      const corps = Buffer.concat(blocs);
      const repondre = (statut: number, texte = '', entetes: Record<string, string> = {}): void => {
        reponse.writeHead(statut, entetes);
        reponse.end(texte);
      };
      if (!signatureValide(requete, corps, id, secrete, region)) {
        refus.push(`${requete.method ?? ''} ${requete.url ?? ''}`);
        repondre(403, '<Error><Code>SignatureDoesNotMatch</Code></Error>');
        return;
      }
      const url = new URL(requete.url ?? '/', 'http://local');
      const [, seau, ...reste] = url.pathname.split('/');
      const nom = decodeURIComponent(reste.join('/'));
      if (seau !== espace) {
        repondre(404, '<Error><Code>NoSuchBucket</Code></Error>');
        return;
      }
      const methode = requete.method ?? '';
      journal.push(methode === 'GET' && nom === '' ? 'LISTE' : `${methode} ${nom}`);
      if (methode === 'PUT') {
        if (faux.panne === 'envoi') { repondre(500, '<Error><Code>InternalError</Code></Error>'); return; }
        // Panne « taille » : le stockage a perdu la fin du fichier mais répond que tout va bien.
        objets.set(nom, faux.panne === 'taille' ? corps.subarray(0, Math.floor(corps.length / 2)) : corps);
        repondre(200, '', { etag: `"${createHash('md5').update(corps).digest('hex')}"` }); return;
      }
      if (methode === 'GET' && nom === '') {
        if (faux.panne === 'liste') { repondre(500, '<Error><Code>InternalError</Code></Error>'); return; }
        const contenu = [...objets.keys()]
          .sort()
          .map((k) => `<Contents><Key>${k}</Key><Size>${String(objets.get(k)?.length ?? 0)}</Size></Contents>`)
          .join('');
        repondre(
          200,
          `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${espace}</Name><KeyCount>${String(objets.size)}</KeyCount><IsTruncated>false</IsTruncated>${contenu}</ListBucketResult>`,
          { 'content-type': 'application/xml' },
        ); return;
      }
      if (methode === 'DELETE') {
        if (faux.panne === 'effacement') { repondre(403, '<Error><Code>AccessDenied</Code></Error>'); return; }
        objets.delete(nom);
        repondre(204); return;
      }
      const objet = objets.get(nom);
      if (objet === undefined) { repondre(404); return; }
      reponse.writeHead(200, { 'content-length': String(objet.length) });
      reponse.end(methode === 'HEAD' ? undefined : objet);
    });
  });
  await new Promise<void>((resolve) => serveur.listen(0, '127.0.0.1', resolve));
  const { port } = serveur.address() as AddressInfo;

  const faux: FauxS3 = {
    objets,
    journal,
    refus,
    panne: null,
    reglages: {
      SAUVEGARDE_S3_ADRESSE: `http://127.0.0.1:${String(port)}`,
      SAUVEGARDE_S3_REGION: region,
      SAUVEGARDE_S3_ESPACE: espace,
      SAUVEGARDE_S3_CLE_ID: id,
      SAUVEGARDE_S3_CLE_SECRETE: secrete,
    },
    fermer: () =>
      new Promise<void>((resolve) => {
        serveur.closeAllConnections();
        serveur.close(() => { resolve(); });
      }),
  };
  return faux;
}
