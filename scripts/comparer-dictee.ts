/** T183 : lit deux sorties de `comparer-bancs.test.ts` (avant, après) et dit ce qui a changé. Voir `comparer-dictee.sh`. */
import { readFileSync } from 'node:fs';

type Lue = readonly [banc: string, phrase: string, juste: boolean, ecrit: string | null, attendu: string, reponse: string];
const lire = (fichier: string | undefined): ReadonlyMap<string, Lue> => new Map((JSON.parse(readFileSync(fichier ?? '', 'utf8')) as readonly Lue[]).map((l) => [JSON.stringify([l[0], l[1], l[2], l[5]]), l]));
const [avant, apres] = [lire(process.argv[2]), lire(process.argv[3])];
const faux = (l: Lue | undefined): boolean => l !== undefined && l[3] !== null && l[3] !== l[4];

const bancs = new Map<string, { essais: number; fauxAvant: number; fauxApres: number; unTapAvant: number; unTapApres: number }>();
const pires: string[] = [];
const autrement: string[] = [];
const perdues: string[] = [];
const gagnees: string[] = [];
for (const [cle, b] of apres) {
  const a = avant.get(cle);
  const compte = bancs.get(b[0]) ?? { essais: 0, fauxAvant: 0, fauxApres: 0, unTapAvant: 0, unTapApres: 0 };
  bancs.set(b[0], compte);
  compte.essais++;
  if (faux(a)) compte.fauxAvant++;
  if (faux(b)) compte.fauxApres++;
  const bonne = (l: Lue | undefined): boolean => l?.[2] === true && l[3] !== null && !faux(l);
  if (bonne(a)) compte.unTapAvant++;
  if (bonne(b)) compte.unTapApres++;
  const cas = `${b[0]} · ${b[1]}\n    réponse ${b[5]}\n    avant : ${a?.[3] ?? 'rien'}\n    après : ${b[3] ?? 'rien'}\n    juste : ${b[4] === '' ? 'demander' : b[4]}`;
  if (faux(b) && !faux(a)) pires.push(cas);
  else if (faux(b) && a?.[3] !== b[3]) autrement.push(cas);
  if (bonne(a) && !bonne(b)) perdues.push(`${b[0]} · ${b[1]}`);
  if (!bonne(a) && bonne(b)) gagnees.push(`${b[0]} · ${b[1]}`);
}
console.table(Object.fromEntries(bancs));
const montrer = (titre: string, l: readonly string[], max = 30): void => {
  console.log(`\n${titre} : ${String(l.length)}${l.map((x, i) => (i < max ? `\n  ${x}` : '')).join('')}${l.length > max ? '\n  …' : ''}`);
};
montrer('Écrit faux, et pas avant', pires);
montrer('Écrit faux autrement qu’avant', autrement);
montrer('Phrases justes qui ne passent plus en un tap', perdues);
montrer('Phrases justes gagnées en un tap', gagnees, 60);
process.exitCode = pires.length > 0 ? 1 : 0;
