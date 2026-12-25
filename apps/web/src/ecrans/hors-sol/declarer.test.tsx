// @vitest-environment happy-dom
/**
 * Tests d'acceptation T152, écran — « Fraises hors-sol ? Le déclarer »
 * (docs/backlog/T152-planche-en-gouttiere.md, règles 1, 2, 3 et 5).
 *
 * ── Contrat ──────────────────────────────────────────────────────────────────────────────────
 *
 * ./index.ts exporte `DeclarerHorsSol` : { porte, fermeId, plancheId, aujourdhui(), maintenant(),
 * surFermer }. Dialogue « Fraises hors-sol » :
 *   - une case à cocher par planche de la zone (nom accessible = son code), seule `plancheId` cochée ;
 *   - par planche cochée, champ « Pains de <code> », proposé par `painsParDefaut`, modifiable ;
 *   - champ « Plants par pain », proposé par l'itinéraire en contenants visible (bibliothèque :
 *     12) ; sans un tel itinéraire : vide, et rien ne se valide tant qu'il n'est pas saisi ;
 *   - aperçu data-testid="apercu-hors-sol" : par occupation convertie, sa planche, sa culture et
 *     « <n> pains » ;
 *   - bouton « Déclarer » : UNE transaction ; le dialogue se ferme et reste le bandeau
 *     data-testid="saisie-annulable" avec « Annuler », qui remet tout.
 * Les besoins d'une série convertie comptent pains × plants par pain. Une série qui occupe aussi
 * une planche non cochée : « Déclarer » désactivé, message qui la nomme.
 *
 * ../plan3d/FichePlanche.tsx : prop `surDeclarerHorsSol?(plancheId)` (donnée au gérant seul) →
 *   bouton data-testid="fiche-hors-sol" « Fraises hors-sol ? Le déclarer » ; une gouttière
 *   cultivée sans places ajoute data-testid="fiche-sans-places".
 * ../parcellaire : une gouttière cultivée sans places est signalée dans sa zone (« sans places ») ;
 *   « Modifier » une planche cultivée en « gouttière » n'écrit rien et renvoie vers « hors-sol ».
 */
import { calculerDatesSerie, type ParametresItineraire } from '@planif/core';
import { TABLES_LOCALES, type NomTableLocale } from '@planif/sync';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aBouton, attendre, bouton, champ, desactive, dialogue, dialogueOuEchec, liste, remplir, texte, toucher } from '../itineraires/test/outils.ts';
import { FERME } from '../parcellaire/test/ferme-neuve.ts';
import { creerBanc, lire, MAINTENANT, type Banc, type Ligne } from '../parcellaire/test/outils.ts';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { lireBesoinsSerie } from '../serie/besoins-serie.ts';

const AUJOURDHUI = '2026-10-19';
const id = (n: number) => `0192f0c1-1520-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ID = { zone: id(1), saison: id(2), famille: id(3), espece: id(4), itiSol: id(5), itiPains: id(6), p1: id(11), p2: id(12), p3: id(13), p4: id(14), p5: id(15), g1: id(16), s1: id(21), s2: id(22), s0: id(23), s3: id(24), s4: id(25), pl: id(31), o1: id(41), o2: id(42), o0: id(43), o3: id(44), o4: id(45), o5: id(46), o6: id(47) };

const COMMUNS = { periodeUsage: null, typeAbri: 'serre', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, margeSecurite: 0, rendementAttendu: null, perenne: null };
const AU_SOL = { mode: 'plant_achete', ...COMMUNS, densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 30 } };
const EN_PAINS = { mode: 'plant_achete', ...COMMUNS, densite: { facon: 'contenants', trousParContenant: 12 } };

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

async function ajouter(table: NomTableLocale, ligne: Record<string, string | number | null>): Promise<void> {
  const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table])];
  const l: Record<string, string | number | null> = { cree_le: '2026-01-01T08:00:00.000Z', modifie_le: '2026-01-01T08:00:00.000Z', supprime_le: null, ...ligne };
  for (const c of Object.keys(ligne)) if (!colonnes.includes(c)) throw new Error(`${table}.${c} absente du schéma local`);
  await b.base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
  });
}

const emplacement = (i: string, code: string, sorte = 'planche') =>
  ajouter('emplacement', { id: i, ferme_id: FERME, zone_id: ID.zone, code, sorte, longueur_m: 30, largeur_m: 0.8, nombre_places: null, nombre_pains: sorte === 'gouttiere' ? 30 : null, actif_du: '2025-01-01', actif_au: null, remplace: '[]' });

async function serie(i: string, plantation: string, longueur: number, statut = 'prevue'): Promise<{ du: string; au: string }> {
  const d = calculerDatesSerie(AU_SOL as unknown as ParametresItineraire, { type: 'plantation', date: plantation as never });
  await ajouter('serie', { id: i, ferme_id: FERME, saison_id: ID.saison, espece_id: ID.espece, variete_id: null, itineraire_id: ID.itiSol, parametres: JSON.stringify(AU_SOL), ancre_type: 'plantation', ancre_date: plantation, prevu_semis_pepiniere: null, prevu_mise_en_place: d.miseEnPlace, prevu_debut_recolte: d.debutRecolte, prevu_fin_recolte: d.finRecolte, longueur_m: longueur, nombre_plants: null, statut, rotation_acceptee: null });
  return { du: d.miseEnPlace, au: d.finRecolte };
}

const occupation = (i: string, sur: string, serieId: string | null, longueur: number, d: { du: string; au: string }, plantationId: string | null = null) =>
  ajouter('occupation', { id: i, ferme_id: FERME, emplacement_id: sur, serie_id: serieId, plantation_id: plantationId, evenement_id: null, longueur_m: longueur, nombre_places: null, position_m: null, prevu_du: d.du, prevu_au: d.au, reel_du: plantationId === null ? null : d.du, reel_au: null });

/** P1 : deux séries (10 m, 20 m) et une passée ; P2 : fraisiers pérennes ; P3 et P4 : une même série ; P5 : libre. */
async function semer(avecItineraireEnPains: boolean): Promise<void> {
  await ajouter('zone', { id: ID.zone, ferme_id: FERME, nom: 'Serre fraises', zone_parente_id: null, type_abri: 'serre', surface_m2: null, contour: null, equipements_abri: '["portes","chauffage"]' });
  await ajouter('saison', { id: ID.saison, ferme_id: FERME, nom: '2027', debut: '2026-09-01', fin: '2027-08-31' });
  await ajouter('famille', { id: ID.famille, ferme_id: null, nom: 'Rosacées', delai_retour_minimal_ans: 3, delai_retour_conseille_ans: 4 });
  await ajouter('espece', { id: ID.espece, ferme_id: null, famille_id: ID.famille, nom: 'Fraise', categorie: 'petit_fruit', perenne: 0, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, profil_croissance: null });
  await ajouter('itineraire', { id: ID.itiSol, ferme_id: FERME, espece_id: ID.espece, variete_id: null, nom: 'Fraise au sol', mode: 'plant_achete', parametres: JSON.stringify(AU_SOL) });
  if (avecItineraireEnPains) await ajouter('itineraire', { id: ID.itiPains, ferme_id: null, espece_id: ID.espece, variete_id: null, nom: 'Fraise hors-sol en gouttière', mode: 'plant_achete', parametres: JSON.stringify(EN_PAINS) });
  for (const [i, code] of [[ID.p1, 'F-P1'], [ID.p2, 'F-P2'], [ID.p3, 'F-P3'], [ID.p4, 'F-P4'], [ID.p5, 'F-P5']] as const) await emplacement(i, code);
  const s1 = await serie(ID.s1, '2026-09-07', 10, 'en_cours');
  const s2 = await serie(ID.s2, '2026-09-07', 20, 'en_cours');
  const s0 = await serie(ID.s0, '2025-02-03', 30, 'terminee');
  const s3 = await serie(ID.s3, '2027-02-01', 30);
  await occupation(ID.o1, ID.p1, ID.s1, 10, s1);
  await occupation(ID.o2, ID.p1, ID.s2, 20, s2);
  await occupation(ID.o0, ID.p1, ID.s0, 30, s0);
  await occupation(ID.o3, ID.p3, ID.s3, 15, s3);
  await occupation(ID.o4, ID.p4, ID.s3, 15, s3);
  await ajouter('plantation', { id: ID.pl, ferme_id: FERME, espece_id: ID.espece, variete_id: null, date_plantation: '2025-03-01', precision_date: 'jour', nombre_plants: null, date_arrachage: null });
  await occupation(ID.o5, ID.p2, null, 30, { du: '2025-03-01', au: '9999-12-31' }, ID.pl);
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

async function rendre(chemin: string, nom: string, props: Record<string, unknown>): Promise<void> {
  const module_ = (await import(/* @vite-ignore */ chemin).catch(() => ({}))) as Record<string, ComponentType<Record<string, unknown>> | undefined>;
  const Composant = module_[nom];
  if (Composant === undefined) throw new Error(`écran absent : ${chemin} n’exporte pas encore ${nom}`);
  await act(async () => {
    racine.render(createElement(Composant, props));
    await Promise.resolve();
  });
}

let fermetures = 0;
async function ouvrir(plancheId = ID.p1): Promise<HTMLElement> {
  fermetures = 0;
  await rendre('./index.ts', 'DeclarerHorsSol', { porte: b.porte, fermeId: FERME, plancheId, aujourdhui: () => AUJOURDHUI, maintenant: () => MAINTENANT, surFermer: () => fermetures++ });
  await attendre(() => document.querySelector('input[aria-label="F-P1"]') !== null || [...document.querySelectorAll('label')].some((l) => texte(l).includes('F-P1')), 'planches de la zone lues');
  return dialogueOuEchec(/hors-sol/i);
}

const ligne = (table: string, i: string): Ligne => lire(b, `SELECT * FROM ${table} WHERE id = ?`, [i])[0] ?? {};
const sansHorodatage = (l: Ligne) => ({ ...l, modifie_le: null });
const tout = () => ['emplacement', 'occupation', 'serie', 'plantation', 'zone'].map((t) => lire(b, `SELECT * FROM ${t} ORDER BY id`).map(sansHorodatage));
const apercu = () => texte(document.querySelector('[data-testid="apercu-hors-sol"]'));
const besoinDe = (cle: string) => async (serieId: string) => (await lireBesoinsSerie(b.porte, serieId))?.besoins.filter((x) => x.cle === cle).map((x) => x.valeur);
const plants = besoinDe('plants');
/** Plant acheté : le cœur (T05) rend aussi les plants à acheter, les mêmes sans marge de sécurité. */
const plantsACommander = besoinDe('plantsACommander');

async function declarer(f: HTMLElement): Promise<void> {
  await toucher(bouton(/^Déclarer/, f));
  await attendre(() => ligne('emplacement', ID.p1).sorte === 'gouttiere', 'F-P1 en gouttière');
}

describe('T152 : la déclaration', () => {
  beforeEach(async () => {
    await semer(true);
  });

  it('valeurs proposées et modifiables, aperçu, rien d’écrit avant de valider', async () => {
    const avant = tout();
    b.remiseAZero();
    const f = await ouvrir();
    expect(champ('F-P1', f).checked).toBe(true);
    expect(champ('F-P2', f).checked).toBe(false);
    expect(champ('Pains de F-P1', f).value).toBe('30');
    expect(champ('Plants par pain', f).value).toBe('12');
    expect(apercu()).toMatch(/F-P1/);
    expect(apercu()).toMatch(/Fraise/);
    expect(apercu()).toMatch(/\b10 pains/);
    expect(apercu()).toMatch(/\b20 pains/);
    await remplir(champ('Pains de F-P1', f), '27');
    expect(apercu()).toMatch(/\b9 pains/);
    expect(apercu()).toMatch(/\b18 pains/);
    await toucher(champ('F-P2', f));
    expect(champ('Pains de F-P2', f).value).toBe('30');
    expect(apercu()).toMatch(/F-P2/);
    expect(b.transactions()).toBe(0);
    expect(tout()).toEqual(avant);
  });

  it('deux planches d’un coup : une seule transaction ; places justes, passée intacte, serre toujours serre, besoins en plants', async () => {
    const zone = ligne('zone', ID.zone);
    const passee = ligne('occupation', ID.o0);
    const f = await ouvrir();
    await toucher(champ('F-P2', f));
    b.remiseAZero();
    await declarer(f);
    expect(b.transactions()).toBe(1);
    for (const p of [ID.p1, ID.p2]) expect(ligne('emplacement', p)).toMatchObject({ sorte: 'gouttiere', nombre_pains: 30 });
    expect(ligne('occupation', ID.o1)).toMatchObject({ longueur_m: null, nombre_places: 10, position_m: null });
    expect(ligne('occupation', ID.o2)).toMatchObject({ longueur_m: null, nombre_places: 20 });
    expect(ligne('occupation', ID.o5)).toMatchObject({ longueur_m: null, nombre_places: 30, plantation_id: ID.pl });
    expect(ligne('occupation', ID.o0)).toEqual(passee);
    expect(ligne('zone', ID.zone)).toEqual(zone);
    expect(await plants(ID.s1)).toEqual([120]);
    expect(await plants(ID.s2)).toEqual([240]);
    expect(await plantsACommander(ID.s1)).toEqual([120]);
    expect(await plantsACommander(ID.s2)).toEqual([240]);
    expect(dialogue(/hors-sol/i)).toBeUndefined();
  });

  it('plants par pain modifiés (8) : les besoins suivent', async () => {
    const f = await ouvrir();
    await remplir(champ('Plants par pain', f), '8');
    await declarer(f);
    expect(await plants(ID.s1)).toEqual([80]);
    expect(await plantsACommander(ID.s1)).toEqual([80]);
  });

  it('annulation complète : planches, occupations et séries comme avant', async () => {
    const avant = tout();
    const f = await ouvrir();
    await toucher(champ('F-P2', f));
    await declarer(f);
    const bandeau = document.querySelector<HTMLElement>('[data-testid="saisie-annulable"]');
    expect(bandeau).not.toBeNull();
    await toucher(bouton('Annuler', bandeau ?? document));
    await attendre(() => ligne('emplacement', ID.p1).sorte === 'planche', 'annulé');
    expect(tout()).toEqual(avant);
  });

  it('une série à cheval sur F-P3 et F-P4 : « Déclarer » attend que les deux soient cochées', async () => {
    const f = await ouvrir(ID.p3);
    expect(desactive(bouton(/^Déclarer/, f))).toBe(true);
    expect(texte(f)).toMatch(/aussi.*F-P4|F-P4.*aussi/i);
    await toucher(champ('F-P4', f));
    expect(desactive(bouton(/^Déclarer/, f))).toBe(false);
  });

  it('… et la planche qui manque s’ajoute d’un tap, avec ses pains', async () => {
    const f = await ouvrir(ID.p3);
    await toucher(bouton('Ajouter F-P4', f));
    expect(champ('F-P4', f).checked).toBe(true);
    expect(champ('Pains de F-P4', f).value).toBe('30');
    expect(aBouton('Ajouter F-P4', f)).toBe(false);
    b.remiseAZero();
    await toucher(bouton(/^Déclarer/, f));
    await attendre(() => ligne('emplacement', ID.p4).sorte === 'gouttiere', 'F-P4 en gouttière');
    expect(b.transactions()).toBe(1);
    expect(await plants(ID.s3)).toEqual([360]);
  });

  it.each(['', '0', '2,5'])('pains « %s » : rien ne se valide', async (valeur) => {
    const f = await ouvrir();
    await remplir(champ('Pains de F-P1', f), valeur);
    expect(desactive(bouton(/^Déclarer/, f))).toBe(true);
  });

  it('fermer sans valider : rien d’écrit', async () => {
    const avant = tout();
    const f = await ouvrir();
    await toucher(bouton(/^(Fermer|Annuler)/, f));
    expect(fermetures).toBe(1);
    expect(tout()).toEqual(avant);
  });
});

describe('T152 relecture : ce qui ne s’annulera pas se dit avant', () => {
  it('gouttière en défaut et planche saine ensemble : dit nettement, et « Décocher » sépare', async () => {
    await semer(true);
    await emplacement(ID.g1, 'F-G1', 'gouttiere');
    const s4 = await serie(ID.s4, '2026-09-07', 30, 'en_cours');
    await occupation(ID.o6, ID.g1, ID.s4, 30, s4);
    const f = await ouvrir();
    expect(f.querySelector('[data-testid="sans-retour"]')).toBeNull();
    await toucher(champ('F-G1', f));
    expect(texte(f.querySelector('[data-testid="sans-retour"]'))).toMatch(/Rien.*ne pourra s’annuler.*F-G1.*deux fois/);
    await toucher(bouton('Décocher F-G1', f));
    expect(champ('F-G1', f).checked).toBe(false);
    expect(f.querySelector('[data-testid="sans-retour"]')).toBeNull();
  });
});

describe('T152 : sans valeur connue, l’écran demande', () => {
  it('aucun itinéraire en contenants : « Plants par pain » vide, « Déclarer » désactivé jusqu’à la saisie', async () => {
    await semer(false);
    const f = await ouvrir();
    expect(champ('Plants par pain', f).value).toBe('');
    expect(desactive(bouton(/^Déclarer/, f))).toBe(true);
    await remplir(champ('Plants par pain', f), '10');
    expect(desactive(bouton(/^Déclarer/, f))).toBe(false);
  });
});

describe('T152 : la fiche de planche', () => {
  async function fiche(plancheId: string, gerant: boolean, demandes: string[] = []): Promise<void> {
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === ID.saison);
    if (saison === undefined) throw new Error('saison absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: AUJOURDHUI });
    const semaine = plan.semaines.findIndex((s) => s.lundi === AUJOURDHUI);
    await rendre('../plan3d/FichePlanche.tsx', 'FichePlanche', { porte: b.porte, plan, plancheId, semaine, occupationId: null, surFermer: () => undefined, ...(gerant ? { surDeclarerHorsSol: (p: string) => demandes.push(p) } : {}) });
  }
  const un = (testid: string) => conteneur.querySelector<HTMLElement>(`[data-testid="${testid}"]`);

  beforeEach(async () => {
    await semer(true);
    await emplacement(ID.g1, 'F-G1', 'gouttiere');
    const s4 = await serie(ID.s4, '2026-09-07', 30, 'en_cours');
    await occupation(ID.o6, ID.g1, ID.s4, 30, s4);
  });

  it('gérant : « Fraises hors-sol ? Le déclarer » ouvre la déclaration de cette planche', async () => {
    const demandes: string[] = [];
    await fiche(ID.p1, true, demandes);
    expect(texte(un('fiche-hors-sol'))).toBe('Fraises hors-sol ? Le déclarer');
    await toucher(un('fiche-hors-sol') ?? conteneur);
    expect(demandes).toEqual([ID.p1]);
    expect(un('fiche-sans-places')).toBeNull();
  });

  it('équipier (pas de `surDeclarerHorsSol`) : pas de bouton', async () => {
    await fiche(ID.p1, false);
    expect(un('fiche-planche')).not.toBeNull();
    expect(un('fiche-hors-sol')).toBeNull();
  });

  it('gouttière cultivée sans places : signalée avec la même proposition, et rien n’est corrigé seul', async () => {
    const avant = tout();
    b.remiseAZero();
    await fiche(ID.g1, true);
    await attendre(() => un('fiche-sans-places') !== null, 'signalement');
    expect(un('fiche-hors-sol')).not.toBeNull();
    expect(b.transactions()).toBe(0);
    expect(tout()).toEqual(avant);
  });
});

describe('T152 : le même garde-fou dans « Ma ferme »', () => {
  beforeEach(async () => {
    await semer(true);
  });

  async function zoneOuverte(gerant?: boolean): Promise<HTMLElement> {
    await rendre('../parcellaire/index.ts', 'EcranParcellaire', { ...(gerant === undefined ? {} : { gerant }), porte: b.porte, fermeId: FERME, aujourdhui: () => AUJOURDHUI, maintenant: () => MAINTENANT, surFermer: () => undefined });
    await attendre(() => aBouton('Ouvrir Serre fraises'), 'zones lues');
    await toucher(bouton('Ouvrir Serre fraises'));
    return dialogueOuEchec('Serre fraises');
  }

  it('planche cultivée passée en « gouttière » : rien d’écrit, renvoi vers la déclaration hors-sol', async () => {
    const z = await zoneOuverte();
    await toucher(bouton('Modifier F-P1', z));
    const f = dialogueOuEchec('Modifier F-P1');
    await remplir(liste('Sorte', f), 'gouttiere');
    const avant = tout();
    await toucher(bouton('Enregistrer', f));
    await attendre(() => /hors-sol/i.test(texte(document.querySelector('[role="alert"]'))) || ligne('emplacement', ID.p1).sorte === 'gouttiere', 'réponse');
    expect(tout()).toEqual(avant);
  });

  it('… et le gérant ouvre la déclaration de cette planche d’un tap', async () => {
    const z = await zoneOuverte(true);
    await toucher(bouton('Modifier F-P1', z));
    const f = dialogueOuEchec('Modifier F-P1');
    await remplir(liste('Sorte', f), 'gouttiere');
    await toucher(bouton('Enregistrer', f));
    await attendre(() => aBouton('Fraises hors-sol ? Le déclarer', f), 'proposition');
    await toucher(bouton('Fraises hors-sol ? Le déclarer', f));
    await attendre(() => [...document.querySelectorAll('input')].some((i) => i.getAttribute('aria-label') === 'Pains de F-P1'), 'déclaration ouverte');
    expect(champ('F-P1').checked).toBe(true);
  });

  it('gouttière déjà cultivée sans places : signalée, jamais corrigée seule', async () => {
    await emplacement(ID.g1, 'F-G1', 'gouttiere');
    const s4 = await serie(ID.s4, '2026-09-07', 30, 'en_cours');
    await occupation(ID.o6, ID.g1, ID.s4, 30, s4);
    const avant = tout();
    b.remiseAZero();
    const z = await zoneOuverte();
    await attendre(() => /sans places/i.test(texte(z)), 'signalement dans la zone');
    expect(b.transactions()).toBe(0);
    expect(tout()).toEqual(avant);
  });

  /** F-P1 déclarée (deux séries en pains), écran « Ma ferme » ouvert par le gérant. */
  async function gouttiereAModifier(gerant?: boolean): Promise<HTMLElement> {
    await declarer(await ouvrir());
    const z = await zoneOuverte(gerant);
    await toucher(bouton('Modifier F-P1', z));
    const f = dialogueOuEchec('Modifier F-P1');
    await remplir(liste('Sorte', f), 'planche');
    await toucher(bouton('Enregistrer', f));
    return f;
  }

  it('gouttière cultivée repassée en planche : rien d’écrit ; le gérant compte en mètres d’un tap, avec aperçu, et annule', async () => {
    const f = await gouttiereAModifier(true);
    await attendre(() => aBouton(/Compter en mètres/, f), 'proposition');
    const avant = tout();
    await toucher(bouton(/Compter en mètres/, f));
    await attendre(() => dialogue('Revenir en planche') !== undefined && document.querySelector('[data-testid="apercu-retour"]') !== null, 'retour ouvert');
    const r = dialogueOuEchec('Revenir en planche');
    expect(texte(document.querySelector('[data-testid="apercu-retour"]'))).toMatch(/F-P1.*10 pains → 10 m.*20 pains → 20 m/);
    expect(tout()).toEqual(avant);
    await toucher(bouton('Compter en mètres', r));
    await attendre(() => ligne('emplacement', ID.p1).sorte === 'planche', 'planche');
    expect(ligne('occupation', ID.o1)).toMatchObject({ longueur_m: 10, nombre_places: null });
    await toucher(bouton('Annuler', document.querySelector('.hors-sol-bandeau') ?? document));
    await attendre(() => ligne('emplacement', ID.p1).sorte === 'gouttiere', 'annulé');
    expect(tout()).toEqual(avant);
  });

  it('équipier : refusé avant d’écrire, avec le gérant pour suite', async () => {
    const f = await gouttiereAModifier();
    await attendre(() => texte(f.querySelector('[role="alert"]')).includes('gérant'), 'phrase');
    expect(aBouton(/Compter en mètres/, f)).toBe(false);
    expect(ligne('emplacement', ID.p1).sorte).toBe('gouttiere');
  });

  it('planche déjà cultivée en pains : signalée dans sa zone, jamais corrigée seule', async () => {
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE occupation SET longueur_m = NULL, nombre_places = 30 WHERE id = ?', [ID.o5]);
    });
    const avant = tout();
    const z = await zoneOuverte(true);
    await attendre(() => texte(z).includes('F-P2 : planche cultivée en pains'), 'signalement');
    expect(aBouton(/Compter en mètres/, z)).toBe(true);
    expect(tout()).toEqual(avant);
  });
});
