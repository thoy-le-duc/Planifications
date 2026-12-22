/**
 * Appels à l'API au nom de la session du téléphone (T124) : jeton d'accès valide, renouvelé s'il le
 * faut ; refusé (401) alors qu'il paraissait valable, un seul nouvel essai avec un jeton neuf.
 * Session expirée : réponse 401. Pas de réseau : rejette, comme fetch.
 */
import { urlApi } from '../../../connexion/client.ts';
import type { Appeler } from '../../../connexion/lien.ts';
import { stockageNavigateur, type SessionConnexion } from '../../../connexion/session.ts';
import { gererJetons, SessionExpiree } from '../../../donnees/jeton.ts';

export function appelerAvecSession(session: SessionConnexion): Appeler {
  const url = urlApi();
  const jetons = gererJetons(session, { urlApi: url, fetch: (...a) => fetch(...a), stockage: stockageNavigateur() });
  return async (chemin, init) => {
    const essai = async (): Promise<Response> => {
      const entetes = new Headers(init?.headers);
      entetes.set('authorization', `Bearer ${await jetons.jetonValide()}`);
      return fetch(`${url}${chemin}`, { ...init, headers: entetes });
    };
    try {
      const res = await essai();
      if (res.status !== 401) return res;
      jetons.invalider();
      return await essai();
    } catch (e) {
      if (e instanceof SessionExpiree) return new Response(null, { status: 401 });
      throw e;
    }
  };
}
