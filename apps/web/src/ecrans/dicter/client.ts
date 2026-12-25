/** T105 — client de POST /fermes/:id/dictee. Ne rejette jamais : une raison dit ce qui n'a pas marché. */
import type { ActionProposee, DemandeDictee, QuestionsDites, RaisonEchecDictee, ResultatDictee } from '@planif/core/dictee';
import type { Question } from '@planif/core/outils';

export interface ClientDictee {
  /** `gestes` (T154) : ce que l'écran sait afficher en plus des gestes de T105. */
  readonly envoyer: (fermeId: string, demande: DemandeDictee, gestes?: readonly string[]) => Promise<ResultatDictee>;
}

export interface OptionsClientDictee {
  readonly baseUrl: string;
  readonly fetch: typeof fetch;
  readonly jeton: () => Promise<string>;
}

/** Au-delà, la phrase est gardée comme sans réseau : le serveur, lui, répond en moins de 15 s. */
const DELAI_MS = 25_000;

const RAISONS: Readonly<Record<string, RaisonEchecDictee>> = {
  assistant_non_configure: 'non_configure',
  trop_de_demandes: 'trop_de_demandes',
  assistant_indisponible: 'indisponible',
  assistant_trop_lent: 'trop_lent',
  reponse_illisible: 'illisible',
  texte_trop_long: 'texte_trop_long',
};

const objet = (v: unknown): Readonly<Record<string, unknown>> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

function estAction(v: unknown): v is ActionProposee {
  const a = objet(v);
  return typeof a.type === 'string' && typeof a.date === 'string' && typeof a.dit === 'object' && a.dit !== null && Array.isArray(a.emplacementIds) && Array.isArray(a.problemes);
}

function estQuestion(v: unknown): v is Question {
  const q = objet(v);
  return typeof q.outil === 'string' && typeof q.args === 'object' && q.args !== null && Object.values(q.args).every((x) => typeof x === 'string');
}

/** T143 : les questions du serveur ; `repondre` relit chacune (outil et mots connus), rien d'autre ne passe. */
function questionsDe(corps: Readonly<Record<string, unknown>>): QuestionsDites | null {
  const { questions, incompris } = corps;
  if (questions !== undefined && !(Array.isArray(questions) && questions.every(estQuestion))) return null;
  return { ...(questions === undefined ? {} : { questions }), ...(incompris === true ? { incompris } : {}) };
}

export function creerClientDictee({ baseUrl, fetch: demander, jeton }: OptionsClientDictee): ClientDictee {
  return {
    async envoyer(fermeId, demande, gestes = []) {
      let reponse: Response;
      let corps: Readonly<Record<string, unknown>>;
      try {
        reponse = await demander(`${baseUrl}/fermes/${fermeId}/dictee`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${await jeton()}` },
          body: JSON.stringify({ ...demande, ...(gestes.length === 0 ? {} : { gestes }) } satisfies DemandeDictee),
          signal: AbortSignal.timeout(DELAI_MS),
        });
      } catch {
        return { ok: false, raison: 'hors_ligne' };
      }
      try {
        corps = objet(await reponse.json());
      } catch {
        corps = {};
      }
      if (reponse.status === 200) {
        const actions: unknown = corps.actions;
        const questions = questionsDe(corps);
        return Array.isArray(actions) && actions.every(estAction) && questions !== null ? { ok: true, actions, ...questions } : { ok: false, raison: 'illisible' };
      }
      // Compte retiré de la ferme ; sinon un serveur d'avant la mise à jour, sans la route.
      if (reponse.status === 404) return { ok: false, raison: corps.erreur === 'ferme_introuvable' ? 'sans_acces' : 'non_disponible' };
      return { ok: false, raison: (typeof corps.erreur === 'string' ? RAISONS[corps.erreur] : undefined) ?? 'erreur' };
    },
  };
}
