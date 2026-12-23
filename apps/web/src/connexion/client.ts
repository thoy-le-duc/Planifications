/**
 * Client HTTP de connexion : POST /auth/mot-de-passe (T94, l'écran ne se sert que de lui), et
 * POST /auth/code puis POST /auth/verifier, gardés tant que la route par code existe côté API
 * (contrats : apps/api/src/auth/mot-de-passe.integration.test.ts, auth.integration.test.ts).
 * Ni jose ni PowerSync : poids de démarrage.
 */
import { borner } from './reponse.ts';
import { sessionValide, type SessionConnexion } from './session.ts';

export type ResultatDemande = { ok: true } | { ok: false; raison: 'trop_tot' | 'email_invalide' | 'hors_ligne' | 'erreur' };

export type ResultatVerification =
  | { ok: true; session: SessionConnexion }
  | { ok: false; raison: 'code_invalide' | 'hors_ligne' | 'erreur' };

export type ResultatMotDePasse =
  | { ok: true; session: SessionConnexion }
  | {
      ok: false;
      raison: 'identifiants_invalides' | 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' | 'email_invalide' | 'hors_ligne' | 'erreur';
    }
  | { ok: false; raison: 'trop_d_essais'; attenteS: number };

export interface ClientConnexion {
  /** Connexion, ou inscription à la première fois (adresse inconnue du serveur). */
  seConnecter(email: string, motDePasse: string): Promise<ResultatMotDePasse>;
  demanderCode(email: string): Promise<ResultatDemande>;
  verifierCode(email: string, code: string): Promise<ResultatVerification>;
}

export interface OptionsClient {
  readonly baseUrl: string;
  readonly fetch: typeof fetch;
}

/** Nombre de chiffres d'un code de connexion. */
export const LONGUEUR_CODE = 6;

/**
 * Adresse telle que l'API la stocke : espaces retirés, minuscules, forme NFC (un « é » saisi
 * décomposé part précomposé ; l'API refuse les caractères combinants).
 */
export function normaliserEmail(email: string): string {
  return email.trim().toLowerCase().normalize('NFC');
}

/** URL de l'API dans l'appli : VITE_API_URL, sinon '/api' (même origine). */
export function urlApi(): string {
  const url: unknown = import.meta.env.VITE_API_URL;
  return typeof url === 'string' && url !== '' ? url.replace(/\/+$/, '') : '/api';
}

type Reponse = { statut: number; corps: unknown; attenteS: number } | 'hors_ligne';

/** Délai annoncé quand Retry-After manque ou est illisible. */
const ATTENTE_PAR_DEFAUT_S = 60;

/** Retry-After en secondes : entier positif, sinon le délai par défaut. */
function lireAttente(res: Response): number {
  const brut = res.headers.get('retry-after') ?? '';
  const s = /^\d+$/.test(brut) ? Number(brut) : 0;
  return s > 0 ? s : ATTENTE_PAR_DEFAUT_S;
}

export function creerClientConnexion(options: OptionsClient): ClientConnexion {
  // Appel détaché : window.fetch appelé comme méthode d'un autre objet lèverait « Illegal invocation ».
  const envoyer = options.fetch;

  async function poster(chemin: string, corps: unknown): Promise<Reponse> {
    try {
      return await borner(async (signal) => {
        const res = await envoyer(`${options.baseUrl}${chemin}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(corps),
          signal,
        });
        // Corps vide ou illisible : le statut suffit.
        const json: unknown = await res.json().catch(() => null);
        return { statut: res.status, corps: json, attenteS: lireAttente(res) };
      });
    } catch {
      return 'hors_ligne';
    }
  }

  return {
    async seConnecter(email, motDePasse) {
      const adresse = normaliserEmail(email);
      // Le mot de passe part tel que saisi : espaces et casse comptent.
      const r = await poster('/auth/mot-de-passe', { email: adresse, motDePasse });
      if (r === 'hors_ligne') return { ok: false, raison: 'hors_ligne' };
      if (r.statut === 401) return { ok: false, raison: 'identifiants_invalides' };
      if (r.statut === 429) return { ok: false, raison: 'trop_d_essais', attenteS: r.attenteS };
      if (r.statut === 400) {
        const erreur = typeof r.corps === 'object' && r.corps !== null && 'erreur' in r.corps ? r.corps.erreur : null;
        if (erreur === 'mot_de_passe_trop_court' || erreur === 'mot_de_passe_trop_long') return { ok: false, raison: erreur };
        return { ok: false, raison: 'email_invalide' };
      }
      if (r.statut !== 200 || typeof r.corps !== 'object' || r.corps === null) return { ok: false, raison: 'erreur' };
      const session = sessionValide({ ...r.corps, email: adresse });
      return session === null ? { ok: false, raison: 'erreur' } : { ok: true, session };
    },

    async demanderCode(email) {
      const r = await poster('/auth/code', { email: normaliserEmail(email) });
      if (r === 'hors_ligne') return { ok: false, raison: 'hors_ligne' };
      if (r.statut === 202 || r.statut === 200) return { ok: true };
      if (r.statut === 429) return { ok: false, raison: 'trop_tot' };
      if (r.statut === 400) return { ok: false, raison: 'email_invalide' };
      return { ok: false, raison: 'erreur' };
    },

    async verifierCode(email, code) {
      const adresse = normaliserEmail(email);
      const r = await poster('/auth/verifier', { email: adresse, code });
      if (r === 'hors_ligne') return { ok: false, raison: 'hors_ligne' };
      if (r.statut === 401) return { ok: false, raison: 'code_invalide' };
      if (r.statut !== 200 || typeof r.corps !== 'object' || r.corps === null) return { ok: false, raison: 'erreur' };
      const session = sessionValide({ ...r.corps, email: adresse });
      return session === null ? { ok: false, raison: 'erreur' } : { ok: true, session };
    },
  };
}
