/**
 * T94 (règle 1) : l'empreinte du mot de passe ne descend jamais vers un téléphone.
 *
 * Les règles PowerSync (`powersync/sync-config.yaml`) gardent une liste de colonnes EXPLICITE pour
 * `utilisateur` : ni `SELECT *`, aucune colonne ni table de mot de passe (`mot_de_passe`, `hache`), dans aucun flux. Le schéma local
 * (`packages/sync/src/schema.ts`) ne connaît pas la colonne non plus.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const RACINE = fileURLToPath(new URL('../../../', import.meta.url));
const REGLES = readFileSync(`${RACINE}powersync/sync-config.yaml`, 'utf8');
const SCHEMA_LOCAL = readFileSync(`${RACINE}packages/sync/src/schema.ts`, 'utf8');

/** Requêtes SQL de tous les flux (`streams.*.query`, `.queries`) et des CTE (`with`). */
function requetes(): string[] {
  const doc = parse(REGLES) as Record<string, unknown>;
  const trouvees: string[] = [];
  const parcourir = (v: unknown): void => {
    if (typeof v === 'string') {
      if (/\bSELECT\b/i.test(v)) trouvees.push(v.replace(/\s+/g, ' ').trim());
    } else if (Array.isArray(v)) v.forEach(parcourir);
    else if (typeof v === 'object' && v !== null) Object.values(v).forEach(parcourir);
  };
  parcourir(doc);
  return trouvees;
}

describe('T94 : règles PowerSync et empreinte du mot de passe', () => {
  it('aucune règle ne cite le mot de passe ni son empreinte, nulle part dans le fichier', () => {
    expect(REGLES).not.toMatch(/mot_de_passe|\bhache\b/i);
  });

  it('le flux utilisateur garde sa liste explicite de colonnes, sans l’e-mail ni l’empreinte', () => {
    // Requêtes dont la première table lue est utilisateur : « SELECT … FROM utilisateur ».
    const flux = requetes().filter((q) => /^SELECT [^()]*? FROM utilisateur\b/i.test(q));
    expect(flux.length, 'le flux utilisateur est présent').toBeGreaterThanOrEqual(1);
    for (const q of flux) {
      expect(q).toMatch(/^SELECT id, nom, cree_le, modifie_le, supprime_le FROM utilisateur\b/i);
    }
  });

  it('aucune requête qui lit utilisateur ne le fait par « * » (SELECT *, u.*, utilisateur.*)', () => {
    const lisantUtilisateur = requetes().filter((q) => /\butilisateur\b/i.test(q));
    expect(lisantUtilisateur.length).toBeGreaterThanOrEqual(1);
    for (const q of lisantUtilisateur) {
      expect(q, q).not.toMatch(/\bSELECT\s+(DISTINCT\s+)?\*/i);
      expect(q, q).not.toMatch(/\b[a-z_]+\.\*/i);
      expect(q, q).not.toMatch(/,\s*\*\s+FROM/i);
    }
  });

  it('le schéma local de @planif/sync ne contient pas la colonne', () => {
    expect(SCHEMA_LOCAL).not.toMatch(/mot_de_passe/i);
  });
});
