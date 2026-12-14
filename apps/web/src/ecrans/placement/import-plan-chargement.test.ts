/**
 * T95 — la fiche d'import se charge à la demande (docs/backlog/T95-importer-un-plan.md, critère « budget de démarrage inchangé ») :
 * EditeurPlacement.tsx ne l'importe que dynamiquement (comme serre-fiche.tsx), et le fichier existe. Le poids lui-même est tenu par
 * apps/web/scripts/placement.test.ts (démarrage 71,2 Kio, budget de l'éditeur).
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dossier = new URL('./', import.meta.url);
const lire = (nom: string): string => readFileSync(new URL(nom, dossier), 'utf8');

describe('T95 : la fiche « Importer un plan » est chargée à la demande', () => {
  it('./import-plan.tsx existe', () => {
    expect(existsSync(new URL('import-plan.tsx', dossier))).toBe(true);
  });

  it('EditeurPlacement.tsx l’importe par import() dynamique', () => {
    expect(lire('EditeurPlacement.tsx')).toMatch(/import\(\s*'\.\/import-plan\.tsx'\s*\)/);
  });

  it('aucun import statique de la fiche (seul `import type` est permis) dans l’éditeur ni dans les fichiers qu’il charge au démarrage', () => {
    for (const nom of ['EditeurPlacement.tsx', 'index.ts', 'composants.tsx', 'zone-ecran.tsx', 'brouillon.ts', 'coeur.ts']) {
      const source = lire(nom);
      expect(source, nom).not.toMatch(/^\s*import\s+(?!type\b)[^;]*from\s+'\.\/import-plan\.tsx'/m);
      expect(source, nom).not.toMatch(/^\s*export\s+(?!type\b)[^;]*from\s+'\.\/import-plan\.tsx'/m);
    }
  });

  it('la fiche ne fait aucun envoi réseau ni stockage (règle 6) : ni fetch, ni XMLHttpRequest, ni sendBeacon, ni localStorage', () => {
    const source = lire('import-plan.tsx');
    expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|WebSocket/);
  });

  it('le texte du fichier n’est jamais injecté comme HTML : ni dangerouslySetInnerHTML ni innerHTML', () => {
    expect(lire('import-plan.tsx')).not.toMatch(/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/);
  });

  it('le champ fichier accepte « .json,application/json »', () => {
    expect(lire('import-plan.tsx')).toMatch(/accept=["'{]+\s*['"]?\.json,application\/json/);
  });

  it('relecture : le dessin cherche son min et son max par une boucle, jamais Math.min(...liste) ni Math.max(...liste) (150 000 points)', () => {
    expect(lire('import-plan.tsx')).not.toMatch(/Math\.(min|max)\(\s*\.\.\./);
  });
});
