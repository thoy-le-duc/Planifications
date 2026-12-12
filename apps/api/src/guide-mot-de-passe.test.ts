/**
 * T94 — docs/mise-en-ligne.md : SMTP_HOTE est facultatif (tableau des variables), et la première
 * connexion par mot de passe est expliquée en trois lignes (compte existant : adresse + mot de
 * passe choisi, jusqu'au 31 janvier 2027 ; première fois ; sans mail).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const guide = readFileSync(fileURLToPath(new URL('../../../docs/mise-en-ligne.md', import.meta.url)), 'utf8');

describe('T94 : guide de mise en ligne', () => {
  it('la ligne SMTP_HOTE du tableau des variables dit « facultatif »', () => {
    const ligne = guide.split('\n').find((l) => l.startsWith('| `SMTP_HOTE`')) ?? '';
    expect(ligne, 'ligne SMTP_HOTE du tableau').not.toBe('');
    expect(ligne).toMatch(/facultatif/i);
    expect(ligne).not.toMatch(/\bà poser\b/);
  });

  it('une section explique la première connexion par mot de passe, sans mail, jusqu’au 31 janvier 2027', () => {
    const titre = /^#{2,4} .*(mot de passe|première connexion).*$/im.exec(guide);
    expect(titre, 'un titre sur le mot de passe ou la première connexion').not.toBeNull();
    const debut = titre?.index ?? 0;
    const section = guide.slice(debut, debut + 1500);
    expect(section).toMatch(/sans (aucun )?(e-)?mail/i);
    expect(section).toMatch(/10 caractères/);
    expect(section).toMatch(/31 janvier 2027/);
  });
});
