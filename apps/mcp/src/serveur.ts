import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Id } from '@planif/core';
import { ARGUMENT_MAX, OUTILS, repondreAvec, type ReponseOutil } from '@planif/core/outils';
import { roleDansLaFerme } from '@planif/db';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { z } from 'zod';
import type { TrousseauVerification } from '../../api/src/auth/cles.ts';
import { estUuid, verifierJetonAcces } from '../../api/src/auth/jetons.ts';
import { lirePlan, lireRecoltes, lireSeries, lireTraitementsEnCours, lireTravauxDuJour, lireVannes, trouverEmplacement, type Client, type Ligne, type Resultat } from './lectures.ts';
import { lecteurPostgres } from './lecteur-outils.ts';
import { PHRASE_COUPE } from './candidats.ts';
import { encoderSuite, lirePosition, pageDe, TAILLE_PAGE, type Position } from './pagination.ts';

/**
 * Serveur MCP qui expose la ferme à l'agent (T104 : lecture seule).
 * Règle : toute action d'écriture passera par une PROPOSITION à valider (T105).
 *
 * Isolement : la ferme est celle de la session (`fermeId`, fixée à la connexion), jamais un
 * paramètre d'outil ; chaque requête SQL filtre sur elle. Droits relus À CHAQUE appel : jeton
 * d'accès de l'API valide (signature, iss, aud, exp) et membre actif de la ferme (même règle que
 * l'API et la synchro : `roleDansLaFerme` de @planif/db). Tout refus, quelle qu'en soit la raison,
 * est le même message que pour une ferme inexistante : REFUS_FERME.
 *
 * Rôles : la synchro donne les mêmes lignes à tout membre actif, gérant ou équipier ; l'agent
 * lit donc la même chose pour les deux, et rien de ce que la synchro ne donne pas.
 */
export interface DependancesMcp {
  /**
   * Base de la ferme, par le rôle `agent_lecture` (SELECT seul, T107) ; le serveur n'y écrit
   * jamais (transactions READ ONLY en plus).
   */
  readonly pool: pg.Pool;
  /**
   * Clés PUBLIQUES de l'API (un TrousseauCles convient aussi) : vérifient le jeton d'accès
   * existant (aucun nouveau type de jeton). Le serveur ne peut signer aucun jeton.
   */
  readonly cles: TrousseauVerification;
  readonly emetteur: string;
  readonly audience: string;
  /** Jeton d'accès de la personne connectée (celui de l'API). */
  readonly jeton: string;
  /** Ferme de la session, fixée à la connexion. */
  readonly fermeId: string;
  /** Horloge ; le jour courant est celui de Paris. */
  readonly maintenant?: () => Date;
}

export const REFUS_FERME = 'Ferme introuvable.';
const SUITE_INVALIDE = 'Suite invalide : refaites la demande sans « suite ».';
const LECTURE_IMPOSSIBLE = 'Lecture impossible pour le moment. Réessayez.';

const OUTILS_LECTURE = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** Jour calendaire de Paris d'un instant, en AAAA-MM-JJ. */
export function jourDeParis(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/** AAAA-MM-JJ et date réelle du calendrier (pas de 30 février). */
export function estDateIso(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const date = (description: string) => z.string().refine(estDateIso, 'date attendue au format AAAA-MM-JJ').describe(description);
const suite = z.string().max(400).optional().describe('Jeton « suite » rendu par la page précédente, pour lire la page suivante.');

/** T143 : ce que rend une question, à la voix comme ici (`ReponseOutil`). */
const sortieQuestion = {
  reponse: z.object({ compris: z.boolean(), phrase: z.string(), detail: z.array(z.string()), emplacementIds: z.array(z.string()), date: z.string() }),
};

const sortie = {
  lignes: z.array(z.record(z.string(), z.unknown())),
  suite: z.string().nullable(),
  resultat: z.enum(['unique', 'ambigu', 'aucun']).optional(),
  /** trouver_emplacement : true quand la liste a été coupée à 2 000 candidats, absent sinon (T107). */
  coupe: z.boolean().optional(),
};

function erreur(t: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: t }] };
}

/** Ce qu'une lecture rend : une page de lignes, le résumé en français, et un verdict éventuel. */
interface Lu {
  readonly lignes: readonly Ligne[];
  readonly prochain: number | null;
  readonly resume: string;
  readonly resultat?: Resultat;
  /** Lecture qui a produit la page, quand l'outil en a plusieurs (voir encoderSuite). */
  readonly variante?: string;
  /** trouver_emplacement : liste coupée à 2 000 candidats (T107). */
  readonly coupe?: boolean;
}

async function enLecture<T>(pool: pg.Pool, f: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN TRANSACTION READ ONLY');
    const r = await f(c);
    await c.query('COMMIT');
    return r;
  } catch (e: unknown) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

const pluriel = (n: number, un: string, plusieurs: string): string => `${String(n)} ${n > 1 ? plusieurs : un}`;

function enregistrerOutils(serveur: McpServer, dep: DependancesMcp): void {
  const parametresJeton = { cles: dep.cles, emetteur: dep.emetteur, audience: dep.audience };

  /** Droits relus (jeton, membre actif), puis la lecture dans une transaction READ ONLY ; un texte : le refus. */
  async function lireLaFerme<T>(lire: (c: Client, fermeId: string, maintenant: Date) => Promise<T>): Promise<T | string> {
    const maintenant = dep.maintenant?.() ?? new Date();
    const utilisateurId = await verifierJetonAcces(parametresJeton, dep.jeton, maintenant);
    if (utilisateurId === null || !estUuid(dep.fermeId)) return REFUS_FERME;
    const fermeId = dep.fermeId.toLowerCase();
    return enLecture(dep.pool, async (c) => {
      const role = await roleDansLaFerme(drizzle(c), utilisateurId as Id<'Utilisateur'>, fermeId as Id<'Ferme'>);
      return role === null ? REFUS_FERME : lire(c, fermeId, maintenant);
    });
  }

  /** `args` sont ceux validés par le schéma de l'outil (clés inconnues, dont toute « ferme », écartées). */
  async function executer(
    outil: string,
    args: Readonly<Record<string, unknown>>,
    lire: (c: Client, fermeId: string, decalage: number, jour: string, position: Position) => Promise<Lu | 'perime'>,
  ): Promise<CallToolResult> {
    try {
      const r = await lireLaFerme(async (c, fermeId, maintenant) => {
        let position: Position = { decalage: 0, variante: '' };
        if (typeof args.suite === 'string') {
          const p = lirePosition(args.suite, fermeId, outil, args);
          if (p === null) return SUITE_INVALIDE;
          position = p;
        }
        const lu = await lire(c, fermeId, position.decalage, jourDeParis(maintenant), position);
        return lu === 'perime' ? SUITE_INVALIDE : { ...lu, fermeId };
      });
      if (typeof r === 'string') return erreur(r);
      const structure = {
        lignes: [...r.lignes],
        suite: r.prochain === null ? null : encoderSuite(r.fermeId, outil, args, r.prochain, r.variante),
        ...(r.resultat === undefined ? {} : { resultat: r.resultat }),
        // Présent seulement quand la liste est coupée : un « coupe: false » dans le texte ferait
        // croire à une coupe à qui lit la réponse en diagonale.
        ...(r.coupe === true ? { coupe: true } : {}),
      };
      const aSuivre = structure.suite === null ? '' : ' D’autres lignes suivent : repassez « suite ».';
      return {
        content: [{ type: 'text', text: `${r.resume}${aSuivre}\n${JSON.stringify(structure)}` }],
        structuredContent: structure,
      };
    } catch {
      return erreur(LECTURE_IMPOSSIBLE);
    }
  }

  serveur.registerTool(
    'plan_de_la_ferme',
    {
      title: 'Plan de la ferme',
      description: 'Bâtiments, zones et emplacements (planches, rangs…) de la ferme, avec leurs codes et leurs identifiants.',
      inputSchema: { suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('plan_de_la_ferme', args, async (c, f, decalage) => {
        const p = pageDe(await lirePlan(c, f, decalage), decalage);
        return { ...p, resume: `Plan de la ferme : ${pluriel(p.lignes.length, 'ligne', 'lignes')} (bâtiments, zones, emplacements).` };
      }),
  );

  serveur.registerTool(
    'series',
    {
      title: 'Séries de culture',
      description:
        'Séries de culture, filtrables par zone (sous-zones comprises), par emplacement et par période (séries dont la mise en place → fin de récolte touche la période).',
      inputSchema: {
        zone_id: z.string().max(64).optional().describe('Identifiant d’une zone (voir plan_de_la_ferme).'),
        emplacement_id: z.string().max(64).optional().describe('Identifiant d’un emplacement.'),
        du: date('Début de la période, AAAA-MM-JJ.').optional(),
        au: date('Fin de la période, AAAA-MM-JJ.').optional(),
        suite,
      },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('series', args, async (c, f, decalage) => {
        // Un identifiant mal formé ne désigne rien : aucune série, sans erreur.
        const mauvais = (v: string | undefined): boolean => v !== undefined && !estUuid(v);
        if (mauvais(args.zone_id) || mauvais(args.emplacement_id)) return { lignes: [], prochain: null, resume: 'Aucune série.' };
        const filtre = { zoneId: args.zone_id ?? null, emplacementId: args.emplacement_id ?? null, du: args.du ?? null, au: args.au ?? null };
        const p = pageDe(await lireSeries(c, f, filtre, decalage), decalage);
        return { ...p, resume: p.lignes.length === 0 ? 'Aucune série.' : `${pluriel(p.lignes.length, 'série', 'séries')}.` };
      }),
  );

  serveur.registerTool(
    'travaux_du_jour',
    {
      title: 'Travaux du jour',
      description: 'Travaux prévus un jour donné : semis, plantations (mises en place) et travaux prévus des itinéraires.',
      inputSchema: { date: date('Le jour, AAAA-MM-JJ.'), suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('travaux_du_jour', args, async (c, f, decalage) => {
        const tous = await lireTravauxDuJour(c, f, args.date);
        const p = pageDe(tous.slice(decalage, decalage + TAILLE_PAGE + 1), decalage);
        const resume = tous.length === 0 ? `Aucun travail prévu le ${args.date}.` : `${pluriel(tous.length, 'travail prévu', 'travaux prévus')} le ${args.date}.`;
        return { ...p, resume };
      }),
  );

  serveur.registerTool(
    'recoltes',
    {
      title: 'Récoltes',
      description: 'Récoltes enregistrées sur une période (bornes comprises), sans les récoltes annulées.',
      inputSchema: { du: date('Début, AAAA-MM-JJ.'), au: date('Fin, AAAA-MM-JJ.'), suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('recoltes', args, async (c, f, decalage) => {
        const p = pageDe(await lireRecoltes(c, f, args.du, args.au, decalage), decalage);
        const periode = `du ${args.du} au ${args.au}`;
        return { ...p, resume: p.lignes.length === 0 ? `Aucune récolte ${periode}.` : `${pluriel(p.lignes.length, 'récolte', 'récoltes')} ${periode}.` };
      }),
  );

  serveur.registerTool(
    'traitements_en_cours',
    {
      title: 'Traitements en cours',
      description:
        'Traitements phytosanitaires dont le délai avant récolte (DAR) court encore à la date (par défaut aujourd’hui) : la récolte n’est autorisée qu’à partir de recolte_autorisee_le.',
      inputSchema: { date: date('Le jour, AAAA-MM-JJ ; aujourd’hui par défaut.').optional(), suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('traitements_en_cours', args, async (c, f, decalage, jour) => {
        const le = args.date ?? jour;
        const p = pageDe(await lireTraitementsEnCours(c, f, le, decalage), decalage);
        const resume = p.lignes.length === 0 ? `Aucun délai avant récolte en cours le ${le}.` : `${pluriel(p.lignes.length, 'traitement', 'traitements')} sous délai avant récolte le ${le}.`;
        return { ...p, resume };
      }),
  );

  serveur.registerTool(
    'vannes',
    {
      title: 'Vannes d’irrigation',
      description: 'Vannes (secteurs d’irrigation) de la ferme et les emplacements qu’elles arrosent aujourd’hui.',
      inputSchema: { suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('vannes', args, async (c, f, decalage, jour) => {
        const p = pageDe(await lireVannes(c, f, jour, decalage), decalage);
        return { ...p, resume: p.lignes.length === 0 ? 'Aucune vanne.' : `${pluriel(p.lignes.length, 'vanne', 'vannes')}.` };
      }),
  );

  serveur.registerTool(
    'trouver_emplacement',
    {
      title: 'Trouver un emplacement',
      description:
        'Trouve un emplacement ou une zone d’après un code, un nom de zone ou une phrase (« E1 », « planche 3 du tunnel 2 », « planche 2 de E1 ») ; une zone vient avec ses planches (sorte « zone »). Un code n’est unique que dans sa zone : plusieurs candidats donnent « ambigu » avec tous les candidats, à faire préciser, jamais le plus proche. Au plus 2 000 candidats : au-delà, la réponse dit que la liste est coupée.',
      inputSchema: { texte: z.string().max(200).describe('Le code ou la phrase.'), suite },
      outputSchema: sortie,
      annotations: OUTILS_LECTURE,
    },
    (args) =>
      executer('trouver_emplacement', args, async (c, f, _decalage, _jour, position) => {
        const r = await trouverEmplacement(c, f, args.texte, position);
        if (r === 'perime') return r;
        const verdict = {
          unique: 'Un emplacement trouvé.',
          ambigu: 'Plusieurs emplacements possibles : faites préciser la zone.',
          aucun: 'Aucun emplacement ne correspond.',
        }[r.resultat];
        // Coupe à 2 000 candidats : dite sur chaque page, jamais en silence (T107).
        const resume = r.coupe ? `${verdict} ${PHRASE_COUPE}` : verdict;
        return { lignes: r.lignes, prochain: r.prochain, resultat: r.resultat, variante: r.variante, coupe: r.coupe, resume };
      }),
  );

  // T143 : les questions de la voix, par le même registre et le même calcul que le téléphone.
  for (const { nom, titre, description, entree } of OUTILS.filter((o) => o.acces === 'lecture')) {
    serveur.registerTool(
      nom,
      {
        title: titre,
        description,
        inputSchema: Object.fromEntries(Object.entries(entree.properties).map(([cle, p]) => [cle, z.string().max(ARGUMENT_MAX).optional().describe(p.description)])),
        outputSchema: sortieQuestion,
        annotations: OUTILS_LECTURE,
      },
      async (args: Readonly<Record<string, unknown>>): Promise<CallToolResult> => {
        try {
          const reponse = await lireLaFerme<ReponseOutil>((c, fermeId, maintenant) => {
            const aujourdhui = jourDeParis(maintenant);
            return repondreAvec(lecteurPostgres(c, fermeId, aujourdhui), { outil: nom, args }, { aujourdhui, synchro: { aJour: true, le: null } });
          });
          if (typeof reponse === 'string') return erreur(reponse);
          return { content: [{ type: 'text', text: [reponse.phrase, ...reponse.detail].join('\n') }], structuredContent: { reponse } };
        } catch {
          return erreur(LECTURE_IMPOSSIBLE);
        }
      },
    );
  }
}

/** Serveur MCP ; sans dépendances (pas de base ni de session), il n'expose aucun outil. */
export function creerServeur(dep?: DependancesMcp): McpServer {
  const serveur = new McpServer({ name: 'planifications', version: '0.0.0' });
  if (dep !== undefined) enregistrerOutils(serveur, dep);
  return serveur;
}
