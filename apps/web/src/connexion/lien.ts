/**
 * Liens d'accès (T124) : le jeton est dans le fragment de l'adresse (« /#lien=<jeton> »), que le
 * navigateur n'envoie jamais au serveur web. Contrat : apps/api/src/auth/test/contrat-lien.ts.
 */
import { urlApi } from './client.ts';

/** Appel à l'API, chemin relatif à elle (« /liens/voir »). */
export type Appeler = (chemin: string, init?: RequestInit) => Promise<Response>;

/** Jeton d'un fragment « #lien=<jeton> », ou null. */
export function jetonDuFragment(hash: string): string | null {
  return /^#lien=([\w-]+)$/.exec(hash)?.[1] ?? null;
}

/** Adresse à envoyer au salarié. */
export function lienAPartager(origine: string, jeton: string): string {
  return `${origine}/#lien=${jeton}`;
}

/** Appel sans session : ouvrir et accepter un lien. */
export const appelerSansSession: Appeler = (chemin, init) => fetch(`${urlApi()}${chemin}`, init);

/** Requête POST avec un corps JSON. */
export function poster(corps: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) };
}

/** Corps JSON objet d'une réponse ; vide s'il est absent ou illisible. */
export async function lireObjet(res: Response): Promise<Readonly<Record<string, unknown>>> {
  try {
    const corps: unknown = await res.json();
    return typeof corps === 'object' && corps !== null ? (corps as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** « Trop d'essais », avec le délai annoncé par le serveur. */
export function messageTropDEssais(res: Response): string {
  const s = Number(res.headers.get('retry-after'));
  const minutes = Number.isFinite(s) && s > 0 ? Math.ceil(s / 60) : 1;
  return minutes >= 120 ? `Trop d’essais. Réessayez dans ${String(Math.ceil(minutes / 60))} h.` : `Trop d’essais. Réessayez dans ${String(minutes)} min.`;
}
