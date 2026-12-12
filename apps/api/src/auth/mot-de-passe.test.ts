/**
 * T94 (règles 1 et 2) : hachage scrypt du mot de passe, sans base.
 *
 * ── Contrat : apps/api/src/auth/mot-de-passe.ts (NOUVEAU) ───────────────────────────────────
 *
 *   MOT_DE_PASSE_MIN = 10, MOT_DE_PASSE_MAX = 200 (longueur de la forme NFC, en caractères JS)
 *   hacherMotDePasse(motDePasse: string): Promise<string>
 *     « scrypt$N$r$p$sel$empreinte » : 6 champs séparés par « $ », N, r, p entiers en base 10
 *     (N puissance de 2 d'au moins 16384, r au moins 8, p au moins 1), sel = 16 octets aléatoires
 *     (nouveau à chaque appel) et empreinte (32 octets au moins), tous deux en base64. Le mot de
 *     passe est d'abord mis en forme NFC. node:crypto seulement (aucune dépendance ajoutée).
 *   verifierMotDePasse(motDePasse: string, hache: string): Promise<boolean>
 *     Relit les paramètres dans la chaîne stockée ; compare par `timingSafeEqual` ; rend false
 *     (jamais d'exception) pour toute chaîne stockée mal formée ou aux paramètres absurdes.
 *   validerMotDePasse(motDePasse: unknown): 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' | null
 *     null si 10 à 200 caractères après NFC. Le contrôle de type (non-chaîne) est fait par la route.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const compteurs = vi.hoisted(() => ({ timingSafeEqual: 0 }));
vi.mock('node:crypto', async (importOriginal) => {
  const reel = await importOriginal<typeof import('node:crypto')>();
  return {
    ...reel,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
      compteurs.timingSafeEqual += 1;
      return reel.timingSafeEqual(a, b);
    },
  };
});

interface ModuleMotDePasse {
  readonly MOT_DE_PASSE_MIN?: number;
  readonly MOT_DE_PASSE_MAX?: number;
  readonly hacherMotDePasse?: (motDePasse: string) => Promise<string>;
  readonly verifierMotDePasse?: (motDePasse: string, hache: string) => Promise<boolean>;
  readonly validerMotDePasse?: (motDePasse: unknown) => 'mot_de_passe_trop_court' | 'mot_de_passe_trop_long' | null;
}

const CHEMIN = './mot-de-passe.ts';
async function charger(): Promise<Required<ModuleMotDePasse>> {
  const m = (await import(CHEMIN)) as ModuleMotDePasse;
  for (const nom of ['hacherMotDePasse', 'verifierMotDePasse', 'validerMotDePasse', 'MOT_DE_PASSE_MIN', 'MOT_DE_PASSE_MAX'] as const) {
    if (m[nom] === undefined) throw new Error(`${nom} n'est pas exporté par mot-de-passe.ts`);
  }
  return m as Required<ModuleMotDePasse>;
}

const MDP = 'cheval-de-labour-42';

describe('T94 : hachage scrypt', () => {
  it('la chaîne stockée a la forme scrypt$N$r$p$sel$empreinte, sel de 16 octets, sans le mot de passe', async () => {
    const { hacherMotDePasse } = await charger();
    const hache = await hacherMotDePasse(MDP);
    const champs = hache.split('$');
    expect(champs).toHaveLength(6);
    const [algo = '', n = '', r = '', p = '', sel = '', empreinte = ''] = champs;
    expect(algo).toBe('scrypt');
    for (const v of [n, r, p]) expect(v).toMatch(/^[1-9]\d*$/);
    expect(Number(n)).toBeGreaterThanOrEqual(16_384);
    expect(Math.log2(Number(n)) % 1).toBe(0);
    expect(Number(r)).toBeGreaterThanOrEqual(8);
    expect(Number(p)).toBeGreaterThanOrEqual(1);
    expect(Buffer.from(sel, 'base64')).toHaveLength(16);
    expect(Buffer.from(empreinte, 'base64').length).toBeGreaterThanOrEqual(32);
    expect(hache).not.toContain(MDP);
  });

  it('deux mêmes mots de passe : sel et empreinte distincts, et chacun se vérifie', async () => {
    const { hacherMotDePasse, verifierMotDePasse } = await charger();
    const [a, b] = [await hacherMotDePasse(MDP), await hacherMotDePasse(MDP)];
    expect(a).not.toBe(b);
    expect(a.split('$')[4]).not.toBe(b.split('$')[4]);
    expect(a.split('$')[5]).not.toBe(b.split('$')[5]);
    expect(await verifierMotDePasse(MDP, a)).toBe(true);
    expect(await verifierMotDePasse(MDP, b)).toBe(true);
  });

  it('un mot de passe faux, vide ou presque identique est refusé', async () => {
    const { hacherMotDePasse, verifierMotDePasse } = await charger();
    const hache = await hacherMotDePasse(MDP);
    for (const faux of ['', MDP.toUpperCase(), `${MDP} `, MDP.slice(0, -1), `${MDP}x`]) {
      expect(await verifierMotDePasse(faux, hache), JSON.stringify(faux)).toBe(false);
    }
  });

  it('forme NFC : « é » précomposé et décomposé sont le même mot de passe', async () => {
    const { hacherMotDePasse, verifierMotDePasse } = await charger();
    const precompose = 'pré-du-moulin-é';
    const decompose = precompose.normalize('NFD');
    expect(decompose).not.toBe(precompose);
    expect(await verifierMotDePasse(decompose, await hacherMotDePasse(precompose))).toBe(true);
    expect(await verifierMotDePasse(precompose, await hacherMotDePasse(decompose))).toBe(true);
  });

  it('relit les paramètres dans la chaîne : un hachage à autres paramètres reste vérifiable', async () => {
    const { verifierMotDePasse } = await charger();
    const { scryptSync, randomBytes } = await import('node:crypto');
    const sel = randomBytes(16);
    const empreinte = scryptSync(MDP.normalize('NFC'), sel, 32, { N: 16_384, r: 8, p: 1 });
    const hache = `scrypt$16384$8$1$${sel.toString('base64')}$${empreinte.toString('base64')}`;
    expect(await verifierMotDePasse(MDP, hache)).toBe(true);
    expect(await verifierMotDePasse(`${MDP}!`, hache)).toBe(false);
  });

  it('une chaîne stockée mal formée donne false, jamais d’exception', async () => {
    const { hacherMotDePasse, verifierMotDePasse } = await charger();
    const bon = await hacherMotDePasse(MDP);
    const [a, n, r, p, sel, emp] = bon.split('$') as [string, string, string, string, string, string];
    const mauvaises = [
      '',
      'n-importe-quoi',
      'scrypt',
      'scrypt$$$$$',
      `bcrypt$${n}$${r}$${p}$${sel}$${emp}`,
      `${a}$${n}$${r}$${p}$${sel}`, // un champ de moins
      `${a}$${n}$${r}$${p}$${sel}$${emp}$en-trop`,
      `${a}$abc$${r}$${p}$${sel}$${emp}`,
      `${a}$0$${r}$${p}$${sel}$${emp}`,
      `${a}$${n}$${r}$0$${sel}$${emp}`,
      `${a}$-1$${r}$${p}$${sel}$${emp}`,
      `${a}$${n}$${r}$${p}$$${emp}`,
      `${a}$${n}$${r}$${p}$${sel}$`,
      `${a}$3$${r}$${p}$${sel}$${emp}`, // N pas une puissance de 2
      `${a}$99999999999999$${r}$${p}$${sel}$${emp}`, // mémoire absurde
    ];
    for (const m of mauvaises) {
      await expect(verifierMotDePasse(MDP, m), JSON.stringify(m)).resolves.toBe(false);
    }
  });

  it('comparaison en temps constant : timingSafeEqual sert, pour un bon comme pour un mauvais mot de passe', async () => {
    const { hacherMotDePasse, verifierMotDePasse } = await charger();
    const hache = await hacherMotDePasse(MDP);
    compteurs.timingSafeEqual = 0;
    await verifierMotDePasse(MDP, hache);
    expect(compteurs.timingSafeEqual).toBe(1);
    await verifierMotDePasse('un-autre-mot-de-passe', hache);
    expect(compteurs.timingSafeEqual).toBe(2);
  });

  it('aucune dépendance ajoutée : ni bcrypt, ni argon2, ni scrypt tiers dans apps/api/package.json', () => {
    const paquet = readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8');
    expect(paquet).not.toMatch(/bcrypt|argon2|scrypt-|@node-rs/i);
  });
});

describe('T94 : règle 2, longueur du mot de passe (forme NFC)', () => {
  it('bornes : 9 trop court, 10 accepté, 200 accepté, 201 trop long', async () => {
    const { validerMotDePasse, MOT_DE_PASSE_MIN, MOT_DE_PASSE_MAX } = await charger();
    expect(MOT_DE_PASSE_MIN).toBe(10);
    expect(MOT_DE_PASSE_MAX).toBe(200);
    expect(validerMotDePasse('a'.repeat(9))).toBe('mot_de_passe_trop_court');
    expect(validerMotDePasse('')).toBe('mot_de_passe_trop_court');
    expect(validerMotDePasse('a'.repeat(10))).toBeNull();
    expect(validerMotDePasse('a'.repeat(200))).toBeNull();
    expect(validerMotDePasse('a'.repeat(201))).toBe('mot_de_passe_trop_long');
  });

  it('la longueur se compte après NFC : cinq « é » décomposés ne font que cinq caractères', async () => {
    const { validerMotDePasse } = await charger();
    const decompose = 'é'.normalize('NFD').repeat(5); // 10 unités avant NFC, 5 après
    expect(decompose).toHaveLength(10);
    expect(validerMotDePasse(decompose)).toBe('mot_de_passe_trop_court');
    expect(validerMotDePasse('é'.normalize('NFD').repeat(10))).toBeNull();
    expect(validerMotDePasse('é'.normalize('NFD').repeat(201))).toBe('mot_de_passe_trop_long');
  });

  it('les espaces comptent et ne sont pas retirés', async () => {
    const { validerMotDePasse } = await charger();
    expect(validerMotDePasse(' '.repeat(10))).toBeNull();
  });
});
