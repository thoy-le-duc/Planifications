/**
 * T153 — témoin de machine : un calcul fixe, sans rapport avec l'appli, chronométré avant et après
 * chaque essai de vitesse, et écrit avec son résultat dans le résumé du job. Il ne change aucun
 * verdict.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculTemoin, chronometrerTemoin, ligneTemoin } from './temoin.ts';

describe('T153 : témoin de machine', () => {
  it('le calcul est fixe : même entrée, même résultat', () => {
    expect(calculTemoin()).toBe(calculTemoin());
    expect(calculTemoin(1000)).not.toBe(calculTemoin(1001));
    expect(Number.isInteger(calculTemoin())).toBe(true);
  });

  it('chronométré avec l’horloge donnée, en moins d’une seconde pour avant et après', () => {
    const instants = [10, 95];
    expect(chronometrerTemoin(() => instants.shift() ?? 0)).toBe(85);
    const debut = performance.now();
    chronometrerTemoin();
    chronometrerTemoin();
    expect(performance.now() - debut).toBeLessThan(1000);
  });

  const releve = { titre: 'plan.e2e.ts › plan des planches', statut: 'passed', dureeMs: 12_345, avantMs: 101.4, apresMs: 118.6, erreur: undefined };

  it('vert : témoin avant et après, verdict, durée, essai, sur une ligne', () => {
    const ligne = ligneTemoin(releve);
    expect(ligne).toContain('témoin 101 → 119 ms');
    expect(ligne).toContain('vert');
    expect(ligne).toContain('12.3 s');
    expect(ligne).toContain(releve.titre);
    expect(ligne).not.toContain('\n');
  });

  it('rouge : la mesure manquée suit, sans couleurs ni retours à la ligne', () => {
    const ligne = ligneTemoin({ ...releve, statut: 'failed', erreur: 'Error: \u001b[31mréouverture hors ligne\u001b[39m\n\n+ "médiane 491.0 ms, pas sous le budget de 450 ms",' });
    expect(ligne).toContain('ROUGE');
    expect(ligne).toContain('médiane 491.0 ms');
    expect(ligne).not.toContain('\u001b');
    expect(ligne).not.toContain('\n');
  });

  it('tout fichier e2e qui juge une durée suit le témoin', () => {
    const essais = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.e2e.ts'));
    const juge = /\bjuger(Serie|Defilement|DefilementRelatif)\(|\bverifierGardeFous\(|toBeLessThan(OrEqual)?\([^)]*(_MS\b|BUDGET)/;
    const deVitesse = essais.filter((f) => juge.test(readFileSync(join(import.meta.dirname, f), 'utf8')));
    expect(deVitesse.length).toBeGreaterThanOrEqual(25);
    expect(deVitesse.filter((f) => !/^suivreTemoin\(\);$/m.test(readFileSync(join(import.meta.dirname, f), 'utf8')))).toEqual([]);
  });
});
