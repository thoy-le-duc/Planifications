// @vitest-environment happy-dom
/**
 * Tests d'acceptation T161 — récolter : toute culture en place se choisit
 * (docs/backlog/T161-recolter-toute-culture-en-place.md). Vrai écran dans un DOM simulé, sur la
 * ferme du jour (./test/ferme-du-jour.ts) datée du 15 juillet 2026, à laquelle on ajoute les
 * cultures des exemples du ticket. Sans réseau.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 *
 * Dialogue « Récolte », première étape : les récoltes en cours (inchangées), puis un bouton
 * « Autre culture ». Sa liste : un bouton data-testid="choix-culture" data-cible=<id de série, de
 * campagne, ou de plantation sans campagne> par culture en place ce jour (espèce, variété, zone,
 * codes des planches, mention) ; un champ « Chercher une culture ou une planche » (sans accents ni
 * casse). Ordre : récoltées récemment d'abord, puis par zone. Aucune récolte en cours : cette
 * liste s'ouvre directement.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { validerSaisie, type Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { calculerJournee, lireJournee } from './calculs.ts';
import type { ModuleEcranAujourdhui } from './test/contrat.ts';
import { CAMPAGNE, EMPLACEMENT, ecrireFermeDuJour, ESPECE, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { attendre, bouton, champ, dialogue, dialogueOuEchec, remplir, texte, toucher } from '../itineraires/test/outils.ts';

const CHEMIN_ECRAN = './index.ts';
const AUJOURDHUI = '2026-07-15';

const id = (n: number) => `0192f0c1-6161-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ZONE_PLEIN_CHAMP = '0192f0c1-1313-7000-8000-000000000011';

/** Cultures ajoutées. Codes : A-01 … A-10, en plein champ. */
const S = {
  retard: id(0x101),
  avance: id(0x102),
  finie: id(0x103),
  pepiniere: id(0x104),
  arrachee: id(0x105),
  abandonnee: id(0x106),
  supprimee: id(0x107),
  pasNotee: id(0x108),
  futureTraitee: id(0x109),
} as const;
const PLANCHE = (n: number) => id(0x200 + n);
const KIWI_ESPECE = id(0x300);
const KIWI = id(0x301);
const KIWI_ARRACHE = id(0x302);
const BOUILLIE = id(0x10);

let ecran: ModuleEcranAujourdhui;
let base: BaseMemoire;
let porte: PorteDonnees;
let avant: Set<string>;
let conteneur: HTMLDivElement;
let racine: Root;

beforeAll(async () => {
  ecran = (await import(/* @vite-ignore */ CHEMIN_ECRAN)) as ModuleEcranAujourdhui;
});

interface LigneEvenement {
  readonly id: string;
  readonly type: string;
  readonly serie_id: string | null;
  readonly campagne_id: string | null;
  readonly emplacement_ids: string;
  readonly note: string | null;
}
const evenements = (): LigneEvenement[] => base.lireDirect<LigneEvenement>('SELECT * FROM evenement ORDER BY horodatage, id');
const nouveaux = (): LigneEvenement[] => evenements().filter((e) => !avant.has(e.id));
const planchesDe = (e: LigneEvenement | undefined): string[] => (JSON.parse(e?.emplacement_ids ?? '[]') as string[]).map((x) => x.toLowerCase());

const C = '2026-01-01T08:00:00.000Z';

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l));
  });
}

async function planche(n: number): Promise<string> {
  const pid = PLANCHE(n);
  await inserer('emplacement', { id: pid, ferme_id: FERME, zone_id: ZONE_PLEIN_CHAMP, code: `A-${String(n).padStart(2, '0')}`, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2024-01-01', actif_au: null, remplace: '[]', cree_le: C, modifie_le: C });
  return pid;
}

let numeroEvenement = 0x400;
async function evenement(serieId: string, type: 'realise' | 'recolte', date: string, planches: readonly string[], detail: unknown): Promise<void> {
  await inserer('evenement', { id: id(numeroEvenement++), ferme_id: FERME, type, date, horodatage: `${date}T07:00:00.000Z`, auteur_id: UTILISATEUR, source: 'tap', serie_id: serieId, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify(detail), cree_le: `${date}T07:00:00.000Z` });
}

interface Ajout {
  readonly sid: string;
  readonly variete: string;
  readonly planches: readonly number[];
  readonly miseEnPlace: string;
  readonly debut: string;
  readonly fin: string;
  readonly statut?: string;
  readonly supprimee?: boolean;
  /** Plantation notée ce jour-là. */
  readonly plantee?: string;
  readonly arrachee?: string;
}

/** Une série de batavia, sa variété (son nom la distingue), son occupation par planche. */
async function serie(a: Ajout): Promise<void> {
  const variete = id(Number.parseInt(a.sid.slice(-3), 16) + 0x500);
  await inserer('variete', { id: variete, ferme_id: FERME, espece_id: ESPECE.batavia, nom: a.variete, fournisseur: null, poids_mille_graines_g: 1, taux_germination: 90, cree_le: C, modifie_le: C });
  const parametres = base.lireDirect<{ parametres: string }>('SELECT parametres FROM serie WHERE id = ?', [SERIE.chou])[0]?.parametres ?? '';
  await inserer('serie', { id: a.sid, ferme_id: FERME, saison_id: null, espece_id: ESPECE.batavia, variete_id: variete, itineraire_id: null, parametres, ancre_type: 'plantation', ancre_date: a.miseEnPlace, prevu_semis_pepiniere: null, prevu_mise_en_place: a.miseEnPlace, prevu_debut_recolte: a.debut, prevu_fin_recolte: a.fin, longueur_m: 30, nombre_plants: null, statut: a.statut ?? 'en_cours', cree_le: C, modifie_le: C, supprime_le: a.supprimee === true ? C : null });
  const planches: string[] = [];
  for (const n of a.planches) planches.push(await planche(n));
  for (const [i, p] of planches.entries()) {
    await inserer('occupation', { id: id(Number.parseInt(a.sid.slice(-3), 16) * 16 + i), ferme_id: FERME, emplacement_id: p, serie_id: a.sid, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: a.miseEnPlace, prevu_au: a.fin, reel_du: a.plantee ?? null, reel_au: a.arrachee ?? null, cree_le: C, modifie_le: C });
  }
  if (a.plantee !== undefined) await evenement(a.sid, 'realise', a.plantee, planches, { etape: 'plantation', quantiteReelle: null });
  if (a.arrachee !== undefined) await evenement(a.sid, 'realise', a.arrachee, planches, { etape: 'arrachage', quantiteReelle: null });
}

/** Kiwis plantés depuis des années, sans aucune campagne (l'appli n'en crée pas). */
async function kiwis(pid: string, n: number, arrachage: string | null): Promise<void> {
  await inserer('plantation', { id: pid, ferme_id: FERME, espece_id: KIWI_ESPECE, variete_id: null, date_plantation: '2019-03-01', nombre_plants: 40, date_arrachage: arrachage, cree_le: C, modifie_le: C });
  const p = await planche(n);
  await inserer('occupation', { id: id(0x600 + n), ferme_id: FERME, emplacement_id: p, serie_id: null, plantation_id: pid, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2019-03-01', prevu_au: arrachage ?? '9999-12-31', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });
}

async function ajouterCultures(): Promise<void> {
  // Règle 1 : récolte prévue du 1er au 30 juin, plantation notée 21 jours en retard.
  await serie({ sid: S.retard, variete: 'En retard', planches: [1], miseEnPlace: '2026-04-01', debut: '2026-06-01', fin: '2026-06-30', plantee: '2026-04-22' });
  // Récolte prévue dans 10 jours.
  await serie({ sid: S.avance, variete: 'En avance', planches: [2], miseEnPlace: '2026-05-01', debut: '2026-07-25', fin: '2026-08-25', plantee: '2026-05-01' });
  await serie({ sid: S.finie, variete: 'Fin dépassée', planches: [3], miseEnPlace: '2026-03-01', debut: '2026-05-10', fin: '2026-06-07', plantee: '2026-03-01' });
  await serie({ sid: S.pepiniere, variete: 'En pépinière', planches: [4], miseEnPlace: '2026-08-01', debut: '2026-09-15', fin: '2026-10-15', statut: 'prevue' });
  await serie({ sid: S.arrachee, variete: 'Arrachée', planches: [5], miseEnPlace: '2026-04-01', debut: '2026-06-01', fin: '2026-08-30', plantee: '2026-04-01', arrachee: '2026-07-01' });
  await serie({ sid: S.abandonnee, variete: 'Abandonnée', planches: [6], miseEnPlace: '2026-04-01', debut: '2026-06-01', fin: '2026-08-30', statut: 'abandonnee', plantee: '2026-04-01' });
  await serie({ sid: S.supprimee, variete: 'Supprimée', planches: [7], miseEnPlace: '2026-04-01', debut: '2026-06-01', fin: '2026-08-30', supprimee: true, plantee: '2026-04-01' });
  await serie({ sid: S.pasNotee, variete: 'Jamais notée', planches: [8], miseEnPlace: '2026-05-10', debut: '2026-07-20', fin: '2026-08-20', statut: 'prevue' });
  await inserer('espece', { id: KIWI_ESPECE, ferme_id: FERME, famille_id: null, nom: 'Kiwi', categorie: 'petit_fruit', perenne: 1, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, cree_le: C, modifie_le: C });
  await kiwis(KIWI, 9, null);
  await kiwis(KIWI_ARRACHE, 10, '2026-02-01');
}

async function produit(): Promise<void> {
  await inserer('produit_phyto', { id: BOUILLIE, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: '9300417', substance_active: 'cuivre', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
}
async function traitement(planches: readonly string[], serieId: string | null): Promise<void> {
  const date = '2026-07-14';
  await inserer('evenement', { id: id(numeroEvenement++), ferme_id: FERME, type: 'traitement', date, horodatage: `${date}T07:00:00.000Z`, auteur_id: UTILISATEUR, source: 'tap', serie_id: serieId, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ produitPhytoId: BOUILLIE, dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 24, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-07-17' }), cree_le: `${date}T07:00:00.000Z` });
  avant = new Set(evenements().map((e) => e.id));
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${AUJOURDHUI}T09:00:00.000Z`) });
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  await ajouterCultures();
  await produit();
  avant = new Set(evenements().map((e) => e.id));
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  const catalogueVide = { format: 1, source: 'E-Phy, Anses', licence: 'Licence Ouverte 2.0', dateBase: '2026-07-14', produits: [] };
  vi.stubGlobal('fetch', (url: unknown) => (String(url).includes('ephy') ? Promise.resolve(new Response(JSON.stringify(catalogueVide))) : Promise.reject(new Error('pas de réseau'))));
  localStorage.clear();
});

afterEach(async () => {
  await act(async () => {
    racine.unmount();
    await Promise.resolve();
  });
  conteneur.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function rendre(): Promise<void> {
  const Ecran = ecran.EcranAujourdhui;
  await act(async () => {
    racine.render(<Ecran porte={porte} fermeId={FERME} aujourdhui={() => AUJOURDHUI} />);
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('[data-testid="tache"]') !== null, 'tâches affichées');
}

const recolte = () => dialogueOuEchec('Récolte');
function element(selecteur: string): HTMLElement {
  const e = recolte().querySelector<HTMLElement>(selecteur);
  if (e === null) throw new Error(`absent de la récolte : ${selecteur}`);
  return e;
}
async function ouvrir(): Promise<HTMLElement> {
  await toucher(bouton(/^Noter une récolte/, conteneur));
  await attendre(() => dialogue('Récolte') !== undefined, 'la récolte s’ouvre');
  return recolte();
}
const enCours = (): string[] => [...recolte().querySelectorAll<HTMLElement>('[data-testid="choix-recolte"]')].map((b) => b.dataset.cible ?? '');
const autres = (): HTMLElement[] => [...recolte().querySelectorAll<HTMLElement>('[data-testid="choix-culture"]')];
const autresIds = (): string[] => autres().map((b) => b.dataset.cible ?? '');
const carte = (cible: string): HTMLElement => {
  const b = autres().find((x) => x.dataset.cible === cible);
  if (b === undefined) throw new Error(`culture absente d’« Autre culture » : ${cible}`);
  return b;
};
async function ouvrirAutre(): Promise<void> {
  await ouvrir();
  await toucher(bouton(/^Autre culture/, recolte()));
  await attendre(() => autres().length > 0, 'liste « Autre culture »');
}
async function chercher(q: string): Promise<void> {
  await remplir(champ('Chercher une culture ou une planche', recolte()), q);
}
const alerte = (): string | null => {
  const a = recolte().querySelector('[data-testid="alerte-dar"]');
  return a === null ? null : texte(a);
};
async function peser(): Promise<void> {
  await toucher(bouton('5', recolte()));
  await toucher(bouton(/^Valider/, recolte()));
}

const journee = async (jour: string) => calculerJournee(await lireJournee(porte, FERME, jour, new Date(`${jour}T09:00:00.000Z`)), jour);
const enRecolteLe = async (jour: string, sid: string) => (await journee(jour)).recoltesEnCours.some((c) => c.cibleId === sid);

describe('règle 1 : la période de récolte suit le réel au début comme à la fin', () => {
  it('prévue du 1er au 30 juin, plantée 21 jours en retard : du 22 juin au 21 juillet', async () => {
    expect(await enRecolteLe('2026-06-21', S.retard)).toBe(false);
    expect(await enRecolteLe('2026-06-22', S.retard)).toBe(true);
    expect(await enRecolteLe('2026-07-21', S.retard)).toBe(true);
    expect(await enRecolteLe('2026-07-22', S.retard)).toBe(false);
  });

  it('au 15 juillet, elle est dans les récoltes en cours', async () => {
    await rendre();
    await ouvrir();
    expect(enCours()).toContain(S.retard);
  });
});

describe('règles 2 et 3 : « Autre culture »', () => {
  it('toutes les cultures en place ; ni pépinière, ni arrachée, ni abandonnée, ni supprimée, ni terminée', async () => {
    await rendre();
    await ouvrirAutre();
    const vus = autresIds();
    for (const c of [S.retard, S.avance, S.finie, S.pasNotee, SERIE.tomate, CAMPAGNE.fraise, CAMPAGNE.asperge, KIWI]) expect(vus).toContain(c);
    for (const c of [S.pepiniere, S.arrachee, S.abandonnee, S.supprimee, KIWI_ARRACHE, SERIE.courgette, SERIE.poireau, SERIE.radis, SERIE.batavia]) expect(vus).not.toContain(c);
    expect(new Set(vus).size).toBe(vus.length);
  });

  it('chaque culture : espèce, variété, zone, planche ; fin dépassée et plantation pas notée dites', async () => {
    await rendre();
    await ouvrirAutre();
    expect(texte(carte(SERIE.tomate))).toMatch(/Tomate.*Cœur de bœuf.*Tunnel 2.*T2-P07/);
    expect(texte(carte(S.finie))).toContain('Fin prévue le 7 juin, arrachage pas noté');
    expect(texte(carte(S.pasNotee))).toMatch(/plantation pas notée/i);
    expect(texte(carte(S.avance))).not.toMatch(/pas noté/);
    expect(texte(carte(KIWI))).not.toMatch(/pas noté/);
  });

  it('récoltées récemment d’abord, puis par zone', async () => {
    await rendre();
    await ouvrirAutre();
    // Seule la tomate a une récolte récente (ferme du jour : J−7).
    expect(autresIds()[0]).toBe(SERIE.tomate);
    const zones = autres().slice(1).map((b) => /Plein champ|Serre 1|Tunnel 2/.exec(texte(b))?.[0] ?? '');
    expect(zones).toEqual([...zones].sort((a, b) => a.localeCompare(b, 'fr')));
  });

  it('recherche sans accents ni casse, par nom, variété et code de planche', async () => {
    await rendre();
    await ouvrirAutre();
    await chercher('COEUR');
    expect(autresIds()).toEqual([SERIE.tomate]);
    await chercher('depassee');
    expect(autresIds()).toEqual([S.finie]);
    await chercher('a-09');
    expect(autresIds()).toEqual([KIWI]);
    await chercher('t2p07');
    expect(autresIds()).toEqual([SERIE.tomate]);
    await chercher('zzz');
    expect(autresIds()).toEqual([]);
    expect(texte(recolte())).toContain('Aucune culture trouvée');
  });

  it('récolte 10 jours en avance : écrite sur la série et ses planches', async () => {
    await rendre();
    await ouvrirAutre();
    expect(await enRecolteLe(AUJOURDHUI, S.avance)).toBe(false);
    await toucher(carte(S.avance));
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite');
    const [r] = nouveaux();
    expect(r).toMatchObject({ type: 'recolte', serie_id: S.avance, campagne_id: null });
    expect(planchesDe(r)).toEqual([PLANCHE(2)]);
    expect(validerSaisie({ ...r }).ok).toBe(true);
  });

  it('pérenne hors campagne : la récolte s’écrit sur la campagne, sans tâche ni « Culture retirée »', async () => {
    await rendre();
    const taches = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="tache"]')].map((t) => t.dataset.cle);
    await ouvrirAutre();
    await toucher(carte(CAMPAGNE.asperge));
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite');
    expect(nouveaux()[0]).toMatchObject({ serie_id: null, campagne_id: CAMPAGNE.asperge });
    const relue = await journee(AUJOURDHUI);
    expect(relue.taches.filter((t) => t.culture.cibleId === CAMPAGNE.asperge)).toEqual([]);
    expect(relue.historique.find((h) => h.evenement.campagneId === CAMPAGNE.asperge)?.culture?.espece).toBe('Asperge');
    expect(taches().some((c) => c?.startsWith(CAMPAGNE.asperge))).toBe(false);
  });

  it('pérenne sans campagne : la récolte porte ses planches, l’historique la nomme', async () => {
    await rendre();
    await ouvrirAutre();
    await toucher(carte(KIWI));
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite');
    const [r] = nouveaux();
    expect(r).toMatchObject({ type: 'recolte', serie_id: null, campagne_id: null });
    expect(planchesDe(r)).toEqual([PLANCHE(9)]);
    expect(validerSaisie({ ...r }).ok).toBe(true);
    const relue = await journee(AUJOURDHUI);
    const entree = relue.historique.find((h) => h.evenement.id === r?.id);
    expect(entree?.culture?.espece).toBe('Kiwi');
    expect(relue.dernieresRecoltes.get(KIWI)).toMatchObject({ quantite: 5, unite: 'kg' });
  });

  it('pérenne sans campagne : la récolte se retrouve dans l’historique et s’annule', async () => {
    await rendre();
    await ouvrirAutre();
    await toucher(carte(KIWI));
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite');
    const [r] = nouveaux();
    const lignes = (): HTMLElement[] => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="saisie-historique"][data-type="recolte"]')].filter((l) => texte(l).includes('Kiwi'));
    if (conteneur.querySelector('[data-testid="saisie-historique"]') === null) await toucher(bouton('Historique', conteneur));
    await attendre(() => lignes().length === 1, 'la récolte de kiwis est dans l’historique');
    const ligne = lignes()[0];
    if (ligne === undefined) throw new Error('ligne absente');
    expect(texte(ligne)).not.toContain('Culture retirée');
    await toucher(bouton(/^Annuler/, ligne));
    await attendre(() => nouveaux().length === 2, 'annulation écrite');
    const annulation = nouveaux().find((e) => e.id !== r?.id);
    expect(annulation).toMatchObject({ type: 'recolte', serie_id: null, campagne_id: null });
    expect(validerSaisie({ ...annulation }).ok).toBe(true);
    await attendre(() => lignes().length === 0, 'la récolte annulée quitte l’historique');
    expect((await journee(AUJOURDHUI)).dernieresRecoltes.get(KIWI)).toBeUndefined();
  });

  it('semée en pépinière, plantation pas notée : pas listée, même la date passée', async () => {
    const sid = id(0x10c);
    await serie({ sid, variete: 'Restée en pépinière', planches: [15], miseEnPlace: '2026-06-01', debut: '2026-09-01', fin: '2026-10-01', statut: 'prevue' });
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE serie SET parametres = (SELECT parametres FROM serie WHERE id = ?), prevu_semis_pepiniere = ? WHERE id = ?', [SERIE.batavia, '2026-05-01', sid]);
    });
    await evenement(sid, 'realise', '2026-05-01', [PLANCHE(15)], { etape: 'semis_pepiniere', quantiteReelle: null });
    await rendre();
    await ouvrirAutre();
    expect(autresIds()).not.toContain(sid);
    expect(autresIds()).toContain(S.pasNotee);
  });

  it('deux séries de même variété sur la même planche : la date de plantation les distingue', async () => {
    const [a, b] = [id(0x10d), id(0x10e)];
    await serie({ sid: a, variete: 'Jumelle', planches: [16], miseEnPlace: '2026-04-01', debut: '2026-09-01', fin: '2026-10-01', plantee: '2026-04-03' });
    await serie({ sid: b, variete: 'Jumelle bis', planches: [], miseEnPlace: '2026-05-01', debut: '2026-09-01', fin: '2026-10-01', plantee: '2026-05-04' });
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE serie SET variete_id = (SELECT variete_id FROM serie WHERE id = ?) WHERE id = ?', [a, b]);
      await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au) VALUES (?, ?, ?, ?, 10, ?, ?)', [id(0x70e), FERME, PLANCHE(16), b, '2026-05-01', '2026-10-01']);
    });
    await rendre();
    await ouvrirAutre();
    expect(texte(carte(a))).toContain('Plantée le 3 avr.');
    expect(texte(carte(b))).toContain('Plantée le 4 mai');
    expect(texte(carte(SERIE.tomate))).not.toContain('Plantée le');
  });

  it('chaque culture a son dessin, ou celui de sa famille', async () => {
    await rendre();
    await ouvrirAutre();
    expect(carte(SERIE.tomate).querySelector('img')?.getAttribute('src')).toBe('/cultures/tomate.svg');
    expect(autres().every((b) => b.querySelector('img') !== null)).toBe(true);
    // Kiwi sans variété ni famille connue : un dessin quand même.
    expect(carte(KIWI).querySelector('img')?.getAttribute('src')).toMatch(/^\/cultures\//);
  });

  it('arrachage en partie : seules les planches qui restent se récoltent', async () => {
    const sid = id(0x10a);
    await serie({ sid, variete: 'En partie', planches: [11, 12], miseEnPlace: '2026-05-01', debut: '2026-07-01', fin: '2026-08-01', plantee: '2026-05-01' });
    await evenement(sid, 'realise', '2026-07-10', [PLANCHE(11)], { etape: 'arrachage', quantiteReelle: null });
    avant = new Set(evenements().map((e) => e.id));
    await rendre();
    await ouvrir();
    await toucher(element(`[data-cible="${sid}"]`));
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite');
    expect(planchesDe(nouveaux()[0])).toEqual([PLANCHE(12)]);
  });
});

describe('règle 4 : aucune récolte en cours, la liste s’ouvre directement', () => {
  it('pas d’écran sans issue', async () => {
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE serie SET prevu_debut_recolte = ?, prevu_fin_recolte = ? WHERE id IN (?, ?)', ['2026-09-01', '2026-09-30', SERIE.tomate, S.retard]);
      await tx.execute('UPDATE campagne SET debut_recolte_prevu = ?, fin_recolte_prevue = ?', ['2026-09-01', '2026-09-30']);
      await tx.execute('DELETE FROM evenement WHERE type = ?', ['recolte']);
    });
    await rendre();
    await ouvrir();
    await attendre(() => autres().length > 0, 'liste ouverte sans passer par le bouton');
    expect(autresIds()).toContain(S.avance);
    expect(() => champ('Chercher une culture ou une planche', recolte())).not.toThrow();
  });
});

describe('délai avant récolte : la même alerte et le même blocage que dans la liste normale', () => {
  const TOUTE = 'Récolte interdite jusqu’au 17/07 (Bouillie bordelaise, traité le 14/07)';

  it('culture hors de sa période de récolte : alerte, confirmation exigée, avertissement gardé', async () => {
    await traitement([PLANCHE(2)], S.avance);
    await rendre();
    await ouvrirAutre();
    await toucher(carte(S.avance));
    await attendre(() => alerte() === TOUTE, 'alerte');
    await peser();
    await attendre(() => dialogue('Récolter quand même ?') !== undefined, 'confirmation demandée');
    expect(nouveaux()).toHaveLength(0);
    await toucher(bouton('Récolter quand même', dialogueOuEchec('Récolter quand même ?')));
    await attendre(() => nouveaux().length === 1, 'récolte écrite après confirmation');
    expect(nouveaux()[0]?.note).toContain(TOUTE);
  });

  it('planche par planche : la planche non traitée se récolte sans alerte', async () => {
    const sid = id(0x10b);
    await serie({ sid, variete: 'Deux planches', planches: [13, 14], miseEnPlace: '2026-05-01', debut: '2026-08-01', fin: '2026-09-01', plantee: '2026-05-01' });
    await traitement([PLANCHE(13)], sid);
    await rendre();
    await ouvrirAutre();
    await toucher(carte(sid));
    await attendre(() => alerte() === 'Récolte interdite sur A-13 jusqu’au 17/07 (Bouillie bordelaise, traité le 14/07)', 'alerte qui nomme la planche');
    await toucher(champ('A-13', recolte()));
    await attendre(() => alerte() === null, 'plus d’alerte');
    await peser();
    await attendre(() => nouveaux().length === 1, 'récolte écrite sans confirmation');
    expect(planchesDe(nouveaux()[0])).toEqual([PLANCHE(14)]);
    expect(nouveaux()[0]?.note).toBeNull();
  });

  it('pérenne sans campagne : la planche traitée bloque aussi', async () => {
    await traitement([PLANCHE(9)], null);
    await rendre();
    await ouvrirAutre();
    await toucher(carte(KIWI));
    await attendre(() => alerte() === TOUTE, 'alerte');
    await peser();
    await attendre(() => dialogue('Récolter quand même ?') !== undefined, 'confirmation demandée');
    expect(nouveaux()).toHaveLength(0);
  });

  it('même alerte par la liste normale et par « Autre culture »', async () => {
    await traitement([EMPLACEMENT.t2p07], SERIE.tomate);
    await rendre();
    await ouvrir();
    await toucher(element(`[data-testid="choix-recolte"][data-cible="${SERIE.tomate}"]`));
    await attendre(() => alerte() !== null, 'alerte par la liste normale');
    const normale = alerte();
    await toucher(bouton('Retour', recolte()));
    await ouvrirAutre();
    await toucher(carte(SERIE.tomate));
    await attendre(() => alerte() !== null, 'alerte par « Autre culture »');
    expect(alerte()).toBe(normale);
  });
});
