/**
 * T123 : workflow de sauvegarde, réglages absents et guide (sans base ni réseau).
 * Contrat : scripts/sauvegarde/CONTRAT.md.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { AUCUNE, lancer, RACINE, REGLAGES, SAUVEGARDER } from './test/sauvegarde.ts';

type Objet = Record<string, unknown>;

function objet(valeur: unknown, quoi: string): Objet {
  if (typeof valeur !== 'object' || valeur === null || Array.isArray(valeur)) throw new Error(`${quoi} : objet attendu`);
  return valeur as Objet;
}
const lireTexte = (chemin: string): string => (existsSync(chemin) ? readFileSync(chemin, 'utf8') : '');
const lireYaml = (chemin: string): Objet => {
  const document: unknown = parse(lireTexte(chemin));
  return document === null ? {} : objet(document, chemin);
};

interface Etape {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly env?: Objet;
  readonly with?: Objet;
}
const jobs = (w: Objet): Objet[] => Object.entries(objet(w.jobs ?? {}, 'jobs')).map(([n, j]) => objet(j, n));
const etapes = (w: Objet): Etape[] =>
  jobs(w).flatMap((j) => (Array.isArray(j.steps) ? (j.steps as unknown[]).map((e) => objet(e, 'étape') as Etape) : []));

const texte = lireTexte(`${RACINE}.github/workflows/sauvegarde-production.yml`);
const workflow = lireYaml(`${RACINE}.github/workflows/sauvegarde-production.yml`);
const INSTALLER = 'bash scripts/sauvegarde/installer-outils.sh';
const LANCER = 'bash scripts/sauvegarde/sauvegarder.sh';
// La clé publique est rangée en secret : GitHub n'efface pas les variables des journaux, et une clé
// PRIVÉE collée là par erreur y serait lisible par tous.
const SECRETS = ['DATABASE_URL_PRODUCTION', 'SAUVEGARDE_CLE_PUBLIQUE', 'SAUVEGARDE_S3_CLE_ID', 'SAUVEGARDE_S3_CLE_SECRETE'];
const VARIABLES = ['SAUVEGARDE_S3_ADRESSE', 'SAUVEGARDE_S3_ESPACE', 'SAUVEGARDE_S3_REGION'];

describe('T123 : workflow « Sauvegarde de production »', () => {
  it('porte ce nom', () => {
    expect(workflow.name).toBe('Sauvegarde de production');
  });

  it('tourne chaque nuit, ou à la main, et sur rien d’autre (ni PR ni push)', () => {
    const declencheurs = objet(workflow.on ?? {}, 'on');
    expect(Object.keys(declencheurs).sort()).toEqual(['schedule', 'workflow_dispatch']);
    const crons = declencheurs.schedule as { cron: string }[];
    expect(crons.length).toBe(1);
    expect(crons[0]?.cron).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
    expect(texte).not.toMatch(/pull_request/);
  });

  it('un seul job, depuis main seulement, dans l’environnement sauvegarde, à durée limitée', () => {
    expect(jobs(workflow).length).toBe(1);
    const job = jobs(workflow)[0] ?? {};
    const condition = typeof job.if === 'string' ? job.if : '';
    expect(condition).toContain("github.ref == 'refs/heads/main'");
    expect(condition).not.toContain('||');
    const environnement = job.environment;
    expect(typeof environnement === 'string' ? environnement : objet(environnement ?? {}, 'environment').name).toBe('sauvegarde');
    expect(typeof job['timeout-minutes']).toBe('number');
    expect(job).not.toHaveProperty('continue-on-error');
    for (const etape of etapes(workflow)) expect(etape).not.toHaveProperty('continue-on-error');
  });

  it('permissions de lecture seules, sans annuler une sauvegarde en cours', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    for (const job of jobs(workflow)) expect(job).not.toHaveProperty('permissions');
    expect(objet(workflow.concurrency ?? {}, 'concurrency')['cancel-in-progress']).toBe(false);
  });

  it('n’envoie rien aux artefacts ni au cache : seules les actions de ci.yml, à la même version', () => {
    const connues = etapes(lireYaml(`${RACINE}.github/workflows/ci.yml`)).flatMap((e) => (e.uses === undefined ? [] : [e.uses]));
    const utilisees = etapes(workflow).flatMap((e) => (e.uses === undefined ? [] : [e.uses]));
    expect(utilisees.length).toBeGreaterThan(0);
    for (const action of utilisees) expect(connues).toContain(action);
    const extraction = etapes(workflow).find((e) => e.uses?.startsWith('actions/checkout@'));
    expect(extraction?.with).toEqual({ 'persist-credentials': false });
  });

  it('les secrets et variables ne sont donnés qu’à l’étape de sauvegarde', () => {
    expect([...new Set(texte.match(/secrets\.\w+/g) ?? [])].sort()).toEqual(SECRETS.map((n) => `secrets.${n}`));
    expect([...new Set(texte.match(/vars\.\w+/g) ?? [])].sort()).toEqual(VARIABLES.map((n) => `vars.${n}`));
    const etape = etapes(workflow).find((e) => e.run?.trim() === LANCER);
    expect(etape, `étape « ${LANCER} »`).toBeDefined();
    expect(etape?.env).toEqual(
      Object.fromEntries([
        ...SECRETS.map((n) => [n, `\${{ secrets.${n} }}`]),
        ...VARIABLES.map((n) => [n, `\${{ vars.${n} }}`]),
      ]),
    );
    for (const autre of etapes(workflow).filter((e) => e.run?.trim() !== LANCER)) {
      expect(JSON.stringify(autre)).not.toMatch(/secrets\.|vars\./);
    }
    expect(JSON.stringify(workflow.env ?? {})).not.toMatch(/secrets\./);
    for (const job of jobs(workflow)) expect(JSON.stringify(job.env ?? {})).not.toMatch(/secrets\./);
  });

  it('installe les outils avant de sauvegarder', () => {
    const commandes = etapes(workflow).map((e) => e.run?.trim());
    expect(commandes.indexOf(INSTALLER)).toBeGreaterThanOrEqual(0);
    expect(commandes.indexOf(LANCER)).toBeGreaterThan(commandes.indexOf(INSTALLER));
  });

  it('la CI installe les mêmes outils avant pnpm test (essai de restauration à chaque PR)', () => {
    const job = jobs(lireYaml(`${RACINE}.github/workflows/ci.yml`)).find((j) =>
      (j.steps as Etape[]).some((e) => e.run?.trim().startsWith('pnpm test --shard=') === true),
    );
    // T197 : `pnpm test` est découpé en parts, chacune avec les mêmes préparatifs.
    const commandes = (job?.steps as Etape[]).map((e) => (e.run?.trim().startsWith('pnpm test ') === true ? 'pnpm test' : e.run?.trim()));
    expect(commandes.indexOf(INSTALLER)).toBeGreaterThanOrEqual(0);
    expect(commandes.indexOf(INSTALLER)).toBeLessThan(commandes.indexOf('pnpm test'));
  });

  it('aucun script ne trace ses commandes ni n’affiche une valeur de réglage', () => {
    const dossier = `${RACINE}scripts/sauvegarde/`;
    const scripts = existsSync(dossier) ? readdirSync(dossier).filter((f) => f.endsWith('.sh')) : [];
    expect(scripts).toEqual(expect.arrayContaining(['sauvegarder.sh', 'restaurer.sh', 'installer-outils.sh']));
    for (const fichier of scripts) {
      for (const ligne of lireTexte(`${dossier}${fichier}`).split('\n')) {
        if (/^\s*#/.test(ligne)) continue;
        expect(ligne, fichier).not.toMatch(/set -[a-wyz]*x|\bprintenv\b|\bdeclare -p\b|\bexport -p\b|curl .*(-v\b|--verbose|--trace)/);
        if (/^\s*(echo|printf)\b/.test(ligne) && !/[|>]/.test(ligne.replace(/>&2/g, ''))) {
          expect(ligne, fichier).not.toMatch(/\$\{?(DATABASE_URL|SAUVEGARDE_)/);
        }
      }
    }
  });
});

/** Réglages complets mais fictifs, vers des adresses qui ne répondent pas. */
function complets(): Record<(typeof REGLAGES)[number], string> {
  return {
    DATABASE_URL_PRODUCTION: `postgres://u-${randomUUID()}:m-${randomUUID()}@127.0.0.1:1/base`,
    SAUVEGARDE_CLE_PUBLIQUE: `pas-une-cle-${randomUUID()}`,
    SAUVEGARDE_S3_ADRESSE: 'http://127.0.0.1:1',
    SAUVEGARDE_S3_REGION: 'region-essai',
    SAUVEGARDE_S3_ESPACE: `espace-${randomUUID()}`,
    SAUVEGARDE_S3_CLE_ID: `id-${randomUUID()}`,
    SAUVEGARDE_S3_CLE_SECRETE: `cle-${randomUUID()}`,
  };
}
const SENSIBLES = ['DATABASE_URL_PRODUCTION', 'SAUVEGARDE_S3_CLE_ID', 'SAUVEGARDE_S3_CLE_SECRETE'] as const;

describe('T123 : sauvegarder.sh, réglages', () => {
  it('aucun réglage SAUVEGARDE_* : arrêt propre qui le dit, même avec la base posée', async () => {
    for (const env of [{}, { DATABASE_URL_PRODUCTION: complets().DATABASE_URL_PRODUCTION }]) {
      const { code, sortie } = await lancer(SAUVEGARDER, env);
      expect(code).toBe(0);
      expect(sortie).toContain(AUCUNE);
    }
  });

  it('réglages vides (variables GitHub non créées) : même arrêt propre, sans repli sur DATABASE_URL', async () => {
    const vides = Object.fromEntries(REGLAGES.map((n) => [n, '']));
    const { code, sortie } = await lancer(SAUVEGARDER, { ...vides, DATABASE_URL: 'postgres://ci:ci@127.0.0.1:1/ci' });
    expect(code).toBe(0);
    expect(sortie).toContain(AUCUNE);
  });

  it.each(REGLAGES)('%s seul absent : rouge, le nomme, n’affiche aucune valeur', async (absent) => {
    const env = { ...complets(), [absent]: '', DATABASE_URL: 'postgres://ci:ci@127.0.0.1:1/ci' };
    const { code, sortie } = await lancer(SAUVEGARDER, env);
    expect(code).not.toBe(0);
    expect(sortie).toContain(absent);
    expect(sortie).toContain(AUCUNE);
    for (const nom of SENSIBLES) if (nom !== absent) expect(sortie).not.toContain(env[nom]);
  });

  it('un seul réglage posé : rouge, nomme tout ce qui manque', async () => {
    const { code, sortie } = await lancer(SAUVEGARDER, { SAUVEGARDE_S3_REGION: 'region-essai' });
    expect(code).not.toBe(0);
    for (const nom of REGLAGES) if (nom !== 'SAUVEGARDE_S3_REGION') expect(sortie).toContain(nom);
  });

  it('adresse S3 en http vers un hôte distant : refusée', async () => {
    const env = { ...complets(), SAUVEGARDE_S3_ADRESSE: 'http://stockage.exemple.invalid' };
    const { code, sortie } = await lancer(SAUVEGARDER, env);
    expect(code).not.toBe(0);
    expect(sortie).toContain('SAUVEGARDE_S3_ADRESSE');
    expect(sortie).toMatch(/https/);
  });
});

describe('T123 : guide', () => {
  const guide = lireTexte(`${RACINE}docs/mise-en-ligne.md`);

  it('nomme chaque réglage, la création des clés, la restauration, et avertit', () => {
    for (const nom of REGLAGES) expect(guide).toContain(nom);
    expect(guide).toContain('age-keygen');
    expect(guide).toContain('restaurer.sh');
    expect(guide).toContain('DATABASE_URL_RESTAURATION');
    expect(guide).toMatch(/sans la clé privée[^.\n]*illisible/i);
  });

  it('nomme le workflow et son étape comme le YAML', () => {
    const etape = etapes(workflow).find((e) => e.run?.includes('sauvegarder.sh'));
    expect(etape?.name).toBeDefined();
    expect(guide).toContain('Sauvegarde de production');
    expect(guide).toContain(`« ${etape?.name ?? ''} »`);
  });
});
