/**
 * Réponses de connexion tardives (T124b), sur un téléphone partagé : ne jamais rouvrir un compte
 * déconnecté entre-temps, ni en remplacer un autre. Contrat : reponse-tardive.test.tsx.
 */
import { lireSession, normaliserEmail } from './session.ts';

/** Au-delà, une demande de connexion sans réponse est abandonnée. */
export const DELAI_REPONSE_MS = 20_000;

export const AUTRE_COMPTE = 'Ce téléphone est maintenant connecté avec un autre compte. Rechargez la page ; pour en changer, déconnectez-le d’abord (onglet Ferme).';

/** Le téléphone est-il connecté avec une autre adresse que `email` ? À vérifier avant d'envoyer. */
export function autreCompteRange(stockage: Pick<Storage, 'getItem'>, email: string): boolean {
  const range = lireSession(stockage)?.email;
  return range !== undefined && range !== normaliserEmail(email);
}

/**
 * Appelle `faire` et rend son résultat ; sans réponse après DELAI_REPONSE_MS, coupe le signal et
 * rejette (comme un manque de réseau). `faire` lit aussi le corps : il peut tarder autant que l'en-tête.
 */
export async function borner<T>(faire: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controleur = new AbortController();
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => {
      controleur.abort();
      rejeter(new Error('pas de réponse du serveur'));
    }, DELAI_REPONSE_MS);
  });
  try {
    return await Promise.race([faire(controleur.signal), delai]);
  } finally {
    clearTimeout(minuterie);
  }
}

/** Compte de la session rangée, ou null (aucune, ou stockage indisponible). */
export const compteRange = (stockage: Pick<Storage, 'getItem'>): string | null => lireSession(stockage)?.utilisateurId ?? null;

/**
 * À appeler quand la demande part. Rend la question à poser quand la réponse arrive : peut-on ranger
 * la session de `utilisateurId` ? Oui si c'est le compte rangé, ou si aucun ne l'est, au départ comme à
 * l'arrivée. Un autre compte n'est jamais remplacé : il doit d'abord se déconnecter.
 */
export function surveillerCompte(stockage: Pick<Storage, 'getItem'>): (utilisateurId: string) => boolean {
  const depart = compteRange(stockage);
  return (utilisateurId) => {
    const actuel = compteRange(stockage);
    return actuel === utilisateurId || (actuel === null && depart === null);
  };
}
