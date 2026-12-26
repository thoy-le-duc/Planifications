// @vitest-environment happy-dom
/**
 * Tests d'acceptation T185 — traiter : la liste suit la date choisie et se cherche
 * (docs/backlog/T185-traiter-au-bon-jour.md). Même ferme que traitement-en-place.test.tsx (T176),
 * au mercredi 15 juillet 2026 : « hier » = 14 juillet, « avant-hier » = 13 juillet.
 *
 * Contrat d'écran posé par ces essais :
 *   - en haut de la liste des cultures, `[data-testid="jour-traitement"]` : boutons « Aujourd’hui »
 *     et « Hier » (aria-pressed), et une date « Autre jour » (champ de date, max = aujourd'hui ;
 *     il peut s'ouvrir par un bouton « Autre jour ») ;
 *   - recherche « Chercher une culture ou une planche » (celle d'« Autre culture ») dans la liste
 *     et au-dessus des cases « Cultures traitées » ;
 *   - dans le formulaire, une culture cochée qui ne vaut plus à la date choisie est dite par
 *     `[data-testid="hors-date"][data-cible]` : son nom, puis « pas encore plantée » ou « déjà arrachée ».
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { validerSaisie, type Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { calculerJournee, lireJournee } from './calculs.ts';
import { lireEnPlace } from './en-place.ts';
import type { ModuleEcranAujourdhui } from './test/contrat.ts';
import { ecrireFermeDuJour, ESPECE, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { lireCulturesEnPlace } from './traitement/donnees.ts';
import { SaisieTraitement } from './traitement/SaisieTraitement.tsx';
import { attendre, bouton, champ, dialogue, dialogueOuEchec, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';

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
  // Le morceau de la saisie, chargé au tap : traduit d'avance, sinon le premier essai court après lui.
  await import('./traitement/index.ts');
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
async function ouvrir(): Promise<HTMLElement> {
  await toucher(bouton(/^Noter une récolte/, conteneur));
  await attendre(() => dialogue('Récolte') !== undefined, 'la récolte s’ouvre');
  return recolte();
}
const autres = (): HTMLElement[] => [...recolte().querySelectorAll<HTMLElement>('[data-testid="choix-culture"]')];
async function ouvrirAutre(): Promise<void> {
  await ouvrir();
  await toucher(bouton(/^Autre culture/, recolte()));
  await attendre(() => autres().length > 0, 'liste « Autre culture »');
}
const HIER = '2026-07-14';
const AVANT_HIER = '2026-07-13';
const DEMAIN = '2026-07-16';
const SOUFRE = id(0x11);
const RECHERCHE = 'Chercher une culture ou une planche';

const aTraiter = async (jour = AUJOURDHUI) => lireCulturesEnPlace(porte, FERME, jour);
const autreCulture = async () => lireEnPlace(porte, FERME, calculerJournee(await lireJournee(porte, FERME, AUJOURDHUI, new Date()), AUJOURDHUI));
const enAutreCulture = async () => (await autreCulture()).map((c) => c.culture.cibleId);

async function arracher(sid: string, le: string, planche: string): Promise<void> {
  await evenement(sid, 'realise', le, [planche], { etape: 'arrachage', quantiteReelle: null });
  await base.execute('UPDATE occupation SET reel_au = ? WHERE serie_id = ? AND emplacement_id = ?', [le, sid, planche]);
}

/** Série en terre depuis mars, arrachée HIER (A-31). */
const ARRACHEE_HIER = id(0x120);
async function arracheeHier(): Promise<void> {
  await serie({ sid: ARRACHEE_HIER, variete: 'Partie hier', planches: [31], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-08-30', plantee: '2026-03-01' });
  await arracher(ARRACHEE_HIER, HIER, PLANCHE(31));
}
/** Série plantée HIER (A-32). */
const PLANTEE_HIER = id(0x121);
const planteeHier = () => serie({ sid: PLANTEE_HIER, variete: 'Mise hier', planches: [32], miseEnPlace: HIER, debut: '2026-09-01', fin: '2026-10-01', plantee: HIER });

const dlg = () => dialogueOuEchec('Traitement');
const cartes = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]')];
const carteDe = (cible: string) => cartes().find((c) => c.dataset.cible === cible);
const vues = () => cartes().map((c) => c.dataset.cible);
function requis<T>(v: T | null | undefined, quoi: string): T {
  if (v === null || v === undefined) throw new Error(`absent : ${quoi}`);
  return v;
}

async function ouvrirTraitement(): Promise<HTMLElement> {
  await rendre();
  await toucher(bouton('Traitement', conteneur));
  await attendre(() => dialogue('Traitement')?.querySelector('[data-testid="choix-traitement"]') != null, 'cultures à traiter');
  return dlg();
}

/** La saisie seule, sur une porte donnée (lectures retenues ou espionnées). */
async function saisieSeule(p: PorteDonnees = porte): Promise<void> {
  await act(async () => {
    racine.render(<SaisieTraitement porte={p} fermeId={FERME} aujourdhui={AUJOURDHUI} surFermer={() => undefined} />);
    await Promise.resolve();
  });
  await attendre(() => cartes().length > 0, 'la liste');
}

const zoneJour = (): HTMLElement => requis(dlg().querySelector<HTMLElement>('[data-testid="jour-traitement"]'), 'le choix du jour du traitement');

async function autreJour(jour: string): Promise<HTMLInputElement> {
  if (zoneJour().querySelector('input[type="date"]') === null) await toucher(bouton('Autre jour', zoneJour()));
  const c = champ('Autre jour', zoneJour());
  await remplir(c, jour);
  return c;
}

/** Attend que la liste dise ce qu'elle doit dire au jour choisi. */
const listeAvec = (presentes: readonly string[], absentes: readonly string[] = []) =>
  attendre(() => presentes.every((c) => carteDe(c) !== undefined) && absentes.every((c) => carteDe(c) === undefined), `liste du jour : avec ${presentes.join(', ')} ; sans ${absentes.join(', ')}`);

async function choisir(cible: string): Promise<void> {
  await toucher(requis(carteDe(cible), `carte ${cible}`));
  await attendre(() => dlg().querySelector('select') !== null, 'formulaire');
}

async function remplirChamps(produitChoisi = BOUILLIE): Promise<void> {
  await remplir(liste('Produit', dlg()), produitChoisi);
  for (const c of dlg().querySelectorAll<HTMLInputElement>('input')) {
    const nom = c.labels?.[0]?.textContent ?? '';
    if (nom.startsWith('Surface traitée') && (c.value === '' || c.value === '0')) await remplir(c, '24');
  }
  await remplir(champ('Dose', dlg()), '2');
  await remplir(champ('Cible', dlg()), 'mildiou');
}

async function enregistrer(attendus: number): Promise<void> {
  await toucher(bouton('Enregistrer', dlg()));
  await attendre(() => nouveaux().filter((e) => e.type === 'traitement').length === attendus, `${String(attendus)} traitement(s) écrit(s)`);
}

interface Ecrit {
  readonly date: string;
  readonly serie_id: string | null;
  readonly campagne_id: string | null;
  readonly emplacement_ids: string;
  readonly detail: string;
}
const ecrits = () =>
  nouveaux()
    .filter((e) => e.type === 'traitement')
    .map((e) => e as unknown as Ecrit)
    .map((e) => ({ date: e.date, serie: e.serie_id, planches: JSON.parse(e.emplacement_ids) as string[], autorisee: (JSON.parse(e.detail) as { recolteAutoriseeLe: string }).recolteAutoriseeLe }))
    .sort((a, b) => String(a.serie).localeCompare(String(b.serie)) || a.autorisee.localeCompare(b.autorisee));

const casesCultures = (): HTMLInputElement[] => {
  const f = [...dlg().querySelectorAll('fieldset')].find((x) => texte(x.querySelector('legend')) === 'Cultures traitées');
  return [...requis(f, 'les cases « Cultures traitées »').querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
};
const caseDe = (nom: string) => casesCultures().find((c) => c.getAttribute('aria-label') === nom);
const horsDate = (cible: string) => dlg().querySelector(`[data-testid="hors-date"][data-cible="${cible}"]`);

describe('règle 1 : le jour se choisit en haut de la liste', () => {
  it('par défaut « Aujourd’hui », au-dessus des cartes : aucun geste de plus pour le cas courant', async () => {
    await ouvrirTraitement();
    expect(bouton('Aujourd’hui', zoneJour()).getAttribute('aria-pressed')).toBe('true');
    expect(bouton('Hier', zoneJour()).getAttribute('aria-pressed')).toBe('false');
    expect(zoneJour().compareDocumentPosition(requis(cartes()[0], 'une carte')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await choisir(S.finie);
    expect(champ('Date', dlg()).value).toBe(AUJOURDHUI);
  });

  it('arrachée hier : absente aujourd’hui et hier sans « aujourd’hui », présente avant-hier ; le formulaire prend le jour choisi', async () => {
    await arracheeHier();
    await ouvrirTraitement();
    expect(vues()).not.toContain(ARRACHEE_HIER);
    await toucher(bouton('Hier', zoneJour()));
    // Arrachée le jour choisi : gardée (traitée le matin), mais ce n'est pas « aujourd'hui ».
    await listeAvec([ARRACHEE_HIER]);
    expect(bouton('Hier', zoneJour()).getAttribute('aria-pressed')).toBe('true');
    expect(texte(carteDe(ARRACHEE_HIER))).toContain('rrachée');
    expect(texte(carteDe(ARRACHEE_HIER))).not.toContain('aujourd’hui');
    await autreJour(AVANT_HIER);
    await listeAvec([ARRACHEE_HIER]);
    expect(texte(carteDe(ARRACHEE_HIER))).not.toContain('rrachée');
    await choisir(ARRACHEE_HIER);
    expect(champ('Date', dlg()).value).toBe(AVANT_HIER);
    await remplirChamps();
    await enregistrer(1);
    expect(ecrits()).toEqual([{ date: AVANT_HIER, serie: ARRACHEE_HIER, planches: [PLANCHE(31)], autorisee: '2026-07-16' }]);
    expect(validerSaisie({ ...nouveaux()[0] }).ok).toBe(true);
  });

  it('plantée hier : absente avant-hier ; arrachage noté au seul journal (avant T157) : la culture est là la veille', async () => {
    await planteeHier();
    await evenement(S.finie, 'realise', HIER, [PLANCHE(3)], { etape: 'arrachage', quantiteReelle: null });
    await ouvrirTraitement();
    expect(vues()).toContain(PLANTEE_HIER);
    expect(vues()).not.toContain(S.finie);
    await autreJour(AVANT_HIER);
    await listeAvec([S.finie], [PLANTEE_HIER]);
  });

  it('pérennes aussi : des kiwis arrachés en février se choisissent à une date de janvier', async () => {
    await ouvrirTraitement();
    expect(vues()).not.toContain(KIWI_ARRACHE);
    await autreJour('2026-01-15');
    await listeAvec([KIWI_ARRACHE, KIWI]);
    await choisir(KIWI_ARRACHE);
    await remplirChamps();
    await enregistrer(1);
    expect(ecrits()).toEqual([{ date: '2026-01-15', serie: null, planches: [PLANCHE(10)], autorisee: '2026-01-18' }]);
  });

  it('jamais de date future, ni de date vide : le champ est borné et le traitement reste daté d’au plus aujourd’hui', async () => {
    await ouvrirTraitement();
    const c = await autreJour(DEMAIN);
    expect(c.max).toBe(AUJOURDHUI);
    await autreJour('');
    await listeAvec([S.finie]);
    await choisir(S.finie);
    expect(champ('Date', dlg()).value).toBe(AUJOURDHUI);
    expect(champ('Date', dlg()).max).toBe(AUJOURDHUI);
  });

  it('la seconde lecture d’un jour quitté ne remplace pas la liste du jour choisi', async () => {
    let lacher: () => void = () => undefined;
    const retenue = new Promise<void>((fini) => {
      lacher = fini;
    });
    let premiere = true;
    const lente: PorteDonnees = {
      ...porte,
      lire: async <T,>(sql: string, p?: readonly unknown[]) => {
        if (sql.includes('FROM evenement') && premiere) {
          premiere = false;
          await retenue;
        }
        return porte.lire<T>(sql, p);
      },
    };
    await arracheeHier();
    await saisieSeule(lente);
    await autreJour(AVANT_HIER);
    await listeAvec([ARRACHEE_HIER, S.finie]);
    lacher();
    for (let k = 0; k < 20; k++) await attendre(() => true, '');
    await listeAvec([ARRACHEE_HIER, S.finie]);
  });

  it('jamais tout le journal ni une autre ferme : chaque lecture est bornée, à tout jour choisi', async () => {
    const lues: string[] = [];
    const espion: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => { lues.push(sql); return porte.lire<T>(sql, p); } };
    await saisieSeule(espion);
    await autreJour(AVANT_HIER);
    await toucher(bouton('Hier', zoneJour()));
    await listeAvec([S.finie]);
    for (const sql of lues) {
      expect(sql).toContain('ferme_id');
      if (sql.includes('FROM evenement')) expect(sql).toMatch(/serie_id IN|remplace_evenement_id|WHERE id IN/);
    }
  });
});

describe('règle 1 : changer le jour dans le formulaire', () => {
  it('les cultures encore valables restent cochées, avec ce qui était tapé ; « pas encore plantée » est dit, et rien n’est écrit pour elle', async () => {
    await planteeHier();
    await ouvrirTraitement();
    await choisir(S.finie);
    await toucher(requis(caseDe('Batavia Mise hier'), 'case de la plantée hier'));
    await remplirChamps();
    await remplir(champ('Date', dlg()), AVANT_HIER);
    await attendre(() => horsDate(PLANTEE_HIER) !== null, 'la culture pas encore plantée est dite');
    expect(texte(horsDate(PLANTEE_HIER))).toContain('Batavia Mise hier');
    expect(texte(horsDate(PLANTEE_HIER))).toMatch(/pas encore plantée/i);
    expect(liste('Produit', dlg()).value).toBe(BOUILLIE);
    expect(champ('Dose', dlg()).value).toBe('2');
    expect(champ('Cible', dlg()).value).toBe('mildiou');
    await enregistrer(1);
    expect(ecrits()).toEqual([{ date: AVANT_HIER, serie: S.finie, planches: [PLANCHE(3)], autorisee: '2026-07-16' }]);
  });

  it('« déjà arrachée » est dit ; revenir au jour d’avant la rend, cochée, sans avis', async () => {
    await arracheeHier();
    await ouvrirTraitement();
    await autreJour(AVANT_HIER);
    await listeAvec([ARRACHEE_HIER]);
    await choisir(S.finie);
    await toucher(requis(caseDe('Batavia Partie hier'), 'case de l’arrachée hier'));
    await remplir(champ('Date', dlg()), AUJOURDHUI);
    await attendre(() => horsDate(ARRACHEE_HIER) !== null, 'la culture arrachée est dite');
    expect(texte(horsDate(ARRACHEE_HIER))).toContain('Batavia Partie hier');
    expect(texte(horsDate(ARRACHEE_HIER))).toMatch(/déjà arrachée/i);
    await remplir(champ('Date', dlg()), AVANT_HIER);
    await attendre(() => caseDe('Batavia Partie hier')?.checked === true && horsDate(ARRACHEE_HIER) === null, 'la culture revient cochée');
  });

  it('la seule culture choisie ne vaut plus : c’est dit et rien ne s’enregistre', async () => {
    await planteeHier();
    await ouvrirTraitement();
    await choisir(PLANTEE_HIER);
    await remplirChamps();
    await remplir(champ('Date', dlg()), AVANT_HIER);
    await attendre(() => horsDate(PLANTEE_HIER) !== null, 'dit');
    await toucher(bouton('Enregistrer', dlg()));
    for (let k = 0; k < 20; k++) await attendre(() => true, '');
    expect(ecrits()).toEqual([]);
  });

  it('reculer la date dans le formulaire fait apparaître, à cocher, ce qui était arraché depuis', async () => {
    await arracheeHier();
    await ouvrirTraitement();
    await choisir(S.finie);
    expect(caseDe('Batavia Partie hier')).toBeUndefined();
    await remplir(champ('Date', dlg()), AVANT_HIER);
    await attendre(() => caseDe('Batavia Partie hier') !== undefined, 'la culture arrachée hier');
    expect(caseDe('Batavia Partie hier')?.checked).toBe(false);
  });
});

describe('registre : plusieurs produits, plusieurs cultures, le délai part de la date choisie', () => {
  it('deux cultures, deux passages de produits différents, avant-hier puis hier ; puis annulation', async () => {
    await inserer('produit_phyto', { id: SOUFRE, ferme_id: FERME, nom_commercial: 'Soufre', numero_amm: null, substance_active: 'soufre', delai_avant_recolte_jours: 14, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
    await arracheeHier();
    await ouvrirTraitement();
    await autreJour(AVANT_HIER);
    await listeAvec([ARRACHEE_HIER]);
    await choisir(ARRACHEE_HIER);
    await toucher(requis(caseDe('Batavia Fin dépassée'), 'case de la fin dépassée'));
    await remplirChamps(BOUILLIE);
    await enregistrer(2);
    expect(ecrits()).toEqual([
      { date: AVANT_HIER, serie: S.finie, planches: [PLANCHE(3)], autorisee: '2026-07-16' },
      { date: AVANT_HIER, serie: ARRACHEE_HIER, planches: [PLANCHE(31)], autorisee: '2026-07-16' },
    ]);
    await toucher(bouton('Fermer', dlg()));
    await toucher(bouton('Traitement', conteneur));
    await attendre(() => dialogue('Traitement')?.querySelector('[data-testid="choix-traitement"]') != null, 'de nouveau la liste');
    // Une saisie nouvelle repart d'aujourd'hui.
    expect(bouton('Aujourd’hui', zoneJour()).getAttribute('aria-pressed')).toBe('true');
    await toucher(bouton('Hier', zoneJour()));
    await listeAvec([S.finie]);
    await choisir(S.finie);
    await remplirChamps(SOUFRE);
    await enregistrer(3);
    expect(ecrits()).toContainEqual({ date: HIER, serie: S.finie, planches: [PLANCHE(3)], autorisee: '2026-07-28' });
    await toucher(bouton('Annuler ce traitement', dlg()));
    // Les seuls traitements : `arracheeHier()` ajoute aussi au journal une plantation et un arrachage.
    const passages = () => base.lireDirect<{ id: string; date: string; remplace_sorte: string | null; remplace_evenement_id: string | null; detail: string }>("SELECT * FROM evenement WHERE type = 'traitement' ORDER BY horodatage, id").filter((e) => !avant.has(e.id));
    await attendre(() => passages().length === 4, 'annulation écrite');
    const auSoufre = passages().filter((e) => (JSON.parse(e.detail) as { produitPhytoId: string }).produitPhytoId === SOUFRE && e.remplace_sorte === null);
    expect(auSoufre).toHaveLength(1);
    expect(passages()[3]).toMatchObject({ date: HIER, remplace_sorte: 'annulation', remplace_evenement_id: auSoufre[0]?.id });
  });
});

describe('règle 2 : la recherche d’« Autre culture », dans la liste des traitements', () => {
  it('par nom ou par planche, sans accents ni casse, avec ou sans tiret ; « Aucune culture trouvée. »', async () => {
    await ouvrirTraitement();
    const toutes = vues();
    const c = champ(RECHERCHE, dlg());
    await remplir(c, 'FIN DEPASSEE');
    await listeAvec([S.finie]);
    expect(vues()).toEqual([S.finie]);
    await remplir(c, 'a03');
    expect(vues()).toEqual([S.finie]);
    await remplir(c, 'batavia a-02');
    expect(vues()).toEqual([S.avance]);
    await remplir(c, 'kïwi');
    expect(vues()).toEqual([KIWI]);
    await remplir(c, 'zzz');
    expect(vues()).toEqual([]);
    expect(texte(dlg())).toContain('Aucune culture trouvée.');
    await remplir(c, '');
    expect(vues()).toEqual(toutes);
  });

  it('la recherche reste après un changement de jour, et cherche dans la liste de ce jour', async () => {
    await arracheeHier();
    await ouvrirTraitement();
    await remplir(champ(RECHERCHE, dlg()), 'partie hier');
    expect(vues()).toEqual([]);
    await autreJour(AVANT_HIER);
    await listeAvec([ARRACHEE_HIER]);
    expect(vues()).toEqual([ARRACHEE_HIER]);
    expect(champ(RECHERCHE, dlg()).value).toBe('partie hier');
  });

  it('au-delà des 40 premières cartes dessinées, la recherche trouve quand même', async () => {
    for (let n = 0; n < 45; n++) await serie({ sid: id(0x130 + n), variete: `Lot ${String(n + 10)}`, planches: [40 + n], miseEnPlace: '2026-05-01', debut: '2026-07-01', fin: '2026-09-01', plantee: '2026-05-01' });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    await saisieSeule();
    expect(vues()).not.toContain(id(0x130 + 44));
    await remplir(champ(RECHERCHE, conteneur), 'a-84');
    expect(vues()).toEqual([id(0x130 + 44)]);
  });

  it('une carte touchée en attente de ses planches reste affichée pendant qu’on cherche', async () => {
    let lacher: () => void = () => undefined;
    const retenue = new Promise<void>((fini) => {
      lacher = fini;
    });
    const lente: PorteDonnees = { ...porte, lire: async <T,>(sql: string, p?: readonly unknown[]) => { if (sql.includes('FROM evenement')) await retenue; return porte.lire<T>(sql, p); } };
    await saisieSeule(lente);
    await toucher(requis(carteDe(SERIE.tomate), 'tomate'));
    await remplir(champ(RECHERCHE, conteneur), 'fin depassee');
    expect(carteDe(SERIE.tomate)?.getAttribute('aria-busy')).toBe('true');
    lacher();
    await attendre(() => conteneur.querySelector('select') !== null, 'le formulaire de la culture choisie');
  });

  it('dans « Cultures traitées » : les cases cochées restent, et restent dans le lot', async () => {
    await ouvrirTraitement();
    await choisir(S.finie);
    await toucher(requis(caseDe('Batavia En avance'), 'case En avance'));
    await remplir(champ(RECHERCHE, dlg()), 'en retard');
    expect(casesCultures().map((c) => c.getAttribute('aria-label')).sort()).toEqual(['Batavia En avance', 'Batavia En retard', 'Batavia Fin dépassée']);
    expect(caseDe('Batavia En avance')?.checked).toBe(true);
    expect(caseDe('Batavia Fin dépassée')?.checked).toBe(true);
    expect(caseDe('Batavia En retard')?.checked).toBe(false);
    await remplirChamps();
    await enregistrer(2);
    expect(ecrits().map((e) => e.serie)).toEqual([S.avance, S.finie]);
  });

  it('une planche arrivée après l’affichage finit par se voir sur la carte', async () => {
    const DEUX = id(0x119);
    await serie({ sid: DEUX, variete: 'Deux fins', planches: [13, 14], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-08-01', plantee: '2026-03-01' });
    await base.execute('UPDATE occupation SET prevu_au = ? WHERE serie_id = ? AND emplacement_id = ?', ['2026-06-07', DEUX, PLANCHE(13)]);
    await saisieSeule();
    await attendre(() => carteDe(S.finie) !== undefined, 'la seconde lecture est arrivée');
    // Au plus tard quand la liste se redessine à la demande : elle cherche la planche et la montre.
    await remplir(champ(RECHERCHE, conteneur), 'A-13');
    expect(texte(carteDe(DEUX))).toContain('A-13 · A-14');
    await remplir(champ(RECHERCHE, conteneur), '');
    expect(texte(carteDe(DEUX))).toContain('A-13 · A-14');
  });
});

describe('règle 3 : série à la fin passée dont aucune planche n’est lue', () => {
  const SANS = id(0x122);
  const sansOccupation = (fin = '2026-06-07', sid = SANS) => serie({ sid, variete: 'Sans place', planches: [], miseEnPlace: '2025-03-01', debut: '2025-05-01', fin, plantee: '2025-03-01' });

  it('sans occupation : proposée avec sa fin, et le traitement s’enregistre sur la culture', async () => {
    await sansOccupation();
    expect(await enAutreCulture()).toContain(SANS);
    const c = (await aTraiter()).find((x) => x.cibleId === SANS);
    expect(c?.emplacements).toEqual([]);
    expect(c?.mention).toBe('Fin prévue le 7 juin');
    await ouvrirTraitement();
    await listeAvec([SANS]);
    await choisir(SANS);
    await remplirChamps();
    await enregistrer(1);
    expect(ecrits()).toEqual([{ date: AUJOURDHUI, serie: SANS, planches: [], autorisee: '2026-07-18' }]);
    expect(validerSaisie({ ...nouveaux()[0] }).ok).toBe(true);
  });

  it('planche désactivée : proposée sans planche aujourd’hui ; à une date où la planche existait, avec elle', async () => {
    await base.execute('UPDATE emplacement SET actif_au = ? WHERE id = ?', ['2026-07-01', PLANCHE(3)]);
    expect(await enAutreCulture()).toContain(S.finie);
    expect((await aTraiter()).find((c) => c.cibleId === S.finie)?.emplacements).toEqual([]);
    expect((await aTraiter('2026-06-15')).find((c) => c.cibleId === S.finie)?.emplacements.map((e) => e.id)).toEqual([PLANCHE(3)]);
  });

  it('arrachée, abandonnée, supprimée ou finie depuis plus de 365 jours : toujours absente', async () => {
    const commun = { planches: [], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-06-07', plantee: '2026-03-01' };
    await serie({ ...commun, sid: id(0x123), variete: 'Arrachée sans place', arrachee: '2026-07-01' });
    await serie({ ...commun, sid: id(0x124), variete: 'Abandonnée sans place', statut: 'abandonnee' });
    await serie({ ...commun, sid: id(0x125), variete: 'Supprimée sans place', supprimee: true });
    await sansOccupation('2025-07-14', id(0x126));
    await sansOccupation();
    const vus = (await aTraiter()).map((c) => c.cibleId);
    expect(vus).toContain(SANS);
    for (const n of [0x123, 0x124, 0x125, 0x126]) expect(vus).not.toContain(id(n));
  });
});

describe('règle 4 : « Autre culture » à la récolte applique la même limite de 365 jours', () => {
  const VIEILLE_365 = id(0x113);
  const VIEILLE_366 = id(0x117);
  async function vieilles(): Promise<void> {
    const commun = { miseEnPlace: '2025-03-01', debut: '2025-05-01', plantee: '2025-03-01' };
    await serie({ ...commun, sid: VIEILLE_365, variete: 'Vieille un an', planches: [21], fin: '2025-07-15' });
    await serie({ ...commun, sid: VIEILLE_366, variete: 'Vieille oubliée', planches: [22], fin: '2025-07-14' });
  }

  it('365 jours : dans les deux listes ; 366 : dans aucune', async () => {
    await vieilles();
    const autres_ = await enAutreCulture();
    const traiter = (await aTraiter()).map((c) => c.cibleId);
    for (const l of [autres_, traiter]) {
      expect(l).toContain(VIEILLE_365);
      expect(l).not.toContain(VIEILLE_366);
    }
    expect(autres_).toContain(KIWI);
  });

  it('la liste le dit, même quand la recherche ne trouve rien', async () => {
    await vieilles();
    await rendre();
    await ouvrirAutre();
    await attendre(() => recolte().querySelector('[data-testid="finies-anciennes"]') !== null, 'la phrase');
    expect(texte(recolte().querySelector('[data-testid="finies-anciennes"]'))).toBe('1 culture finie depuis plus d’un an : notez son arrachage dans Planches.');
    await remplir(champ(RECHERCHE, recolte()), 'vieille oubliee');
    expect(autres()).toEqual([]);
    expect(recolte().querySelector('[data-testid="finies-anciennes"]')).not.toBeNull();
  });

  it('à une date de traitement plus ancienne, la limite se compte depuis cette date', async () => {
    await vieilles();
    await ouvrirTraitement();
    expect(vues()).not.toContain(VIEILLE_366);
    await toucher(bouton('Hier', zoneJour()));
    await listeAvec([VIEILLE_366, VIEILLE_365]);
  });
});

describe('isolement : une autre ferme ne paraît dans aucune liste, à aucun jour, ni à la recherche', () => {
  const AUTRE = '0192f0c1-6161-7000-8000-00000000f0f0';
  const [SERIE_AUTRE, SANS_AUTRE, PLANCHE_AUTRE] = [id(0x7e1), id(0x7e2), id(0x7e3)];
  async function autreFerme(): Promise<void> {
    const copier = async (table: string, source: string, champs: Record<string, string | number | null>) => {
      const [modele] = base.lireDirect<Record<string, string | number | null>>(`SELECT * FROM ${table} WHERE id = ?`, [source]);
      await inserer(table, { ...requis(modele, table), ...champs });
    };
    await copier('emplacement', PLANCHE(3), { id: PLANCHE_AUTRE, ferme_id: AUTRE, code: 'Z-99' });
    for (const sid of [SERIE_AUTRE, SANS_AUTRE]) await copier('serie', S.finie, { id: sid, ferme_id: AUTRE });
    await copier('serie', S.finie, { id: id(0x7e4), ferme_id: AUTRE, prevu_fin_recolte: '2025-01-01' });
    await inserer('occupation', { id: id(0x7e5), ferme_id: AUTRE, emplacement_id: PLANCHE_AUTRE, serie_id: SERIE_AUTRE, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: '2026-03-01', prevu_au: '2026-06-07', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });
  }

  it('traitements (aujourd’hui et avant-hier) et « Autre culture »', async () => {
    await autreFerme();
    for (const jour of [AUJOURDHUI, AVANT_HIER]) for (const c of await aTraiter(jour)) expect([SERIE_AUTRE, SANS_AUTRE, id(0x7e4)]).not.toContain(c.cibleId);
    for (const c of await enAutreCulture()) expect([SERIE_AUTRE, SANS_AUTRE, id(0x7e4)]).not.toContain(c);
    await ouvrirTraitement();
    await autreJour(AVANT_HIER);
    await remplir(champ(RECHERCHE, dlg()), 'z-99');
    expect(vues()).toEqual([]);
    expect(dlg().querySelector('[data-testid="finies-anciennes"]')).toBeNull();
  });
});
