/**
 * T107, règle 1 (sans base) : le rôle Postgres de l'agent est décrit par une migration, en SELECT
 * seul, et aucun mot de passe n'est écrit dans le dépôt. Nom du rôle : `agent_lecture` (le ticket
 * ne le donne pas ; le même nom sert dans role-lecture-seule.integration.test.ts).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RACINE = join(import.meta.dirname, '..', '..', '..');
const fichiers = execFileSync('git', ['ls-files', '-z'], { cwd: RACINE, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f !== '' && /\.(sql|ts|md|ya?ml|json|sh|env.*)$/.test(f) && !f.endsWith('pnpm-lock.yaml') && !f.endsWith('role-lecture-seule.test.ts'));
const lire = (f: string): string => readFileSync(join(RACINE, f), 'utf8');
const migrations = fichiers.filter((f) => /^packages\/db\/migrations\/\d+.*\.sql$/.test(f));
const migrationDuRole = migrations.filter((f) => /agent_lecture/i.test(lire(f)));

describe('T107 : le rôle agent_lecture est créé par une migration, sans mot de passe dans le dépôt', () => {
  it('une migration crée le rôle agent_lecture avec LOGIN et default_transaction_read_only = on', () => {
    expect(migrationDuRole.length).toBeGreaterThan(0);
    const sql = migrationDuRole.map(lire).join('\n');
    expect(sql).toMatch(/CREATE ROLE\s+"?agent_lecture"?[^;]*\bLOGIN\b/i);
    expect(sql).toMatch(/ALTER ROLE\s+"?agent_lecture"?\s+(?:IN DATABASE \S+\s+)?SET\s+default_transaction_read_only\s*(?:=|TO)\s*'?on'?/i);
  });

  it('la migration ne donne que SELECT : aucun INSERT, UPDATE, DELETE, TRUNCATE, ALL ni rôle supérieur', () => {
    const sql = migrationDuRole.map(lire).join('\n');
    expect(sql).toMatch(/GRANT\s+SELECT\s+ON\b[^;]*\bTO\s+"?agent_lecture"?/i);
    const octrois = sql.split(';').filter((s) => /\bGRANT\b/i.test(s) && /agent_lecture/i.test(s));
    expect(octrois.length).toBeGreaterThan(0);
    for (const o of octrois) {
      expect(o, o).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL|CREATE|TEMP|TEMPORARY)\b/i);
      expect(o, o).not.toMatch(/\bTO\b[^;]*\b(powersync_role|postgres|pg_write_all_data)\b/i);
    }
    expect(sql.replace(/\bNO(SUPERUSER|CREATEDB|CREATEROLE|REPLICATION|BYPASSRLS)\b/gi, '')).not.toMatch(/\b(SUPERUSER|CREATEDB|CREATEROLE|REPLICATION|BYPASSRLS)\b/i);
  });

  it('les tables de secrets (code_connexion, jeton_renouvellement) sont retirées au rôle', () => {
    const sql = migrationDuRole.map(lire).join('\n');
    expect(sql).toMatch(/REVOKE\s+[^;]*\bON\b[^;]*\bcode_connexion\b[^;]*\bFROM\s+"?agent_lecture"?/i);
    expect(sql).toMatch(/REVOKE\s+[^;]*\bON\b[^;]*\bjeton_renouvellement\b[^;]*\bFROM\s+"?agent_lecture"?/i);
  });

  it('aucun fichier du dépôt ne porte de mot de passe pour agent_lecture', () => {
    const fautifs = fichiers.filter((f) => {
      const t = lire(f);
      const valeurs = [...t.matchAll(/agent_lecture[\s\S]{0,200}?\bPASSWORD\s+'([^']*)'/gi)].map((m) => m[1] ?? '');
      const reelle = valeurs.some((v) => v !== '' && !/MOT_DE_PASSE|^<.*>$|^\.+$|^x+$/i.test(v));
      return reelle || /agent_lecture:(?!MOT_DE_PASSE)[^@\s/'"<>]+@/i.test(t);
    });
    expect(fautifs).toEqual([]);
  });

  it('docs/mise-en-ligne.md dit où créer le mot de passe du rôle', () => {
    const doc = lire('docs/mise-en-ligne.md');
    expect(doc).toMatch(/agent_lecture/);
    expect(doc).toMatch(/ALTER ROLE agent_lecture[^\n]*PASSWORD/i);
  });
});
