/**
 * Mot de passe (T94, règles 1 et 2) : hachage scrypt de node:crypto, sans dépendance.
 *
 * Chaîne stockée : « scrypt$N$r$p$sel$empreinte » (sel de 16 octets aléatoires, empreinte de
 * 32 octets, tous deux en base64). Les paramètres sont relus dans la chaîne : on pourra les
 * relever plus tard sans invalider les mots de passe déjà posés. Le mot de passe est mis en
 * forme NFC avant tout (un « é » saisi décomposé est le même mot de passe). Jamais de mot de
 * passe ni d'empreinte dans un journal ou une réponse. Contrat : mot-de-passe.test.ts.
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

export const MOT_DE_PASSE_MIN = 10;
export const MOT_DE_PASSE_MAX = 200;

/**
 * Paramètres des nouveaux hachages : N = 2^15, r = 8, p = 3 (32 Mio de mémoire par calcul,
 * 128·N·r octets ; au-dessus du maxmem par défaut de Node, d'où MEMOIRE_MAX).
 */
const N_DEFAUT = 32_768;
const R_DEFAUT = 8;
const P_DEFAUT = 3;
const LONGUEUR_SEL = 16;
const LONGUEUR_EMPREINTE = 32;
/**
 * Bornes des paramètres relus : au-delà, chaîne absurde (déni de service par la mémoire).
 * MEMOIRE_MAX (256 Mio) couvre largement les 32 Mio des paramètres par défaut.
 */
const N_MAX = 1 << 20;
const R_MAX = 32;
const P_MAX = 16;
const MEMOIRE_MAX = 256 * 1024 * 1024;

function deriver(motDePasse: string, sel: Buffer, longueur: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resoudre, rejeter) => {
    scrypt(motDePasse.normalize('NFC'), sel, longueur, options, (erreur, cle) => {
      if (erreur === null) resoudre(cle);
      else rejeter(erreur);
    });
  });
}

export async function hacherMotDePasse(motDePasse: string): Promise<string> {
  const sel = randomBytes(LONGUEUR_SEL);
  const empreinte = await deriver(motDePasse, sel, LONGUEUR_EMPREINTE, { N: N_DEFAUT, r: R_DEFAUT, p: P_DEFAUT, maxmem: MEMOIRE_MAX });
  return ['scrypt', String(N_DEFAUT), String(R_DEFAUT), String(P_DEFAUT), sel.toString('base64'), empreinte.toString('base64')].join('$');
}

const ENTIER = /^[1-9]\d{0,9}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

interface Parametres {
  readonly n: number;
  readonly r: number;
  readonly p: number;
  readonly sel: Buffer;
  readonly empreinte: Buffer;
}

/** Paramètres d'une chaîne stockée, ou null si elle est mal formée ou absurde. */
function lire(hache: string): Parametres | null {
  const champs = hache.split('$');
  if (champs.length !== 6) return null;
  const [algo = '', nBrut = '', rBrut = '', pBrut = '', selBrut = '', empreinteBrute = ''] = champs;
  if (algo !== 'scrypt' || !ENTIER.test(nBrut) || !ENTIER.test(rBrut) || !ENTIER.test(pBrut)) return null;
  if (!BASE64.test(selBrut) || !BASE64.test(empreinteBrute)) return null;
  const [n, r, p] = [Number(nBrut), Number(rBrut), Number(pBrut)];
  // N puissance de 2 (exigence de scrypt), r et p raisonnables.
  if (n < 2 || n > N_MAX || (n & (n - 1)) !== 0 || r > R_MAX || p > P_MAX) return null;
  if (128 * n * r * 2 > MEMOIRE_MAX) return null;
  const sel = Buffer.from(selBrut, 'base64');
  const empreinte = Buffer.from(empreinteBrute, 'base64');
  if (sel.length === 0 || empreinte.length < 16) return null;
  return { n, r, p, sel, empreinte };
}

/** Vrai si `motDePasse` correspond à la chaîne stockée ; false pour toute chaîne mal formée. */
export async function verifierMotDePasse(motDePasse: string, hache: string): Promise<boolean> {
  const parametres = lire(hache);
  if (parametres === null) return false;
  const { n, r, p, sel, empreinte } = parametres;
  try {
    const calculee = await deriver(motDePasse, sel, empreinte.length, { N: n, r, p, maxmem: MEMOIRE_MAX });
    return timingSafeEqual(calculee, empreinte);
  } catch {
    return false;
  }
}

/** Raison du refus d'un mot de passe (longueur en forme NFC), ou null s'il est accepté. */
export function validerMotDePasse(motDePasse: unknown): 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' | null {
  if (typeof motDePasse !== 'string') return 'mot_de_passe_trop_court';
  const longueur = motDePasse.normalize('NFC').length;
  if (longueur < MOT_DE_PASSE_MIN) return 'mot_de_passe_trop_court';
  if (longueur > MOT_DE_PASSE_MAX) return 'mot_de_passe_trop_long';
  return null;
}
