// @vitest-environment happy-dom
/**
 * T125, relecture — rien d'une ferme quittée ne reste dans le stockage du téléphone, et rien d'une
 * ferme encore active n'est effacé par erreur. Une ferme n'est quittée que si la base du téléphone
 * ET le serveur (GET /moi) ne la citent plus, synchro à jour.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleInstantane } from '../ecrans/aujourdhui/cle-instantane.ts';
import { garderPhrase, phrasesGardees, type PhraseGardee } from '../ecrans/dicter/attente.ts';
import { cleDatesPlan, cleInstantanePlan } from '../ecrans/plan/cle-instantane.ts';
import { CLES_CONNUES, cleHistoriqueImport, cleModelesImport, cleRepliDemarrer } from './cles-par-ferme.ts';
import { effacerFermesQuittees, fermesRangees } from './fermes-quittees.ts';

const MOI = '0192f0c1-0000-7000-8000-0000000000a1';
const AUTRE = '0192f0c1-0000-7000-8000-0000000000a2';
const QUITTEE = '0192f0c1-0000-7000-8000-0000000000f1';
const GARDEE = '0192f0c1-0000-7000-8000-0000000000f2';
const phrase = (texte: string): PhraseGardee => ({ id: texte, texte, jour: '2026-12-23', ici: null, automatique: true });

function remplir(fermeDesInstantanes: string): void {
  for (const cle of [cleInstantane(MOI), cleInstantanePlan(MOI), cleDatesPlan(MOI)]) localStorage.setItem(cle, JSON.stringify({ version: 1, utilisateurId: MOI, fermeId: fermeDesInstantanes }));
  for (const f of [QUITTEE, GARDEE]) {
    localStorage.setItem(cleHistoriqueImport(f), '[]');
    localStorage.setItem(cleModelesImport(f), '[]');
    localStorage.setItem(cleRepliDemarrer(f), 'oui');
    garderPhrase(localStorage, MOI, f, phrase(`phrase ${f}`));
  }
  localStorage.setItem('planif.theme', 'sombre');
}
const contenu = (): string => JSON.stringify(Object.keys(localStorage).map((c) => [c, localStorage.getItem(c)]));
const effacer = (o: { locales?: readonly string[]; serveur?: readonly string[] | null; synchronise?: boolean }) =>
  effacerFermesQuittees({
    stockage: localStorage,
    utilisateurId: MOI,
    synchronise: () => o.synchronise ?? true,
    fermesDeLaBase: () => Promise.resolve(o.locales ?? [GARDEE]),
    fermesDuServeur: () => Promise.resolve(o.serveur === undefined ? [GARDEE] : o.serveur),
  });

beforeEach(() => {
  localStorage.clear();
});

describe('T125 : ferme quittée', () => {
  it('membre de deux fermes : tout ce qui est de la ferme quittée part, le reste ne bouge pas', async () => {
    remplir(QUITTEE);
    await effacer({});
    expect(contenu()).not.toContain(QUITTEE);
    expect(phrasesGardees(localStorage, MOI, GARDEE)).toHaveLength(1);
    expect(localStorage.getItem(cleHistoriqueImport(GARDEE))).toBe('[]');
    expect(localStorage.getItem('planif.theme')).toBe('sombre');
  });

  it('instantanés de la ferme gardée : ils restent', async () => {
    remplir(GARDEE);
    await effacer({});
    expect(localStorage.getItem(cleInstantane(MOI))).toContain(GARDEE);
    expect(localStorage.getItem(cleInstantanePlan(MOI))).toContain(GARDEE);
  });

  it('plus aucune ferme, confirmé par le serveur : tout part', async () => {
    remplir(QUITTEE);
    await effacer({ locales: [], serveur: [] });
    expect(fermesRangees(localStorage, MOI)).toEqual([]);
    expect(localStorage.getItem('planif.dictee.attente')).toBeNull();
  });

  it.each([
    ['synchro pas à jour', { locales: [], serveur: [], synchronise: false }],
    ['serveur sans réponse (hors ligne, erreur)', { locales: [], serveur: null }],
    ['base vide par erreur, le serveur cite les fermes', { locales: [], serveur: [QUITTEE, GARDEE] }],
    ['serveur en retard, la base cite encore les fermes', { locales: [QUITTEE, GARDEE], serveur: [] }],
  ])('%s : rien n’est effacé', async (_nom, o) => {
    remplir(QUITTEE);
    const avant = contenu();
    await effacer(o);
    expect(contenu()).toBe(avant);
  });

  it('synchro perdue pendant la question au serveur : rien n’est effacé', async () => {
    remplir(QUITTEE);
    const avant = contenu();
    let synchronise = true;
    await effacerFermesQuittees({
      stockage: localStorage,
      utilisateurId: MOI,
      synchronise: () => synchronise,
      fermesDeLaBase: () => Promise.resolve([]),
      fermesDuServeur: () => {
        synchronise = false;
        return Promise.resolve([]);
      },
    });
    expect(contenu()).toBe(avant);
  });

  it('rien de quitté : le serveur n’est pas interrogé', async () => {
    remplir(GARDEE);
    let questions = 0;
    await effacerFermesQuittees({
      stockage: localStorage,
      utilisateurId: MOI,
      synchronise: () => true,
      fermesDeLaBase: () => Promise.resolve([GARDEE, QUITTEE]),
      fermesDuServeur: () => {
        questions++;
        return Promise.resolve([]);
      },
    });
    expect(questions).toBe(0);
  });

  it('les phrases d’un autre compte du téléphone ne sont pas touchées', async () => {
    remplir(QUITTEE);
    garderPhrase(localStorage, AUTRE, QUITTEE, phrase('à lui'));
    await effacer({});
    expect(phrasesGardees(localStorage, AUTRE, QUITTEE)).toHaveLength(1);
    expect(phrasesGardees(localStorage, MOI, QUITTEE)).toEqual([]);
  });

  it('chaque clé « planif… » du code est classée : par ferme (effacée ici) ou non', () => {
    const racine = join(import.meta.dirname, '..');
    // Marques de mesure et événements (MARQUE…, EVENEMENT…) : des noms, rien de rangé.
    const cles = new Set<string>();
    for (const f of readdirSync(racine, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(f) || /\.test\.|[\\/]test[\\/]|^(demo|diagnostic|mesures)[\\/]/.test(f)) continue;
      for (const m of readFileSync(join(racine, f), 'utf8').matchAll(/(?:setItem|getItem|removeItem)\(\s*'(planif[^']+)'|const (?!MARQUE|EVENEMENT)[^\n]*?['`](planif[.:][^'`$]+)/g)) cles.add(m[1] ?? m[2] ?? '');
    }
    expect([...cles].filter((c) => !Object.keys(CLES_CONNUES).some((connue) => c.startsWith(connue))), 'à ajouter à CLES_CONNUES (cles-par-ferme.ts)').toEqual([]);
    expect(cles.size).toBeGreaterThan(10);
  });
});
