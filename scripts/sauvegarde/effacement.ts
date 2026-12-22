/**
 * T123 : règle d'effacement des sauvegardes. Un fichier part s'il porte un nom de sauvegarde, a
 * PLUS de 30 jours et n'est pas parmi les 7 plus récentes. Tout autre fichier est ignoré.
 *
 * En ligne de commande (sauvegarder.sh) : un nom par ligne sur l'entrée, les noms à effacer en sortie.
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const noms = readFileSync(0, 'utf8').split('\n').filter((ligne) => ligne !== '');
  for (const nom of sauvegardesAEffacer(noms, new Date())) console.log(nom);
}
