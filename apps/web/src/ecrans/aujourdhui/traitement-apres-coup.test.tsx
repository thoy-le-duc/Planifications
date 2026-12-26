// @vitest-environment happy-dom
/**
 * T185, suite des tests d'acceptation (./traitement-au-bon-jour.test.tsx) : noter un traitement après coup.
 * Ce qui a déjà été récolté pendant le délai est dit avant d'enregistrer, sans bloquer ; une planche qui n'était pas en
 * place ce jour-là est dite ; une pérenne reste la même d'une année à l'autre.
 * Ferme du jour au 15 juillet 2026 : tomate en T2-P07 (récoltée le 15 juin et le 8 juillet), produit à 5 jours de délai.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { attendre, bouton, champ, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { CAMPAGNE, ecrireFermeDuJour, EMPLACEMENT, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { lireRecoltesNotees } from './traitement/recoltes-du-delai.ts';
import { SaisieTraitement } from './traitement/SaisieTraitement.tsx';

const AUJOURDHUI = '2026-07-15';
const id = (n: number) => `0192f0c1-6262-7000-8000-${n.toString(16).padStart(12, '0')}`;
const PRODUIT = id(1);
const C = '2026-01-01T08:00:00.000Z';

let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  await base.execute(`INSERT INTO ${table} (${Object.keys(l).join(', ')}) VALUES (${Object.keys(l).map(() => '?').join(', ')})`, Object.values(l));
}

interface Recolte {
  readonly n: number;
  readonly date: string;
  readonly serie?: string | null;
  readonly planches?: readonly string[];
  readonly ferme?: string;
  readonly remplace?: { readonly sorte: 'correction' | 'annulation'; readonly n: number };
}
const recolte = ({ n, date, serie = SERIE.tomate, planches = [EMPLACEMENT.t2p07], ferme = FERME, remplace }: Recolte) =>
  inserer('evenement', { id: id(n), ferme_id: ferme, type: 'recolte', date, horodatage: `2026-07-14T10:00:${String(n % 60).padStart(2, '0')}.000Z`, auteur_id: UTILISATEUR, source: 'tap', serie_id: serie, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: remplace?.sorte ?? null, remplace_evenement_id: remplace === undefined ? null : id(remplace.n), detail: JSON.stringify({ quantite: 4, unite: 'kg' }), cree_le: C });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${AUJOURDHUI}T09:00:00.000Z`) });
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  await inserer('produit_phyto', { id: PRODUIT, ferme_id: FERME, nom_commercial: 'Soufre', numero_amm: null, substance_active: 'soufre', delai_avant_recolte_jours: 5, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(async () => {
  await act(async () => {
    racine.unmount();
    await Promise.resolve();
  });
  conteneur.remove();
  vi.useRealTimers();
});

const carte = (cible: string) => conteneur.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${cible}"]`);

/** Ouvre le formulaire de la culture, au jour dit, le produit choisi. */
async function formulaire(cible: string, date = AUJOURDHUI, p: PorteDonnees = porte): Promise<void> {
  await act(async () => {
    racine.render(<SaisieTraitement porte={p} fermeId={FERME} aujourdhui={AUJOURDHUI} surFermer={() => undefined} />);
    await Promise.resolve();
  });
  await attendre(() => carte(cible) !== null, 'la carte');
  const c = carte(cible);
  if (c === null) throw new Error('carte absente');
  await toucher(c);
  await attendre(() => conteneur.querySelector('select') !== null, 'le formulaire');
  if (date !== AUJOURDHUI) await remplir(champ('Date', conteneur), date);
  await remplir(liste('Produit', conteneur), PRODUIT);
  await calme();
}
async function calme(): Promise<void> {
  for (let k = 0; k < 20; k++) await attendre(() => true, '');
}
const avis = (quoi: string) => texte(conteneur.querySelector(`[data-testid="${quoi}"]`));
const traitements = () => base.lireDirect<{ date: string; serie_id: string | null; campagne_id: string | null; emplacement_ids: string }>("SELECT * FROM evenement WHERE type = 'traitement'");
async function enregistrer(): Promise<void> {
  await remplir(champ('Dose', conteneur), '2');
  await remplir(champ('Cible', conteneur), 'mildiou');
  await toucher(bouton('Enregistrer', conteneur));
  await attendre(() => texte(conteneur).includes('Traitement noté'), 'enregistré');
}

describe('récolte déjà notée pendant le délai', () => {
  it('traité le 10, délai de 5 jours, récolté le 12 : dit avant d’enregistrer, et l’enregistrement reste possible', async () => {
    await recolte({ n: 10, date: '2026-07-12' });
    await formulaire(SERIE.tomate, '2026-07-10');
    await attendre(() => avis('recolte-pendant-delai') !== '', 'l’avis');
    expect(avis('recolte-pendant-delai')).toContain('récolte déjà notée le 12/07, pendant le délai avant récolte (récolte autorisée le 15/07)');
    await enregistrer();
    expect(traitements()).toHaveLength(1);
    expect(texte(conteneur)).toContain('Traitement noté au 10/07');
  });

  it('récolté avant le traitement, ou le jour où la récolte redevient permise : rien', async () => {
    await recolte({ n: 10, date: '2026-07-08' });
    await recolte({ n: 11, date: '2026-07-14' });
    await formulaire(SERIE.tomate, '2026-07-09');
    expect(avis('recolte-pendant-delai')).toBe('');
  });

  it('récolté le jour même : on demande si c’était avant, sans dire « pendant le délai »', async () => {
    await recolte({ n: 10, date: AUJOURDHUI });
    await formulaire(SERIE.tomate);
    await attendre(() => avis('recolte-pendant-delai') !== '', 'l’avis');
    expect(avis('recolte-pendant-delai')).toContain('récolte notée le même jour (15/07)');
    expect(avis('recolte-pendant-delai')).not.toContain('pendant le délai');
  });

  it('un délai tapé plus long est repris', async () => {
    await formulaire(SERIE.tomate, '2026-07-02');
    expect(avis('recolte-pendant-delai')).toBe('');
    await remplir(champ('Délai avant récolte (jours)', conteneur), '10');
    await attendre(() => avis('recolte-pendant-delai').includes('le 08/07'), 'l’avis');
  });

  it('récolte annulée, ou corrigée vers un autre jour : rien ; corrigée vers un jour du délai : dite', async () => {
    await recolte({ n: 10, date: '2026-07-12' });
    await recolte({ n: 11, date: '2026-07-12', remplace: { sorte: 'annulation', n: 10 } });
    await recolte({ n: 12, date: '2026-07-12' });
    await recolte({ n: 13, date: '2026-07-01', remplace: { sorte: 'correction', n: 12 } });
    expect(await lireRecoltesNotees(porte, FERME, '2026-07-10', '2026-07-15')).toEqual([]);
    await recolte({ n: 14, date: '2026-07-02' });
    await recolte({ n: 15, date: '2026-07-13', remplace: { sorte: 'correction', n: 14 } });
    expect((await lireRecoltesNotees(porte, FERME, '2026-07-10', '2026-07-15')).map((r) => r.date)).toEqual(['2026-07-13']);
  });

  it('une autre planche : rien ; une autre culture sur la même planche : dite', async () => {
    await recolte({ n: 10, date: '2026-07-12', planches: [EMPLACEMENT.t2p03] });
    await formulaire(SERIE.tomate, '2026-07-10');
    expect(avis('recolte-pendant-delai')).toBe('');
    await recolte({ n: 11, date: '2026-07-13', serie: SERIE.chou });
    await remplir(champ('Date', conteneur), '2026-07-09');
    await calme();
    await remplir(champ('Date', conteneur), '2026-07-10');
    await attendre(() => avis('recolte-pendant-delai').includes('13/07'), 'l’avis');
    expect(avis('recolte-pendant-delai')).not.toContain('12/07');
  });

  it('jamais une autre ferme, jamais tout le journal', async () => {
    await recolte({ n: 10, date: '2026-07-12', ferme: id(0xf0) });
    const lues: string[] = [];
    const espion: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => { lues.push(sql); return porte.lire<T>(sql, p); } };
    expect(await lireRecoltesNotees(espion, FERME, '2026-07-10', '2026-07-15')).toEqual([]);
    expect(lues).toHaveLength(1);
    expect(lues[0]).toContain('e.date >= ? AND e.date < ?');
  });

  it('lecture impossible : c’est dit, et on peut enregistrer', async () => {
    const cassee: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => (sql.includes("type = 'recolte' AND e.date >=") ? Promise.reject(new Error('illisible')) : porte.lire<T>(sql, p)) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await formulaire(SERIE.tomate, '2026-07-10', cassee);
    await attendre(() => texte(conteneur).includes('Les récoltes déjà notées n’ont pas pu se lire'), 'dit');
    await enregistrer();
    expect(traitements()).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe('une planche qui n’était pas en place ce jour-là', () => {
  /** La tomate a gagné T2-P05 le 14 juillet. */
  const deuxieme = () =>
    inserer('occupation', { id: id(0x50), ferme_id: FERME, emplacement_id: EMPLACEMENT.t2p05, serie_id: SERIE.tomate, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: '2026-07-14', prevu_au: '2026-08-14', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });

  it('dite, pas écrite ; revenir au jour la rend, avec la surface tapée pour les deux', async () => {
    await deuxieme();
    await formulaire(SERIE.tomate);
    const surface = () => champ('Surface traitée (m²)', conteneur).value;
    await remplir(champ('Surface traitée (m²)', conteneur), '40');
    await remplir(champ('Date', conteneur), '2026-07-10');
    await attendre(() => avis('planches-hors-date') !== '', 'dite');
    expect(avis('planches-hors-date')).toContain('T2-P05 pas en place à cette date, pas notée');
    expect(surface()).not.toBe('40');
    await remplir(champ('Date', conteneur), AUJOURDHUI);
    await attendre(() => avis('planches-hors-date') === '' && surface() === '40', 'revenue');
    await remplir(champ('Date', conteneur), '2026-07-10');
    await attendre(() => avis('planches-hors-date') !== '', 'dite de nouveau');
    await enregistrer();
    expect(traitements().map((t) => JSON.parse(t.emplacement_ids) as unknown)).toEqual([[EMPLACEMENT.t2p07]]);
  });

  it('décochée avant de changer de jour : rien à en dire', async () => {
    await deuxieme();
    await formulaire(SERIE.tomate);
    const p05 = [...conteneur.querySelectorAll('label')].find((l) => texte(l) === 'T2-P05')?.querySelector('input');
    if (p05 == null) throw new Error('T2-P05 absente');
    await toucher(p05);
    await remplir(champ('Date', conteneur), '2026-07-10');
    await calme();
    expect(avis('planches-hors-date')).toBe('');
  });
});

describe('la recherche', () => {
  it('par zone aussi, comme dans « Autre culture » ; elle repart quand on efface', async () => {
    const [zone] = base.lireDirect<{ nom: string }>('SELECT z.nom FROM zone z JOIN emplacement e ON e.zone_id = z.id WHERE e.id = ?', [EMPLACEMENT.t2p07]);
    await formulaire(SERIE.tomate);
    const cases = () => conteneur.querySelectorAll('fieldset input[type="checkbox"][aria-label]').length;
    const toutes = cases();
    await remplir(champ('Chercher une culture ou une planche', conteneur), `tomate ${zone?.nom ?? 'zone absente'}`);
    expect(texte(conteneur)).not.toContain('Aucune culture trouvée.');
    expect(cases()).toBe(1);
    await remplir(champ('Chercher une culture ou une planche', conteneur), '');
    expect(cases()).toBe(toutes);
  });
});

describe('d’un jour à l’autre', () => {
  it('une pérenne traitée l’an dernier : la même culture, sans la dire « pas encore plantée »', async () => {
    await formulaire(CAMPAGNE.fraise);
    await remplir(champ('Date', conteneur), '2025-12-20');
    await calme();
    expect(conteneur.querySelector('[data-testid="hors-date"]')).toBeNull();
    await enregistrer();
    // Pas de campagne en 2025 : le traitement vaut pour sa planche, jamais pour la campagne de 2026.
    expect(traitements()).toMatchObject([{ date: '2025-12-20', campagne_id: null, emplacement_ids: JSON.stringify([EMPLACEMENT.s1g01]) }]);
  });

  it('la lecture du nouveau jour échoue : rien ne s’enregistre, « Réessayer » la refait, ce qui est tapé reste', async () => {
    let casser = false;
    const fragile: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => (casser && sql.includes('FROM campagne c') ? Promise.reject(new Error('illisible')) : porte.lire<T>(sql, p)) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await formulaire(SERIE.tomate, AUJOURDHUI, fragile);
    await remplir(champ('Dose', conteneur), '2');
    casser = true;
    await remplir(champ('Date', conteneur), '2026-07-10');
    await attendre(() => texte(conteneur).includes('Les cultures en place à cette date n’ont pas pu se lire'), 'dit');
    expect(bouton('Enregistrer', conteneur)).toHaveProperty('disabled', true);
    casser = false;
    await toucher(bouton('Réessayer', conteneur));
    await attendre(() => !(bouton('Enregistrer', conteneur) as HTMLButtonElement).disabled, 'relu');
    expect(champ('Dose', conteneur).value).toBe('2');
    vi.restoreAllMocks();
  });
});
