/** Tests d'acceptation T143b (coupe A) — le cœur : traiter. Contrat : ../outils/test/contrat-saisies.ts. */
import { beforeAll, describe, expect, it } from 'vitest';
import { charger } from '../outils/test/charger.ts';
import { verifierProposition } from './index.ts';
import { CONTEXTE, FERME_COEUR } from './test/ferme-saisies.ts';

type Action = Readonly<Record<string, unknown>> & { readonly type: string; readonly mots?: Readonly<Record<string, unknown>> };
type Rapprochement = { sorte: 'unique'; id: string } | { sorte: 'choix'; ids: string[] } | { sorte: 'aucun' };
interface Module {
  readonly rapprocherNom: (dit: string, candidats: readonly { id: string; nom: string }[]) => Rapprochement;
  readonly nomsNonRepris: (phrase: string, repris: readonly string[], noms: readonly string[]) => string[];
  readonly sansSaisies: (actions: readonly unknown[]) => Action[];
}

function lues(actions: readonly unknown[]): Action[] {
  const r = verifierProposition({ actions }, FERME_COEUR, CONTEXTE);
  expect(r.ok, 'le cœur lit ce geste').toBe(true);
  return r.ok ? (r.actions as unknown as Action[]) : [];
}

const PRODUITS = [
  { id: 'bb', nom: 'Bouillie bordelaise RSR' },
  { id: 'bs', nom: 'Bouillie sulfocalcique' },
  { id: 'su', nom: 'Success 4' },
];

describe('T143b : le geste « traiter »', () => {
  it('phrase complète : mots gardés tels quels, planches et date par le code', () => {
    const [a] = lues([{ type: 'traiter', espece: 'tomate', zone: 'E1', planches: ['1', '2'], produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', decalageJours: 0, temps: 'passe' }]);
    expect(a).toMatchObject({ type: 'traiter', especeId: 'tomate', emplacementIds: ['p1', 'p2'], date: '2026-09-30' });
    expect(a?.mots).toMatchObject({ produit: 'bouillie bordelaise', dose: 2, doseUnite: 'kg/ha', cible: 'mildiou', surface: null, operateur: null });
  });

  it('phrase incomplète : rien n’est deviné', () => {
    const [a] = lues([{ type: 'traiter', zone: 'E1' }]);
    expect(a?.mots).toMatchObject({ produit: null, dose: null, doseUnite: null, cible: null, surface: null });
  });

  it('plusieurs cultures en une phrase : une action par cible, dans l’ordre dit', () => {
    const commun = { type: 'traiter', produit: 'bouillie', dose: 2, doseUnite: 'kg' };
    const a = lues([{ ...commun, zone: 'E1' }, { ...commun, espece: 'fraises' }]);
    expect(a.map((x) => [x.type, x.especeId])).toEqual([['traiter', null], ['traiter', 'fraise']]);
    expect(a[0]?.emplacementIds).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it.each(['dar', 'delaiAvantRecolteJours', 'recolteAutoriseeLe', 'produitPhytoId', 'produitId'])('le modèle ne donne jamais « %s » : réponse rejetée', (cle) => {
    expect(verifierProposition({ actions: [{ type: 'traiter', zone: 'E1', [cle]: 3 }] }, FERME_COEUR, CONTEXTE)).toEqual({ ok: false, erreur: 'hors_schema' });
    lues([{ type: 'traiter', zone: 'E1' }]);
  });

  it.each([{ dose: -1 }, { dose: 0 }, { dose: '2' }, { surface: -5 }, { produit: 'x'.repeat(81) }])('valeur invalide %o : rejetée, la même sans elle passe', (p) => {
    expect(verifierProposition({ actions: [{ type: 'traiter', zone: 'E1', ...p }] }, FERME_COEUR, CONTEXTE).ok).toBe(false);
    lues([{ type: 'traiter', zone: 'E1' }]);
  });
});

describe('T143b : retrouver un produit sur le téléphone, sans rien inventer', () => {
  let m: Module;
  beforeAll(async () => {
    m = await charger<Module>('../../dictee/index.ts', 'le rapprochement de noms', ['rapprocherNom']);
  });

  it.each(['Bouillie bordelaise RSR', 'bouillie bordelaise', 'succes 4'.replace('succes', 'success')])('« %s » : un seul', (dit) => {
    expect(m.rapprocherNom(dit, PRODUITS).sorte).toBe('unique');
  });
  it('« bouillie » : deux produits, on demande', () => {
    const r = m.rapprocherNom('bouillie', PRODUITS);
    expect(r.sorte).toBe('choix');
    expect(r.sorte === 'choix' && [...r.ids].sort()).toEqual(['bb', 'bs']);
  });
  it.each(['bouilli bordelèse', 'sucess'])('mot mal entendu « %s » : jamais retenu seul', (dit) => {
    expect(m.rapprocherNom(dit, PRODUITS).sorte).not.toBe('unique');
  });
  it.each(['Karaté Zeon', '', '   ', 'le produit'])('« %s » : aucun', (dit) => {
    expect(m.rapprocherNom(dit, PRODUITS)).toEqual({ sorte: 'aucun' });
  });
});

describe('T143b : rien de dit ne disparaît, ancien téléphone, registre', () => {
  let m: Module;
  beforeAll(async () => {
    m = await charger<Module>('../../dictee/index.ts', 'la dictée', ['nomsNonRepris', 'sansSaisies']);
  });

  it('une culture dite et absente des actions est signalée', () => {
    const phrase = '2 kilos de bouillie sur E1 et les fraises ce matin';
    expect(m.nomsNonRepris(phrase, ['E1'], ['E1', 'Fraise', 'Tomate'])).toEqual(['Fraise']);
    expect(m.nomsNonRepris(phrase, ['E1', 'Fraise'], ['E1', 'Fraise', 'Tomate'])).toEqual([]);
  });

  it('téléphone d’avant : chaque nouveau geste reste une ligne, bloquée', () => {
    const a = lues([{ type: 'traiter', zone: 'E1', produit: 'bouillie' }, { type: 'planter', espece: 'tomate', zone: 'E1' }]);
    const vieux = m.sansSaisies(a);
    expect(vieux).toHaveLength(2);
    expect(vieux[0]).toMatchObject({ type: 'fait', tache: 'traitement', emplacementIds: [], problemes: ['culture_manquante', 'emplacement_manquant'] });
    expect(vieux[0]).not.toHaveProperty('mots');
    expect(vieux[1]).toEqual(a[1]);
  });

  // Ticket coupé le 25 décembre : ici, le traitement seul ; les cinq autres outils (NOMS_ECRITURES) viennent en T143d.
  it('l’outil d’écriture du traitement dans le registre, sans paramètre de ferme ni d’identifiant', async () => {
    const { CATALOGUE } = await import('../outils/catalogue.ts');
    const ecritures = CATALOGUE.filter((o) => o.acces === 'ecriture');
    expect(ecritures.map((o) => o.nom as string).sort()).toEqual(['noter_traitement']);
    for (const o of ecritures) expect(Object.keys(o.entree.properties).filter((k) => /ferme|Id$|_id$|dar|delai/i.test(k)), o.nom).toEqual([]);
  });
});
