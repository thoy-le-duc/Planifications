/**
 * T123 : règle d'effacement des sauvegardes. Un fichier part s'il porte un nom de sauvegarde, a
 * PLUS de 30 jours et n'est pas parmi les 7 plus récentes. Tout autre fichier est ignoré.
 *
 * En ligne de commande (sauvegarder.sh) : `effacement.ts <nouvelle copie>`, la liste XML du stockage
 * sur l'entrée ; en sortie les noms à effacer, ou, code 3, la copie dont la nouvelle est trop loin.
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

export interface Objet {
  readonly nom: string;
  readonly taille: number;
}

export interface Menage {
  /** La bonne copie à laquelle la nouvelle, plus petite de plus de moitié, a été comparée. */
  readonly baisse: Objet | null;
  readonly aEffacer: readonly string[];
}

const TEMOIN = /^planif-baisse-voulue-(\d{8})(?:\.txt)?$/;

/**
 * Ce que le ménage doit faire après la copie `nouvelle`. Une copie de moins de la moitié de la
 * dernière bonne copie est suspecte : on n'efface rien, et elle ne sert pas de référence aux nuits
 * suivantes (sinon une seule nuit rouge suffirait à perdre les bonnes copies). Une baisse voulue se
 * déclare par un fichier témoin, posé par Théophane dans l'espace : les copies d'avant ce jour ne
 * servent plus de référence.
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

  const bonnes: string[] = [];
  const suspectes: typeof copies = [];
  let reference: Objet | null = null;
  let baisseDeclaree = depuis !== -Infinity;
  for (const copie of copies) {
    if (baisseDeclaree && copie.instant >= depuis) {
      reference = null;
      baisseDeclaree = false;
    }
    if (reference !== null && copie.taille * 2 < reference.taille) {
      if (copie.nom === nouvelle) return { baisse: reference, aEffacer: [] };
      suspectes.push(copie);
      continue;
    }
    reference = { nom: copie.nom, taille: copie.taille };
    bonnes.push(copie.nom);
  }
  const limite = maintenant.getTime() - JOURS_GARDES * JOUR_MS;
  return {
    baisse: null,
    aEffacer: [...sauvegardesAEffacer(bonnes, maintenant), ...suspectes.filter(({ instant }) => instant < limite).map(({ nom }) => nom)].sort(),
  };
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
  const { baisse, aEffacer } = prevoirMenage(lireListe(readFileSync(0, 'utf8')), process.argv[2] ?? '', new Date());
  if (baisse !== null) {
    console.log(`${baisse.nom} (${String(baisse.taille)} octets)`);
    process.exitCode = 3;
  } else {
    for (const nom of aEffacer) console.log(nom);
  }
}
