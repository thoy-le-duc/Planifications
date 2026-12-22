/**
 * T123 : règle d'effacement des sauvegardes. Un fichier part s'il porte un nom de sauvegarde, a
 * PLUS de 30 jours et n'est pas parmi les 7 plus récentes. Tout autre fichier est ignoré.
 *
 * En ligne de commande (sauvegarder.sh) : `effacement.ts <nouvelle copie> <fichier des comptages>`, la
 * liste XML du stockage sur l'entrée ; en sortie les noms à effacer, ou, code 3, ce qui a trop baissé.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NOM = /^planif-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump\.age$/;
const JOURS_GARDES = 30;
const DERNIERES_GARDEES = 7;
const JOUR_MS = 86_400_000;

/** Instant porté par le nom ; `null` si ce n'est pas une sauvegarde ou si la date n'existe pas. */
function instantDe(nom: string): number | null {
  const morceaux = NOM.exec(nom);
  if (morceaux === null) return null;
  const [, annee = '', mois = '', jour = '', heure = '', minute = '', seconde = ''] = morceaux;
  const iso = `${annee}-${mois}-${jour}T${heure}:${minute}:${seconde}.000Z`;
  const instant = Date.parse(iso);
  // Le 30 février est lu comme le 2 mars par certains moteurs : la date doit se relire à l'identique.
  if (Number.isNaN(instant) || new Date(instant).toISOString() !== iso) return null;
  return instant;
}

/** Noms à effacer, du plus ancien au plus récent. */
export function sauvegardesAEffacer(noms: readonly string[], maintenant: Date): string[] {
  const limite = maintenant.getTime() - JOURS_GARDES * JOUR_MS;
  if (Number.isNaN(limite)) throw new Error('Date du jour invalide : aucune sauvegarde n’est effacée.');
  return [...new Set(noms)]
    .flatMap((nom) => {
      const instant = instantDe(nom);
      return instant === null ? [] : [{ nom, instant }];
    })
    .sort((a, b) => b.instant - a.instant)
    .slice(DERNIERES_GARDEES)
    .filter(({ instant }) => instant < limite)
    .reverse()
    .map(({ nom }) => nom);
}

const TABLES = ['ferme', 'serie', 'evenement', 'emplacement'] as const;
type Table = (typeof TABLES)[number];
export type Lignes = Readonly<Record<Table, number>>;

export interface Objet {
  readonly nom: string;
  readonly taille: number;
  /** Lignes comptées dans la copie ; absent si son fichier de comptage manque ou est illisible. */
  readonly lignes?: Lignes | undefined;
}

export interface Perte {
  readonly table: Table;
  readonly avant: number;
  readonly maintenant: number;
}

export interface Menage {
  /** La bonne copie à laquelle la nouvelle, plus légère de plus de moitié, a été comparée. */
  readonly baisse: Pick<Objet, 'nom' | 'taille'> | null;
  /** Tables qui ont perdu trop de lignes ; absent s'il n'y en a pas. */
  readonly pertes?: readonly Perte[];
  readonly aEffacer: readonly string[];
}

// Windows cache l'extension et en ajoute parfois une seconde : « .txt.txt ».
const TEMOIN = /^planif-baisse-voulue-(\d{8})(?:\.[A-Za-z0-9]{1,5}){0,3}$/;

/**
 * Trop de lignes perdues ? L'appli n'efface jamais une ligne (elle la marque supprimée) : une vieille
 * saison supprimée à l'écran ne fait donc rien baisser ici. Une baisse vient d'une intervention à la
 * main dans la base, d'une panne ou d'un défaut.
 * - `ferme` et `evenement` (journal en ajout seul) : une seule ligne de moins alerte.
 * - `serie` et `emplacement` : plus d'un quart ET au moins 10 lignes perdues (6 séries puis 4 :
 *   rien), ou plus une seule alors qu'il y en avait au moins 5.
 */
function tropPerdu(table: Table, avant: number, maintenant: number): boolean {
  if (table === 'ferme' || table === 'evenement') return maintenant < avant;
  if (maintenant === 0) return avant >= 5;
  return avant - maintenant >= 10 && maintenant * 4 < avant * 3;
}

/**
 * Ce que le ménage doit faire après la copie `nouvelle`. Une copie est suspecte si elle pèse moins de
 * la moitié de la plus lourde des bonnes copies, ou si elle a perdu trop de lignes par rapport à leur
 * maximum. On n'efface alors rien, et elle ne sert pas de référence aux nuits suivantes.
 *
 * Référence : les 30 jours qui finissent à la DERNIÈRE BONNE copie, pas à aujourd'hui. Sinon une
 * alerte ignorée un mois s'éteindrait d'elle-même, et les bonnes copies partiraient.
 *
 * Une baisse voulue se déclare par un fichier témoin, posé par Théophane dans l'espace : les copies
 * d'avant ce jour ne servent plus de référence.
 */
export function prevoirMenage(objets: readonly Objet[], nouvelle: string, maintenant: Date): Menage {
  const depuis = Math.max(
    -Infinity,
    ...objets.flatMap(({ nom }) => {
      const jour = TEMOIN.exec(nom)?.[1];
      const instant = jour === undefined ? null : instantDe(`planif-${jour}T000000Z.dump.age`);
      return instant === null || instant > maintenant.getTime() ? [] : [instant];
    }),
  );
  const copies = objets
    .flatMap((objet) => {
      const instant = instantDe(objet.nom);
      return instant === null ? [] : [{ ...objet, instant }];
    })
    .sort((a, b) => a.instant - b.instant);
  if (!copies.some(({ nom }) => nom === nouvelle)) throw new Error('La nouvelle copie n’est pas dans la liste.');

  const bonnes: typeof copies = [];
  const suspectes: typeof copies = [];
  for (const copie of copies) {
    const recentes = (liste: typeof copies): typeof copies => {
      const debut = Math.max((liste.at(-1)?.instant ?? 0) - JOURS_GARDES * JOUR_MS, copie.instant >= depuis ? depuis : -Infinity);
      return liste.filter(({ instant }) => instant >= debut);
    };
    const references = recentes(bonnes);
    // Des nuits sans comptage ne font pas oublier les derniers nombres connus.
    const comptees = recentes(bonnes.filter((b) => b.lignes !== undefined));
    let lourde: (typeof copies)[number] | null = null;
    for (const r of references) if (lourde === null || r.taille >= lourde.taille) lourde = r;
    const baisse = lourde !== null && copie.taille * 2 < lourde.taille ? { nom: lourde.nom, taille: lourde.taille } : null;
    const { lignes } = copie;
    const pertes =
      lignes === undefined
        ? []
        : TABLES.map((table) => ({ table, avant: Math.max(0, ...comptees.map((r) => r.lignes?.[table] ?? 0)), maintenant: lignes[table] })).filter(
            (p) => tropPerdu(p.table, p.avant, p.maintenant),
          );
    if (baisse === null && pertes.length === 0) {
      bonnes.push(copie);
      continue;
    }
    if (copie.nom === nouvelle) return { baisse, ...(pertes.length === 0 ? {} : { pertes }), aEffacer: [] };
    suspectes.push(copie);
  }
  const limite = maintenant.getTime() - JOURS_GARDES * JOUR_MS;
  const noms = (liste: typeof copies): string[] => liste.map(({ nom }) => nom);
  return {
    baisse: null,
    aEffacer: [...sauvegardesAEffacer(noms(bonnes), maintenant), ...noms(suspectes.filter(({ instant }) => instant < limite))].sort(),
  };
}

const COMPTAGE = '.lignes';

/**
 * Fichiers de comptage à effacer : ceux des copies effacées, et les orphelins (copie disparue) de plus
 * de 30 jours. Un orphelin n'est jamais une sauvegarde : il ne compte ni parmi les 7 dernières, ni
 * comme référence.
 */
export function comptagesAEffacer(noms: readonly string[], copiesEffacees: readonly string[], maintenant: Date): string[] {
  const limite = maintenant.getTime() - JOURS_GARDES * JOUR_MS;
  return noms
    .filter((nom) => {
      if (!nom.endsWith(COMPTAGE)) return false;
      const copie = nom.slice(0, -COMPTAGE.length);
      const instant = instantDe(copie);
      if (instant === null) return false;
      return copiesEffacees.includes(copie) || (!noms.includes(copie) && instant < limite);
    })
    .sort();
}

/** « -100 % » ; jamais les nombres : les journaux des workflows sont publics. */
function enPourcentage({ avant, maintenant }: Perte): string {
  const baisse = Math.floor(((avant - maintenant) / avant) * 100);
  return baisse === 0 ? 'moins de 1 % perdu' : `-${String(baisse)} %`;
}

/** Comptages relevés par sauvegarder.sh : « <nom> ferme=1 serie=2 evenement=3 emplacement=4 » par ligne. */
function lireComptages(texte: string): Map<string, Lignes> {
  const comptages = new Map<string, Lignes>();
  for (const ligne of texte.split('\n')) {
    if (ligne === '') continue;
    const lu = /^(\S+) ferme=(\d+) serie=(\d+) evenement=(\d+) emplacement=(\d+)$/.exec(ligne);
    if (lu === null) throw new Error('Comptage illisible.');
    const [, nom = '', ferme, serie, evenement, emplacement] = lu;
    comptages.set(nom, { ferme: Number(ferme), serie: Number(serie), evenement: Number(evenement), emplacement: Number(emplacement) });
  }
  return comptages;
}

/** Objets d'une réponse S3 « ListObjectsV2 ». Taille illisible : erreur. */
function lireListe(xml: string): Objet[] {
  return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map(([, bloc = '']) => {
    const nom = /<Key>([^<]*)<\/Key>/.exec(bloc)?.[1];
    const taille = /<Size>(\d+)<\/Size>/.exec(bloc)?.[1];
    if (nom === undefined || taille === undefined) throw new Error('Liste du stockage illisible.');
    return { nom, taille: Number(taille) };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , nouvelle = '', fichierComptages = ''] = process.argv;
  const comptages = lireComptages(readFileSync(fichierComptages, 'utf8'));
  const objets = lireListe(readFileSync(0, 'utf8')).map((objet) => ({ ...objet, lignes: comptages.get(objet.nom) }));
  const { baisse, pertes = [], aEffacer } = prevoirMenage(objets, nouvelle, new Date());
  if (baisse !== null || pertes.length > 0) {
    const causes = pertes.map((perte) => `${perte.table} : ${enPourcentage(perte)}`);
    if (baisse !== null) causes.push(`moins de la moitié du poids de ${baisse.nom}`);
    console.log(causes.join(' ; '));
    process.exitCode = 3;
  } else {
    // Les copies d'abord : coupé en route, il ne reste que des comptages orphelins, effacés plus tard.
    const noms = objets.map(({ nom }) => nom);
    for (const nom of [...aEffacer, ...comptagesAEffacer(noms, aEffacer, new Date())]) console.log(nom);
  }
}
