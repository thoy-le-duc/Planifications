// @vitest-environment happy-dom
/**
 * Tests d'acceptation T176 — traiter : toute culture en place se choisit, même après sa fin prévue
 * (docs/backlog/T176-traiter-toute-culture-en-place.md). Même ferme que autre-culture.test.tsx
 * (T161), au 15 juillet 2026. S.finie : fin prévue le 7 juin, arrachage pas noté.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import { validerSaisie, type Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { repondre } from '../dicter/repondre.ts';
import { calculerJournee, lireJournee } from './calculs.ts';
import { lireEnPlace } from './en-place.ts';
import type { ModuleEcranAujourdhui } from './test/contrat.ts';
import { CAMPAGNE, ecrireFermeDuJour, ESPECE, FERME, PLANTATION, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { ecrireTraitement, lireCulturesEnPlace, lireFiniesAnciennes } from './traitement/donnees.ts';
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
const autres = (): HTMLElement[] => [...recolte().querySelectorAll<HTMLElement>('[data-testid="choix-culture"]')];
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
const alerte = (): string | null => {
  const a = recolte().querySelector('[data-testid="alerte-dar"]');
  return a === null ? null : texte(a);
};
async function peser(): Promise<void> {
  await toucher(bouton('5', recolte()));
  await toucher(bouton(/^Valider/, recolte()));
}


const aTraiter = async (jour = AUJOURDHUI) => lireCulturesEnPlace(porte, FERME, jour);
const idsATraiter = async (jour = AUJOURDHUI) => (await aTraiter(jour)).map((c) => c.cibleId);
const culture = async (sid: string, jour = AUJOURDHUI) => (await aTraiter(jour)).find((c) => c.cibleId === sid);
const planchesATraiter = async (sid: string) => (await culture(sid))?.emplacements.map((e) => e.id);
const autreCulture = async () => lireEnPlace(porte, FERME, calculerJournee(await lireJournee(porte, FERME, AUJOURDHUI, new Date()), AUJOURDHUI));
const enAutreCulture = async () => (await autreCulture()).map((c) => c.culture.cibleId);

/** Une série de plus sur une planche déjà là. */
async function voisine(sid: string, planche: string, fin: string): Promise<void> {
  await base.writeTransaction(async (tx) => {
    const [modele] = base.lireDirect<Record<string, string | number | null>>('SELECT * FROM serie WHERE id = ?', [S.finie]);
    const copie = { ...modele, id: sid, prevu_mise_en_place: '2026-06-10', prevu_debut_recolte: '2026-07-01', prevu_fin_recolte: fin };
    await tx.execute(`INSERT INTO serie (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
    await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au) VALUES (?, ?, ?, ?, 10, ?, ?)', [id(0x7f0), FERME, planche, sid, '2026-06-10', fin]);
  });
}

describe('règle 1 : encore en terre, donc à traiter', () => {
  it('fin prévue le 7 juin, arrachage pas noté : proposée le 15 juillet, avec sa fin et sa planche', async () => {
    const c = await culture(S.finie);
    expect(c?.mention).toBe('Fin prévue le 7 juin');
    expect(c?.emplacements.map((e) => e.id)).toEqual([PLANCHE(3)]);
    expect(c?.cible).toEqual({ sorte: 'serie', serieId: S.finie });
  });

  it('arrachée le 1er juillet, abandonnée ou supprimée : absente', async () => {
    const vus = await idsATraiter();
    for (const c of [S.arrachee, S.abandonnee, S.supprimee, KIWI_ARRACHE]) expect(vus).not.toContain(c);
  });

  it('fin dépassée puis arrachage noté : elle quitte la liste', async () => {
    await evenement(S.finie, 'realise', '2026-07-01', [PLANCHE(3)], { etape: 'arrachage', quantiteReelle: null });
    await base.execute('UPDATE occupation SET reel_au = ? WHERE serie_id = ?', ['2026-07-01', S.finie]);
    expect(await idsATraiter()).not.toContain(S.finie);
  });

  // Une pérenne dont la campagne est d'une autre année se traite sous sa plantation (T143b) : on compare les planches.
  it('tout ce que propose « Autre culture » se traite, planche par planche', async () => {
    const traitables = await aTraiter();
    const planches = new Set(traitables.flatMap((c) => c.emplacements.map((e) => e.id)));
    for (const { culture: c } of await autreCulture()) for (const e of c.emplacements) expect(planches, `${c.espece} ${e.code}`).toContain(e.id);
    expect(new Set(traitables.map((c) => c.cibleId)).size).toBe(traitables.length);
  });

  it('en pépinière, date de plantation passée et planche encore réservée : toujours là (on traite les plants)', async () => {
    const sid = id(0x10c);
    await serie({ sid, variete: 'Restée en pépinière', planches: [15], miseEnPlace: '2026-06-01', debut: '2026-09-01', fin: '2026-10-01', statut: 'prevue' });
    await evenement(sid, 'realise', '2026-05-01', [PLANCHE(15)], { etape: 'semis_pepiniere', quantiteReelle: null });
    expect(await idsATraiter()).toContain(sid);
  });

  it('en pépinière et toute sa période passée : absente, comme à la récolte', async () => {
    const sid = id(0x10d);
    await serie({ sid, variete: 'Jamais sortie', planches: [16], miseEnPlace: '2026-04-01', debut: '2026-05-01', fin: '2026-06-01', statut: 'prevue' });
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE serie SET parametres = (SELECT parametres FROM serie WHERE id = ?), prevu_semis_pepiniere = ? WHERE id = ?', [SERIE.batavia, '2026-03-01', sid]);
    });
    await evenement(sid, 'realise', '2026-03-01', [PLANCHE(16)], { etape: 'semis_pepiniere', quantiteReelle: null });
    expect(await enAutreCulture()).not.toContain(sid);
    expect(await idsATraiter()).not.toContain(sid);
  });

  it('arrachage en partie, fin dépassée : seule la planche qui reste', async () => {
    const sid = id(0x10a);
    await serie({ sid, variete: 'En partie', planches: [11, 12], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-06-07', plantee: '2026-03-01' });
    await evenement(sid, 'realise', '2026-06-01', [PLANCHE(11)], { etape: 'arrachage', quantiteReelle: null });
    await base.execute('UPDATE occupation SET reel_au = ? WHERE serie_id = ? AND emplacement_id = ?', ['2026-06-01', sid, PLANCHE(11)]);
    expect(await planchesATraiter(sid)).toEqual([PLANCHE(12)]);
  });

  it('une planche dans sa période, l’autre dépassée : les deux', async () => {
    const sid = id(0x10b);
    await serie({ sid, variete: 'Deux fins', planches: [13, 14], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-08-01', plantee: '2026-03-01' });
    await base.execute('UPDATE occupation SET prevu_au = ? WHERE serie_id = ? AND emplacement_id = ?', ['2026-06-07', sid, PLANCHE(13)]);
    expect(await planchesATraiter(sid)).toEqual([PLANCHE(13), PLANCHE(14)]);
    expect((await culture(sid))?.mention).toBeNull();
  });

  it('pérennes : avec campagne (même finie) ou sans, comme à la récolte', async () => {
    await base.execute('UPDATE campagne SET fin_recolte_prevue = ? WHERE id = ?', ['2026-06-07', CAMPAGNE.fraise]);
    const vus = await idsATraiter();
    for (const c of [CAMPAGNE.fraise, KIWI]) expect(vus).toContain(c);
  });

  it('jamais tout le journal : il n’est lu que pour les séries à la fin dépassée', async () => {
    const lues: string[] = [];
    const espion: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => { lues.push(sql); return porte.lire<T>(sql, p); } };
    await lireCulturesEnPlace(espion, FERME, AUJOURDHUI);
    for (const sql of lues.filter((s) => s.includes('FROM evenement'))) expect(sql).toMatch(/serie_id IN|remplace_evenement_id/);
    lues.length = 0;
    await lireCulturesEnPlace(espion, FERME, '2026-03-02');
    expect(lues.filter((s) => s.includes('FROM evenement'))).toEqual([]);
  });
});

async function ouvrirTraitement(): Promise<HTMLElement> {
  await rendre();
  await toucher(bouton('Traitement', conteneur));
  await attendre(() => dialogue('Traitement')?.querySelector('[data-testid="choix-traitement"]') != null, 'cultures à traiter');
  return dialogueOuEchec('Traitement');
}
const choix = (d: HTMLElement, cible: string): HTMLElement => {
  const b = d.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${cible}"]`);
  if (b === null) throw new Error(`culture absente des traitements : ${cible}`);
  return b;
};
const evenementsTraitement = () => base.lireDirect<Record<string, string | null>>("SELECT type, date, source, serie_id, campagne_id, emplacement_ids, note, detail FROM evenement WHERE type = 'traitement' ORDER BY horodatage, id");

async function traiterLaCultureFinie(): Promise<void> {
  const d = await ouvrirTraitement();
  await toucher(choix(d, S.finie));
  await attendre(() => dialogueOuEchec('Traitement').querySelector('select') !== null, 'formulaire');
  const f = dialogueOuEchec('Traitement');
  await remplir(liste('Produit', f), BOUILLIE);
  await remplir(champ('Dose', f), '2');
  await remplir(champ('Cible', f), 'mildiou');
  await toucher(bouton('Enregistrer', f));
  await attendre(() => nouveaux().length === 1, 'traitement écrit');
}

describe('la saisie', () => {
  it('la carte dit « Fin prévue le 7 juin » et montre le dessin de la culture', async () => {
    const d = await ouvrirTraitement();
    expect(texte(choix(d, S.finie))).toContain('Fin prévue le 7 juin');
    expect(texte(choix(d, SERIE.tomate))).not.toContain('Fin prévue');
    expect(choix(d, SERIE.tomate).querySelector('img')?.getAttribute('src')).toBe('/cultures/tomate.svg');
  });

  it('le registre reçoit exactement ce qu’écrit une saisie normale : culture, planche, date, délai', async () => {
    await traiterLaCultureFinie();
    const [ecrit] = evenementsTraitement();
    expect(validerSaisie({ ...nouveaux()[0] }).ok).toBe(true);
    await base.execute('DELETE FROM evenement WHERE id = ?', [nouveaux()[0]?.id ?? '']);
    await ecrireTraitement(porte, {
      culture: { sorte: 'serie', serieId: S.finie as Id<'Serie'> }, emplacementIds: [PLANCHE(3)], date: AUJOURDHUI,
      produit: { id: BOUILLIE, nomCommercial: 'Bouillie bordelaise', delaiAvantRecolteJours: 3, doseMaximale: null },
      dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 24, cible: 'mildiou', operateur: '',
    });
    expect(ecrit).toEqual(evenementsTraitement()[0]);
    expect(ecrit).toMatchObject({ date: AUJOURDHUI, serie_id: S.finie, campagne_id: null });
    expect(JSON.parse(ecrit?.detail ?? '{}')).toMatchObject({ recolteAutoriseeLe: '2026-07-18' });
  });

  const INTERDITE = 'Récolte interdite jusqu’au 18/07 (Bouillie bordelaise, traité le 15/07)';

  it('la récolte est ensuite bloquée par « Autre culture »', async () => {
    await traiterLaCultureFinie();
    await toucher(bouton('Fermer', dialogueOuEchec('Traitement')));
    await ouvrirAutre();
    await toucher(carte(S.finie));
    await attendre(() => alerte() === INTERDITE, 'alerte');
    await peser();
    await attendre(() => dialogue('Récolter quand même ?') !== undefined, 'confirmation demandée');
    expect(nouveaux()).toHaveLength(1);
  });

  it('et à la récolte normale, pour une culture en récolte sur la même planche', async () => {
    const sid = id(0x10f);
    await voisine(sid, PLANCHE(3), '2026-09-01');
    await traiterLaCultureFinie();
    await toucher(bouton('Fermer', dialogueOuEchec('Traitement')));
    await ouvrir();
    await toucher(element(`[data-testid="choix-recolte"][data-cible="${sid}"]`));
    await attendre(() => alerte() === INTERDITE, 'alerte');
  });

  it('et à la question « je peux récolter ? »', async () => {
    await traiterLaCultureFinie();
    const r = await repondre(porte, FERME, { outil: 'recolte_possible', args: { culture: 'batavia' } }, { aujourdhui: AUJOURDHUI, synchro: { aJour: true, le: null } });
    expect([r.phrase, ...r.detail].join(' | ').replace(/\s+/g, ' ')).toMatch(/A-03.*18\/07/);
  });
});

/** Ce que dit la case « Cultures traitées » d'une culture : son nom, puis sa description. */
const decrite = (c: HTMLInputElement): string => (c.getAttribute('aria-describedby') ?? '').split(' ').map((i) => texte(document.getElementById(i))).join(' ');

describe('« Cultures traitées » : deux cultures de même nom ne se confondent pas', () => {
  it('chaque case dit ses planches, et « Fin prévue le … » quand elle est passée', async () => {
    const sid = id(0x110);
    await serie({ sid, variete: 'Jumelle', planches: [17], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-06-07', plantee: '2026-03-01' });
    const neuve = id(0x111);
    await serie({ sid: neuve, variete: 'Jumelle bis', planches: [18], miseEnPlace: '2026-07-01', debut: '2026-09-01', fin: '2026-10-01', plantee: '2026-07-01' });
    await base.execute('UPDATE serie SET variete_id = (SELECT variete_id FROM serie WHERE id = ?) WHERE id = ?', [sid, neuve]);
    const d = await ouvrirTraitement();
    await toucher(choix(d, SERIE.tomate));
    await attendre(() => dialogueOuEchec('Traitement').querySelector('select') !== null, 'formulaire');
    await attendre(() => dialogueOuEchec('Traitement').querySelectorAll('input[type="checkbox"][aria-label="Batavia Jumelle"]').length === 2, 'les deux Batavia');
    const dites = [...dialogueOuEchec('Traitement').querySelectorAll<HTMLInputElement>('input[type="checkbox"][aria-label="Batavia Jumelle"]')].map((c) => [decrite(c), texte(c.closest('label'))]);
    // Les fins passées viennent après les cultures dans leurs dates.
    expect(dites.map(([x]) => x)).toEqual(['A-18', 'A-17 · Fin prévue le 7 juin']);
    for (const [description, vu] of dites) expect(vu).toContain(description);
  });
});

describe('arrachée le jour même : encore à traiter (le matin), et c’est dit', () => {
  const arracher = async (sid: string, le: string, planche: string) => {
    await evenement(sid, 'realise', le, [planche], { etape: 'arrachage', quantiteReelle: null });
    await base.execute('UPDATE occupation SET reel_au = ? WHERE serie_id = ? AND emplacement_id = ?', [le, sid, planche]);
  };

  it('arrachée aujourd’hui : proposée, « Arrachée aujourd’hui » ; hier : absente', async () => {
    await arracher(S.finie, AUJOURDHUI, PLANCHE(3));
    expect((await culture(S.finie))?.mention).toBe('Arrachée aujourd’hui');
    await arracher(SERIE.tomate, '2026-07-14', (await culture(SERIE.tomate))?.emplacements[0]?.id ?? '');
    expect(await idsATraiter()).not.toContain(SERIE.tomate);
    expect(texte(choix(await ouvrirTraitement(), S.finie))).toContain('Arrachée aujourd’hui');
  });

  it('une planche sur deux arrachée aujourd’hui : les deux, et laquelle', async () => {
    const sid = id(0x112);
    await serie({ sid, variete: 'Une sur deux', planches: [19, 20], miseEnPlace: '2026-05-01', debut: '2026-07-01', fin: '2026-08-01', plantee: '2026-05-01' });
    await arracher(sid, AUJOURDHUI, PLANCHE(19));
    expect(await planchesATraiter(sid)).toEqual([PLANCHE(19), PLANCHE(20)]);
    expect((await culture(sid))?.mention).toBe('A-19 arrachée aujourd’hui');
  });
});

describe('fin passée depuis plus de 365 jours : elle n’est plus en terre', () => {
  const vieille = (n: number, fin: string) => serie({ sid: id(n), variete: `Vieille ${String(n)}`, planches: [n - 0x100], miseEnPlace: '2025-03-01', debut: '2025-05-01', fin, plantee: '2025-03-01' });

  it('365 jours : proposée, sa fin dite avec l’année ; 366 : absente, et comptée', async () => {
    await vieille(0x113, '2025-07-15');
    await vieille(0x117, '2025-07-14');
    expect((await culture(id(0x113)))?.mention).toBe('Fin prévue le 15 juil. 2025');
    expect(await idsATraiter()).not.toContain(id(0x117));
    expect((await lireFiniesAnciennes(porte, FERME, AUJOURDHUI)).map((f) => f.serieId)).toEqual([id(0x117)]);
  });

  it('son journal n’est pas lu', async () => {
    await vieille(0x117, '2025-06-07');
    const demandes: string[] = [];
    const espion: PorteDonnees = { ...porte, lire: <T,>(sql: string, p?: readonly unknown[]) => { if (sql.includes('FROM evenement')) demandes.push(JSON.stringify(p)); return porte.lire<T>(sql, p); } };
    await lireCulturesEnPlace(espion, FERME, AUJOURDHUI);
    expect(demandes.join()).toContain(S.finie);
    expect(demandes.join()).not.toContain(id(0x117));
  });

  it('en bas de la liste : « 1 culture finie… », au singulier', async () => {
    await vieille(0x117, '2025-06-07');
    await ouvrirTraitement();
    await attendre(() => dialogue('Traitement')?.querySelector('[data-testid="finies-anciennes"]') != null, 'la phrase');
    expect(texte(dialogue('Traitement')?.querySelector('[data-testid="finies-anciennes"]'))).toBe('1 culture finie depuis plus d’un an : notez son arrachage dans Planches.');
  });

  it('deux : au pluriel', async () => {
    await vieille(0x117, '2025-06-07');
    await vieille(0x118, '2025-06-08');
    await ouvrirTraitement();
    await attendre(() => texte(dialogue('Traitement')).includes('2 cultures finies depuis plus d’un an : notez leur arrachage dans Planches.'), 'la phrase');
  });

  it('aucune : pas de phrase', async () => {
    const d = await ouvrirTraitement();
    expect(d.querySelector('[data-testid="finies-anciennes"]')).toBeNull();
  });

  it('ancienne mais arrachée, abandonnée ou supprimée : absente', async () => {
    const commun = { miseEnPlace: '2025-03-01', debut: '2025-05-01', fin: '2025-06-07', plantee: '2025-03-01' };
    await serie({ ...commun, sid: id(0x114), variete: 'Vieille arrachée', planches: [22], arrachee: '2025-07-01' });
    await serie({ ...commun, sid: id(0x115), variete: 'Vieille abandonnée', planches: [23], statut: 'abandonnee' });
    await serie({ ...commun, sid: id(0x116), variete: 'Vieille supprimée', planches: [24], supprimee: true });
    const vus = await idsATraiter();
    for (const n of [0x114, 0x115, 0x116]) expect(vus).not.toContain(id(n));
  });

  it('un arrachage annulé, puis rien : la culture revient', async () => {
    await evenement(S.finie, 'realise', '2026-07-01', [PLANCHE(3)], { etape: 'arrachage', quantiteReelle: null });
    expect(await idsATraiter()).not.toContain(S.finie);
    const [note] = base.lireDirect<Record<string, string | number | null>>("SELECT * FROM evenement WHERE serie_id = ? AND detail LIKE '%arrachage%'", [S.finie]);
    const annulation = { ...note, id: id(0x7f1), horodatage: '2026-07-02T07:00:00.000Z', remplace_sorte: 'annulation', remplace_evenement_id: note?.id ?? '' };
    await inserer('evenement', annulation);
    expect(await idsATraiter()).toContain(S.finie);
  });
});

describe('pérennes arrachées planche par planche, et traitement daté d’avant un arrachage', () => {
  it('toutes les planches arrachées, malgré la campagne de l’année : absente ; la veille, elle y est', async () => {
    await base.execute('UPDATE occupation SET prevu_au = ? WHERE plantation_id = ?', ['2026-07-01', PLANTATION.fraise]);
    expect(await idsATraiter()).not.toContain(CAMPAGNE.fraise);
    expect((await culture(CAMPAGNE.fraise, '2026-06-30'))?.emplacements).toHaveLength(1);
  });

  it('kiwis arrachés planche par planche : absents, avec ou sans campagne', async () => {
    await base.execute('UPDATE occupation SET prevu_au = ? WHERE plantation_id = ?', ['2026-07-01', KIWI]);
    expect(await idsATraiter()).not.toContain(KIWI);
    expect(await idsATraiter('2026-06-30')).toContain(KIWI);
  });

  it('pérenne arrachée : toujours là pour un traitement daté d’avant', async () => {
    expect(await idsATraiter('2026-01-15')).toContain(KIWI_ARRACHE);
  });

  it('arrachage noté au seul journal (avant T157), daté après le traitement : la culture y est', async () => {
    await evenement(S.finie, 'realise', '2026-07-01', [PLANCHE(3)], { etape: 'arrachage', quantiteReelle: null });
    expect(await idsATraiter('2026-06-15')).toContain(S.finie);
    expect(await idsATraiter()).not.toContain(S.finie);
  });
});

describe('première ouverture : la liste n’attend pas les fins passées', () => {
  it('les cultures dans leurs dates d’abord ; les fins passées s’ajoutent en bas, rien ne bouge au-dessus', async () => {
    let lacher: () => void = () => undefined;
    const retenu = new Promise<void>((fini) => {
      lacher = fini;
    });
    // La lecture des réalisés (seulement pour les fins passées) est retenue.
    const lente: PorteDonnees = { ...porte, lire: async <T,>(sql: string, p?: readonly unknown[]) => { if (sql.includes('FROM evenement')) await retenu; return porte.lire<T>(sql, p); } };
    await act(async () => {
      racine.render(<SaisieTraitement porte={lente} fermeId={FERME} aujourdhui={AUJOURDHUI} surFermer={() => undefined} />);
      await Promise.resolve();
    });
    const cartes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]')];
    await attendre(() => cartes().length > 0, 'la liste sans attendre le journal');
    const avant = cartes();
    expect(avant.map((c) => c.dataset.cible)).not.toContain(S.finie);
    lacher();
    await attendre(() => cartes().some((c) => c.dataset.cible === S.finie), 'la fin passée arrive');
    avant.forEach((c, i) => {
      expect(cartes()[i]).toBe(c);
    });
    expect(cartes().map((c) => c.dataset.cible)).toEqual(await idsATraiter());
  });
});

describe('toucher une carte avant la seconde lecture : aucune planche ne doit manquer au registre', () => {
  /** Une série à deux planches : A-13 à la fin passée, A-14 dans ses dates. */
  const DEUX = id(0x119);
  async function deuxPlanches(): Promise<void> {
    await serie({ sid: DEUX, variete: 'Deux fins', planches: [13, 14], miseEnPlace: '2026-03-01', debut: '2026-05-01', fin: '2026-08-01', plantee: '2026-03-01' });
    await base.execute('UPDATE occupation SET prevu_au = ? WHERE serie_id = ? AND emplacement_id = ?', ['2026-06-07', DEUX, PLANCHE(13)]);
  }
  /** La lecture des réalisés (seconde lecture) est retenue, puis réussit ou échoue ; les suivantes passent. */
  function seconde() {
    let lacher: () => void = () => undefined;
    let casser: () => void = () => undefined;
    let premiere = true;
    const retenue = new Promise<void>((fini, echec) => {
      lacher = fini;
      casser = () => {
        echec(new Error('lecture impossible'));
      };
    });
    retenue.catch(() => undefined);
    const lente: PorteDonnees = {
      ...porte,
      lire: async <T,>(sql: string, p?: readonly unknown[]) => {
        if (sql.includes('FROM evenement') && premiere) {
          try {
            await retenue;
          } catch (e) {
            premiere = false;
            throw e;
          }
        }
        return porte.lire<T>(sql, p);
      },
    };
    return { lente, lacher: () => { lacher(); }, casser: () => { casser(); } };
  }
  const cartes = () => [...conteneur.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]')];
  const carteDe = (cible: string) => cartes().find((c) => c.dataset.cible === cible);
  async function saisie(p: PorteDonnees): Promise<void> {
    await act(async () => {
      racine.render(<SaisieTraitement porte={p} fermeId={FERME} aujourdhui={AUJOURDHUI} surFermer={() => undefined} />);
      await Promise.resolve();
    });
    await attendre(() => carteDe(DEUX) !== undefined, 'la liste');
  }
  const requis = (e: Element | null | undefined): HTMLElement => {
    if (!(e instanceof HTMLElement)) throw new Error('élément absent');
    return e;
  };
  const formulaire = () => conteneur.querySelector('select');
  const planche = (code: string) => [...conteneur.querySelectorAll('label')].find((l) => texte(l) === code)?.querySelector('input');

  it('le tap est retenu et répond tout de suite ; le formulaire s’ouvre avec toutes les planches cochées', async () => {
    await deuxPlanches();
    const s = seconde();
    await saisie(s.lente);
    const carte = requis(carteDe(DEUX));
    await toucher(carte);
    expect(formulaire()).toBeNull();
    expect(carte.getAttribute('aria-busy')).toBe('true');
    expect(texte(carte)).toContain('Lecture des planches…');
    s.lacher();
    await attendre(() => formulaire() !== null, 'le formulaire, sans second tap');
    expect(planche('A-13')?.checked).toBe(true);
    expect(planche('A-14')?.checked).toBe(true);
  });

  // T185 : la planche lue après coup se voit sur la carte, dans sa ligne. Hauteur et position : e2e/traitement.e2e.ts.
  it('seconde lecture lente : les cartes déjà là restent les mêmes, dans le même ordre, et gagnent leur planche', async () => {
    await deuxPlanches();
    const s = seconde();
    await saisie(s.lente);
    const avant = cartes();
    const elements = avant.map((c) => c.querySelectorAll('*').length);
    expect(texte(carteDe(DEUX))).not.toContain('A-13');
    s.lacher();
    await attendre(() => carteDe(S.finie) !== undefined, 'la fin passée arrive');
    avant.forEach((c, i) => {
      expect(cartes()[i]).toBe(c);
      expect(c.querySelectorAll('*').length).toBe(elements[i]);
    });
    expect(texte(carteDe(DEUX))).toContain('A-13 · A-14');
  });

  it('seconde lecture en échec : l’avis en bas de liste, repris dans le formulaire avec « Réessayer »', async () => {
    await deuxPlanches();
    const s = seconde();
    await saisie(s.lente);
    s.casser();
    await attendre(() => conteneur.querySelector('[role="alert"]') !== null, 'l’avis');
    const liste_ = requis(conteneur.querySelector('ul'));
    const avis = requis(conteneur.querySelector('[role="alert"]'));
    expect(liste_.compareDocumentPosition(avis) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await toucher(requis(carteDe(DEUX)));
    await attendre(() => formulaire() !== null, 'le formulaire');
    expect(texte(conteneur.querySelector('[role="alert"]'))).toContain('des planches peuvent manquer');
    expect(planche('A-13')).toBeUndefined();
    await remplir(champ('Dose', conteneur), '2');
    await toucher(bouton('Réessayer', conteneur));
    await attendre(() => planche('A-13') !== undefined, 'la planche à la fin passée');
    expect(planche('A-13')?.checked).toBe(true);
    expect(champ('Dose', conteneur).value).toBe('2');
    expect(conteneur.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('« finies depuis plus d’un an » : seulement celles qui ont été en terre et ne sont pas notées finies', () => {
  it('jamais sortie de pépinière, ou arrachage noté : pas comptée', async () => {
    const commun = { miseEnPlace: '2025-03-01', debut: '2025-05-01', fin: '2025-06-07' };
    await serie({ ...commun, sid: id(0x11a), variete: 'Comptée', planches: [25], plantee: '2025-03-01' });
    await serie({ ...commun, sid: id(0x11b), variete: 'En godets', planches: [26], statut: 'prevue' });
    await base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE serie SET parametres = (SELECT parametres FROM serie WHERE id = ?), prevu_semis_pepiniere = ? WHERE id = ?', [SERIE.batavia, '2025-02-01', id(0x11b)]);
    });
    await evenement(id(0x11b), 'realise', '2025-02-01', [PLANCHE(26)], { etape: 'semis_pepiniere', quantiteReelle: null });
    await serie({ ...commun, sid: id(0x11c), variete: 'Notée finie', planches: [27], plantee: '2025-03-01' });
    // Arrachage au seul journal (avant T157) : l'occupation n'en porte rien.
    await evenement(id(0x11c), 'realise', '2025-07-01', [PLANCHE(27)], { etape: 'arrachage', quantiteReelle: null });
    expect((await lireFiniesAnciennes(porte, FERME, AUJOURDHUI)).map((f) => f.serieId)).toEqual([id(0x11a)]);
  });
});
