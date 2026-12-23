/**
 * Vercel n'accepte que 100 déploiements par 24 heures sur l'offre gratuite, aperçus compris. Le 23/12, les aperçus des branches de
 * travail ont empêché `main` d'être mis en ligne. Seule `main` se déploie, pour l'appli (racine) comme pour la démo (apps/web).
 * Vercel : une branche sans règle se déploie ; une branche visée par plusieurs règles se déploie si l'une d'elles vaut `true`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const lire = (chemin: string): { readonly git?: { readonly deploymentEnabled?: Readonly<Record<string, boolean>> } } =>
  JSON.parse(readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), 'utf8')) as ReturnType<typeof lire>;

describe.each([
  ['appli', '../../../vercel.json'],
  ['démo', '../vercel.json'],
])('déploiements Vercel : %s', (_nom, chemin) => {
  const regles = lire(chemin).git?.deploymentEnabled ?? {};

  it('main se déploie', () => {
    expect(regles.main).toBe(true);
  });

  it('aucune autre branche ne se déploie, nom avec barre oblique compris (ticket/T1)', () => {
    expect(regles['*']).toBe(false);
    expect(regles['**']).toBe(false);
    expect(Object.entries(regles).filter(([, actif]) => actif).map(([motif]) => motif)).toEqual(['main']);
  });
});
