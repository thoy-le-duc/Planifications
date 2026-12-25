/**
 * T143 — le registre des outils, sans leur calcul : nom, description, entrées. Lu par la consigne du
 * modèle (apps/api), la vérification de ce qu'il rend (../dictee/schema.ts), MCP et le téléphone. Les
 * entrées sont des MOTS : jamais d'identifiant, de ferme ni de date calculée.
 */
export type NomQuestion = 'place_libre' | 'ce_qu_il_y_a' | 'a_faire' | 'total_recolte' | 'recolte_possible';
/** T143b : ce que la voix prépare et que le téléphone écrit après « Valider ». Les autres saisies : T143d. */
export type NomEcriture = 'noter_traitement';
export type ArgumentOutil = 'zone' | 'planche' | 'culture' | 'quand' | 'produit' | 'dose' | 'unite' | 'surface' | 'cible' | 'operateur';
export type ArgsOutil = Readonly<Partial<Record<ArgumentOutil, string>>>;

export interface FicheOutil {
  readonly nom: NomQuestion | NomEcriture;
  readonly titre: string;
  readonly description: string;
  readonly entree: {
    readonly type: 'object';
    readonly properties: Readonly<Partial<Record<ArgumentOutil, { readonly type: 'string'; readonly description: string }>>>;
    readonly additionalProperties: false;
  };
  readonly acces: 'lecture' | 'ecriture';
}

export const DESCRIPTIONS_ARGUMENTS: Readonly<Record<ArgumentOutil, string>> = {
  zone: 'La zone, par son nom (« E1 », « Serre à légumes »).',
  planche: 'Une seule planche, par son numéro ou son code (« 3 », « P3 »).',
  culture: 'L’espèce ou la variété (« tomates », « cœur de pigeon »).',
  quand: 'Le jour ou la période tels que dits (« demain », « la semaine prochaine », « le 15 juin »). Absent : aujourd’hui.',
  produit: 'Le nom du produit tel que dit, jamais complété ni corrigé (« bouillie bordelaise »).',
  dose: 'La dose ou la quantité dite, un nombre.',
  unite: 'L’unité dite (« kg/ha », « L/ha », « g/hL », « kg », « L »). Absente : elle est demandée.',
  surface: 'La surface traitée, en m², si elle est dite.',
  cible: 'La maladie ou le ravageur visé, tel que dit (« mildiou », « pucerons »).',
  operateur: 'La personne qui a traité, si elle est nommée.',
};

const entree = (...noms: readonly ArgumentOutil[]): FicheOutil['entree'] => ({
  type: 'object',
  properties: Object.fromEntries(noms.map((n) => [n, { type: 'string', description: DESCRIPTIONS_ARGUMENTS[n] }])),
  additionalProperties: false,
});

export const CATALOGUE: readonly FicheOutil[] = [
  { nom: 'place_libre', titre: 'Place libre', description: 'La place libre pour planter ou semer, en mètres ou en pains (« combien de mètres libres en E1 la semaine prochaine ? »).', entree: entree('zone', 'planche', 'quand'), acces: 'lecture' },
  { nom: 'ce_qu_il_y_a', titre: 'Ce qu’il y a', description: 'Ce qui pousse à un endroit, aujourd’hui ou un autre jour, ou l’endroit où est une culture (« qu’est-ce qu’il y a en E1, planche 3 ? », « où sont mes tomates ? »).', entree: entree('zone', 'planche', 'culture', 'quand'), acces: 'lecture' },
  { nom: 'a_faire', titre: 'À faire', description: 'Les travaux prévus ou en retard (« qu’est-ce qu’il y a à faire aujourd’hui en serre à légumes ? »).', entree: entree('zone', 'quand'), acces: 'lecture' },
  { nom: 'total_recolte', titre: 'Total récolté', description: 'Ce qui a déjà été récolté sur une période (« combien de fraises cette semaine ? », « combien de tomates récoltées en E1 en juin ? »).', entree: entree('culture', 'zone', 'planche', 'quand'), acces: 'lecture' },
  { nom: 'recolte_possible', titre: 'Récolte possible', description: 'Le délai avant récolte des traitements (« je peux récolter les tomates de E1 ? »). Ne répond jamais « oui » : au mieux, aucun délai noté.', entree: entree('culture', 'zone', 'planche', 'quand'), acces: 'lecture' },
  { nom: 'noter_traitement', titre: 'Noter un traitement', description: 'Préparer la saisie d’un traitement phytosanitaire déjà fait (« traité les tomates de E1 à la bouillie bordelaise, 2 kilos, contre le mildiou »). Rien n’est écrit sans la validation du maraîcher ; le délai avant récolte est calculé par l’appli.', entree: entree('culture', 'zone', 'planche', 'quand', 'produit', 'dose', 'unite', 'surface', 'cible', 'operateur'), acces: 'ecriture' },
];

/** Deux exemples de ce qu'on peut demander, quand une question n'est pas comprise. */
export const EXEMPLES_QUESTIONS: readonly string[] = ['« Où sont mes tomates ? »', '« Qu’est-ce qu’il y a à faire aujourd’hui ? »'];

/** Une question comprise : l'outil et ses mots. */
export interface Question {
  readonly outil: string;
  readonly args: ArgsOutil;
}

export const QUESTIONS_MAX = 5;
export const ARGUMENT_MAX = 80;

/** La question si elle tient exactement dans le registre (outil de lecture, entrées connues, des textes) ; sinon null. */
export function lireQuestion(v: unknown): Question | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const { outil, args, ...reste } = v as Readonly<Record<string, unknown>>;
  const fiche = CATALOGUE.find((o) => o.nom === outil && o.acces === 'lecture');
  if (fiche === undefined || Object.keys(reste).length > 0) return null;
  if (args === undefined || args === null) return { outil: fiche.nom, args: {} };
  if (typeof args !== 'object' || Array.isArray(args)) return null;
  const gardes: [string, string][] = [];
  for (const [cle, x] of Object.entries(args)) {
    if (!Object.hasOwn(fiche.entree.properties, cle)) return null;
    if (x === null) continue;
    if (typeof x !== 'string' || x.length > ARGUMENT_MAX) return null;
    if (x.trim() !== '') gardes.push([cle, x.trim()]);
  }
  return { outil: fiche.nom, args: Object.fromEntries(gardes) };
}
