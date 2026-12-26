// @vitest-environment happy-dom
/**
 * Tests d'acceptation T176 — traiter : toute culture en place se choisit
 * (docs/backlog/T176-traiter-toute-culture-en-place.md). Ferme du jour (./test/ferme-du-jour.ts)
 * au 15 juillet 2026, plus les cultures des exemples. Sans réseau.
 *
 * La liste des traitements (`lireCulturesEnPlace`, que la voix lit aussi) garde les mêmes cultures
 * en place que « Autre culture » ; une fin dépassée sans arrachage noté porte `mention`.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { calculerJournee, lireJournee } from './calculs.ts';
import { lireEnPlace } from './en-place.ts';
import type { ModuleEcranAujourdhui } from './test/contrat.ts';
import { CAMPAGNE, ecrireFermeDuJour, ESPECE, FERME, PLANTATION, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { lireCulturesEnPlace } from './traitement/donnees.ts';
import { attendre, bouton, champ, dialogue, dialogueOuEchec, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';

const CHEMIN_ECRAN = './index.ts';
const AUJOURDHUI = '2026-07-15';
const MENTION = 'Fin prévue le 7 juin, arrachage pas noté';

const id = (n: number) => `0192f0c1-1760-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ZONE_PLEIN_CHAMP = '0192f0c1-1313-7000-8000-000000000011';
const S = {
  finie: id(0x101),
  arrachee: id(0x102),
  pepiniere: id(0x103),
  abandonnee: id(0x104),
  supprimee: id(0x105),
  pasNotee: id(0x106),
  retard: id(0x107),
  /** Arrachage au journal, saisi avant T157 : l'occupation n'en porte rien. */
  ancienne: id(0x108),
  enPartie: id(0x109),
  arracheeCeJour: id(0x10a),
} as const;
const PLANCHE = (n: number) => id(0x200 + n);
const BOUILLIE = id(0x10);
const C = '2026-01-01T08:00:00.000Z';

let ecran: ModuleEcranAujourdhui;
let base: BaseMemoire;
let porte: PorteDonnees;
let conteneur: HTMLDivElement;
let racine: Root;

beforeAll(async () => {
  ecran = (await import(/* @vite-ignore */ CHEMIN_ECRAN)) as ModuleEcranAujourdhui;
  // Le dialogue se charge à la demande : son premier chargement peut dépasser l'attente bornée de l'essai.
  await import('./traitement/index.ts');
});

async function ecrire(sql: string, parametres: readonly unknown[]): Promise<void> {
  await base.writeTransaction(async (tx) => {
    await tx.execute(sql, [...parametres]);
  });
}
async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await ecrire(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l));
}

let numero = 0x400;
async function evenement(serieId: string, date: string, planches: readonly string[], etape: string): Promise<void> {
  await inserer('evenement', { id: id(numero++), ferme_id: FERME, type: 'realise', date, horodatage: `${date}T07:00:00.000Z`, auteur_id: UTILISATEUR, source: 'tap', serie_id: serieId, campagne_id: null, emplacement_ids: JSON.stringify(planches), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ etape, quantiteReelle: null }), cree_le: `${date}T07:00:00.000Z` });
}

async function planche(n: number): Promise<string> {
  const pid = PLANCHE(n);
  await inserer('emplacement', { id: pid, ferme_id: FERME, zone_id: ZONE_PLEIN_CHAMP, code: `A-${String(n).padStart(2, '0')}`, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2024-01-01', actif_au: null, remplace: '[]', cree_le: C, modifie_le: C });
  return pid;
}

interface Ajout {
  readonly sid: string;
  readonly variete: string;
  readonly planches: readonly number[];
  readonly miseEnPlace: string;
  readonly fin: string;
  readonly statut?: string;
  readonly supprimee?: boolean;
  readonly plantee?: string;
  /** `reel_au` rangé sur ces planches (T157). */
  readonly arrachee?: string;
}

async function serie(a: Ajout): Promise<void> {
  const n = Number.parseInt(a.sid.slice(-3), 16);
  const variete = id(n + 0x500);
  await inserer('variete', { id: variete, ferme_id: FERME, espece_id: ESPECE.batavia, nom: a.variete, fournisseur: null, poids_mille_graines_g: 1, taux_germination: 90, cree_le: C, modifie_le: C });
  const parametres = base.lireDirect<{ parametres: string }>('SELECT parametres FROM serie WHERE id = ?', [SERIE.chou])[0]?.parametres ?? '';
  await inserer('serie', { id: a.sid, ferme_id: FERME, saison_id: null, espece_id: ESPECE.batavia, variete_id: variete, itineraire_id: null, parametres, ancre_type: 'plantation', ancre_date: a.miseEnPlace, prevu_semis_pepiniere: null, prevu_mise_en_place: a.miseEnPlace, prevu_debut_recolte: a.miseEnPlace, prevu_fin_recolte: a.fin, longueur_m: 30, nombre_plants: null, statut: a.statut ?? 'en_cours', cree_le: C, modifie_le: C, supprime_le: a.supprimee === true ? C : null });
  const planches: string[] = [];
  for (const p of a.planches) planches.push(await planche(p));
  for (const [i, p] of planches.entries()) {
    await inserer('occupation', { id: id(n * 16 + i), ferme_id: FERME, emplacement_id: p, serie_id: a.sid, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: a.miseEnPlace, prevu_au: a.fin, reel_du: a.plantee ?? null, reel_au: a.arrachee ?? null, cree_le: C, modifie_le: C });
  }
  if (a.plantee !== undefined) await evenement(a.sid, a.plantee, planches, 'plantation');
  if (a.arrachee !== undefined) await evenement(a.sid, a.arrachee, planches, 'arrachage');
}

async function ajouterCultures(): Promise<void> {
  const finie = { miseEnPlace: '2026-03-01', fin: '2026-06-07', plantee: '2026-03-01' };
  await serie({ sid: S.finie, variete: 'Fin dépassée', planches: [1], ...finie });
  await serie({ sid: S.arrachee, variete: 'Arrachée', planches: [2], ...finie, arrachee: '2026-07-01' });
  await serie({ sid: S.pepiniere, variete: 'En pépinière', planches: [3], miseEnPlace: '2026-05-01', fin: '2026-06-07', statut: 'prevue' });
  await evenement(S.pepiniere, '2026-04-01', [PLANCHE(3)], 'semis_pepiniere');
  await serie({ sid: S.abandonnee, variete: 'Abandonnée', planches: [4], ...finie, statut: 'abandonnee' });
  await serie({ sid: S.supprimee, variete: 'Supprimée', planches: [5], ...finie, supprimee: true });
  await serie({ sid: S.pasNotee, variete: 'Jamais notée', planches: [6], miseEnPlace: '2026-03-01', fin: '2026-06-07', statut: 'prevue' });
  // Fin prévue le 1er juin, plantée 45 jours en retard : finit le 16 juillet, donc pas dépassée.
  await serie({ sid: S.retard, variete: 'En retard', planches: [7], miseEnPlace: '2026-03-01', fin: '2026-06-01', plantee: '2026-04-15' });
  await serie({ sid: S.ancienne, variete: 'Arrachée avant T157', planches: [8], ...finie });
  await evenement(S.ancienne, '2026-07-01', [PLANCHE(8)], 'arrachage');
  await serie({ sid: S.enPartie, variete: 'En partie', planches: [9, 10], ...finie });
  await evenement(S.enPartie, '2026-07-01', [PLANCHE(9)], 'arrachage');
  await ecrire('UPDATE occupation SET reel_au = ? WHERE serie_id = ? AND emplacement_id = ?', ['2026-07-01', S.enPartie, PLANCHE(9)]);
  await serie({ sid: S.arracheeCeJour, variete: 'Arrachée ce jour', planches: [11], ...finie, arrachee: AUJOURDHUI });
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${AUJOURDHUI}T09:00:00.000Z`) });
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  await ajouterCultures();
  await inserer('produit_phyto', { id: BOUILLIE, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: null, substance_active: 'cuivre', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
  porte = creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'> });
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  vi.stubGlobal('fetch', () => Promise.reject(new Error('pas de réseau')));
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

const traitables = async (jour = AUJOURDHUI) => new Map((await lireCulturesEnPlace(porte, FERME, jour)).map((c) => [c.cibleId, c]));
const codes = (c: { readonly emplacements: readonly { readonly code: string }[] } | undefined) => c?.emplacements.map((e) => e.code);

describe('règles 1 et 2 : la liste des traitements garde les cultures en place', () => {
  it('fin prévue le 7 juin, arrachage pas noté, au 15 juillet : proposée, avec sa mention et sa planche', async () => {
    const c = (await traitables()).get(S.finie);
    expect(c?.mention).toBe(MENTION);
    expect(codes(c)).toEqual(['A-01']);
  });

  it('arrachée le 1er juillet, le jour même, ou avant T157 sur le seul journal : absente', async () => {
    const vues = await traitables();
    for (const s of [S.arrachee, S.arracheeCeJour, S.ancienne]) expect(vues.has(s)).toBe(false);
  });

  it('en pépinière, abandonnée ou supprimée : absente', async () => {
    const vues = await traitables();
    for (const s of [S.pepiniere, S.abandonnee, S.supprimee, SERIE.courgette]) expect(vues.has(s)).toBe(false);
  });

  it('arrachée en partie : seules les planches qui restent', async () => {
    expect(codes((await traitables()).get(S.enPartie))).toEqual(['A-10']);
  });

  it('un traitement daté d’avant l’arrachage la propose encore', async () => {
    const vues = await traitables('2026-06-15');
    for (const s of [S.arrachee, S.ancienne]) expect(vues.has(s)).toBe(true);
    expect(codes(vues.get(S.enPartie))).toEqual(['A-09', 'A-10']);
  });

  it('la fin est celle de T157 : plantée en retard, pas de mention avant la fin reculée', async () => {
    expect((await traitables()).get(S.retard)).toMatchObject({ mention: null });
    expect((await traitables('2026-07-17')).get(S.retard)?.mention).toBe('Fin prévue le 16 juil., arrachage pas noté');
  });

  it('pérenne arrachée planche par planche, malgré sa campagne de l’année : absente', async () => {
    await ecrire('UPDATE occupation SET prevu_au = ? WHERE plantation_id = ?', ['2026-07-01', PLANTATION.fraise]);
    expect((await traitables()).has(CAMPAGNE.fraise)).toBe(false);
  });

  it('les mêmes cultures que « Autre culture », les mêmes planches et la même mention de fin', async () => {
    const jour = calculerJournee(await lireJournee(porte, FERME, AUJOURDHUI, new Date(`${AUJOURDHUI}T09:00:00.000Z`)), AUJOURDHUI);
    const autres = await lireEnPlace(porte, FERME, jour);
    const vues = await traitables();
    // Par ce qu'on voit (culture, variété, planches) : une pérenne sans campagne de l'année se désigne par sa plantation.
    const vu = (espece: string, variete: string | null, emplacements: readonly { readonly code: string }[], mention: string | null) =>
      [espece, variete ?? '', emplacements.map((e) => e.code).sort().join(' '), mention ?? ''].join(' | ').replaceAll('  ', ' ');
    expect([...vues.values()].map((c) => vu(c.nom, null, c.emplacements, c.mention)).sort()).toEqual(
      autres
        .map((a) => vu([a.culture.espece, a.culture.variete].filter((x) => x !== null).join(' '), null, a.culture.emplacements, /Fin prévue .*$/.exec(a.mention ?? '')?.[0] ?? null))
        .sort(),
    );
  });
});

async function rendre(): Promise<void> {
  await act(async () => {
    racine.render(<ecran.EcranAujourdhui porte={porte} fermeId={FERME} aujourdhui={() => AUJOURDHUI} />);
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('[data-testid="tache"]') !== null, 'tâches affichées');
}

describe('ouverture : les fins dépassées se montrent par pages', () => {
  it('45 de plus : les cultures dans leurs dates toutes, 40 à la fin dépassée, puis « Voir plus »', async () => {
    for (let k = 0; k < 45; k++) await serie({ sid: id(0x900 + k), variete: `Vieille ${String(k)}`, planches: [100 + k], miseEnPlace: '2026-03-01', fin: '2026-06-07', plantee: '2026-03-01' });
    const toutes = [...(await traitables()).values()];
    const finies = toutes.filter((c) => c.mention !== null).length;
    await rendre();
    await toucher(bouton('Traitement', conteneur));
    const boutons = () => [...(dialogue('Traitement')?.querySelectorAll<HTMLElement>('[data-testid="choix-traitement"]') ?? [])];
    await attendre(() => boutons().length > 0, 'liste des cultures');
    expect(boutons()).toHaveLength(toutes.length - finies + 40);
    await toucher(bouton(`Voir plus (${String(finies - 40)})`, dialogueOuEchec('Traitement')));
    expect(boutons()).toHaveLength(toutes.length);
  });
});

describe('critère 2 : le délai avant récolte du traitement ainsi noté bloque « Autre culture »', () => {
  it('traiter la culture à la fin dépassée, puis la récolter : interdit jusqu’au 18/07', async () => {
    await rendre();
    await toucher(bouton('Traitement', conteneur));
    const choix = () => dialogue('Traitement')?.querySelector<HTMLElement>(`[data-testid="choix-traitement"][data-cible="${S.finie}"]`) ?? null;
    await attendre(() => choix() !== null, 'culture proposée au traitement');
    expect(texte(choix())).toContain(MENTION);
    const choisie = choix();
    if (choisie === null) throw new Error('culture absente');
    await toucher(choisie);
    await attendre(() => dialogueOuEchec('Traitement').querySelector('select') !== null, 'formulaire du traitement');
    const d = dialogueOuEchec('Traitement');
    await remplir(liste('Produit', d), BOUILLIE);
    await remplir(champ('Dose', d), '2');
    await remplir(champ('Cible', d), 'mildiou');
    await toucher(bouton('Enregistrer', d));
    await attendre(() => texte(dialogue('Traitement')).includes('Récolte autorisée le 18/07'), 'traitement noté');
    await toucher(bouton('Fermer', dialogueOuEchec('Traitement')));

    await toucher(bouton(/^Noter une récolte/, conteneur));
    await attendre(() => dialogue('Récolte') !== undefined, 'la récolte s’ouvre');
    await toucher(bouton(/^Autre culture/, dialogueOuEchec('Récolte')));
    const carte = () => dialogueOuEchec('Récolte').querySelector<HTMLElement>(`[data-testid="choix-culture"][data-cible="${S.finie}"]`);
    await attendre(() => carte() !== null, 'liste « Autre culture »');
    const aRecolter = carte();
    if (aRecolter === null) throw new Error('culture absente');
    await toucher(aRecolter);
    const alerte = () => dialogueOuEchec('Récolte').querySelector('[data-testid="alerte-dar"]');
    await attendre(() => alerte() !== null, 'alerte');
    expect(texte(alerte())).toBe('Récolte interdite jusqu’au 18/07 (Bouillie bordelaise, traité le 15/07)');
    await toucher(bouton('5', dialogueOuEchec('Récolte')));
    await toucher(bouton(/^Valider/, dialogueOuEchec('Récolte')));
    await attendre(() => dialogue('Récolter quand même ?') !== undefined, 'confirmation demandée');
    expect(base.lireDirect('SELECT id FROM evenement WHERE type = ? AND date = ?', ['recolte', AUJOURDHUI])).toHaveLength(0);
  });
});
