/**
 * T152, suites — ce que declarer.test.tsx ne couvre pas : la planche manquante nommée et ajoutable, les
 * gouttières déjà en défaut, « plants par pain » jamais deviné, et une ferme qui change entre l'aperçu et
 * l'écriture ou l'annulation.
 */
import { calculerDatesSerie, type ParametresItineraire } from '@planif/core';
import { TABLES_LOCALES, type NomTableLocale } from '@planif/sync';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FERME } from '../parcellaire/test/ferme-neuve.ts';
import { creerBanc, lire, MAINTENANT, type Banc } from '../parcellaire/test/outils.ts';
import { besoinsDeSaisie, blocages, planchesProposees, preparer, sansPlaces, type Choix } from './calculs.ts';
import { lireHorsSol, type DonneesHorsSol } from './donnees.ts';
import { declarer, FermeChangee, type ContexteHorsSol } from './ecritures.ts';

const JOUR = '2026-10-19';
const id = (n: number) => `0192f0c1-1521-7000-8000-${n.toString(16).padStart(12, '0')}`;
const [ZONE, AUTRE_ZONE, SAISON, FAMILLE, FRAISE, RADIS, ITI] = [1, 2, 3, 4, 5, 6, 7].map(id) as [string, string, string, string, string, string, string];
const COMMUNS = { periodeUsage: null, typeAbri: 'serre', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, margeSecurite: 0, rendementAttendu: null, perenne: null };
const AU_SOL = { mode: 'plant_achete', ...COMMUNS, densite: { facon: 'ecartement', rangsParPlanche: 2, ecartementSurRangCm: 30 } };
const SEMEE = { ...AU_SOL, mode: 'semis_direct' };
const enPains = (trous: number) => ({ mode: 'plant_achete', ...COMMUNS, densite: { facon: 'contenants', trousParContenant: trous } });
const DATES = calculerDatesSerie(AU_SOL as unknown as ParametresItineraire, { type: 'plantation', date: '2026-09-07' as never });

let b: Banc;
async function ajouter(table: NomTableLocale, ligne: Record<string, string | number | null>): Promise<void> {
  const colonnes = ['id', ...Object.keys(TABLES_LOCALES[table])];
  const l: Record<string, string | number | null> = { cree_le: '2026-01-01T08:00:00.000Z', modifie_le: '2026-01-01T08:00:00.000Z', supprime_le: null, ...ligne };
  await b.base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, colonnes.map((c) => l[c] ?? null));
  });
}
const ecrire = (sql: string, p: readonly unknown[]) => b.base.writeTransaction(async (tx) => { await tx.execute(sql, [...p]); });
const planche = (i: string, code: string, o: Record<string, string | number | null> = {}) =>
  ajouter('emplacement', { id: i, ferme_id: FERME, zone_id: ZONE, code, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, nombre_pains: null, actif_du: '2025-01-01', actif_au: null, remplace: '[]', ...o });
const itineraire = (i: string, especeId: string, parametres: object, fermeId: string | null = FERME, varieteId: string | null = null) =>
  ajouter('itineraire', { id: i, ferme_id: fermeId, espece_id: especeId, variete_id: varieteId, nom: 'x', mode: 'plant_achete', parametres: JSON.stringify(parametres) });
async function serie(i: string, sur: readonly (readonly [string, number])[], parametres: object = AU_SOL, especeId = FRAISE): Promise<void> {
  const semee = parametres === SEMEE;
  const d = semee ? calculerDatesSerie(SEMEE as unknown as ParametresItineraire, { type: 'semis', date: '2026-09-07' as never }) : DATES;
  await ajouter('serie', { id: i, ferme_id: FERME, saison_id: SAISON, espece_id: especeId, variete_id: null, itineraire_id: ITI, parametres: JSON.stringify(parametres), ancre_type: semee ? 'semis' : 'plantation', ancre_date: '2026-09-07', prevu_semis_pepiniere: null, prevu_mise_en_place: d.miseEnPlace, prevu_debut_recolte: d.debutRecolte, prevu_fin_recolte: d.finRecolte, longueur_m: sur.reduce((t, [, l]) => t + l, 0), nombre_plants: null, statut: 'en_cours', rotation_acceptee: null });
  for (const [k, [emplacement, longueur]] of sur.entries()) {
    await ajouter('occupation', { id: `${i.slice(0, -4)}f${String(k)}${i.slice(-2)}`, ferme_id: FERME, emplacement_id: emplacement, serie_id: i, plantation_id: null, evenement_id: null, longueur_m: longueur, nombre_places: null, position_m: null, prevu_du: d.miseEnPlace, prevu_au: d.finRecolte, reel_du: null, reel_au: null });
  }
}

const [P1, P2, P3, G1, S1, S2] = [17, 18, 19, 20, 33, 34].map(id) as [string, string, string, string, string, string];
const donnees = (): Promise<DonneesHorsSol> => lireHorsSol((sql, p) => b.porte.lire(sql, p), FERME, JOUR);
const choix = (ids: readonly string[], o: Partial<Choix> = {}): Choix => ({ ids, pains: Object.fromEntries(ids.map((i) => [i, 30])), plantsParPain: 12, grainesParTrou: null, ...o });
const ctx = (): ContexteHorsSol => ({ porte: b.porte, fermeId: FERME, aujourdhui: JOUR, maintenant: () => MAINTENANT });
const lignes = (table: string) => lire(b, `SELECT * FROM ${table} ORDER BY id`).map((l) => ({ ...l, modifie_le: null }));
const tout = () => ['emplacement', 'serie', 'occupation'].map(lignes);
async function declarerSur(c: Choix): Promise<(() => Promise<void>) | null> {
  const p = preparer(await donnees(), c, JOUR);
  if (!p.ok) throw new Error(p.message);
  return declarer(ctx(), c, p.ecritures);
}

beforeEach(async () => {
  b = await creerBanc();
  for (const [z, nom] of [[ZONE, 'Serre fraises'], [AUTRE_ZONE, 'Tunnel 2']] as const) await ajouter('zone', { id: z, ferme_id: FERME, nom, zone_parente_id: null, type_abri: 'serre', surface_m2: null, contour: null, equipements_abri: null });
  await ajouter('famille', { id: FAMILLE, ferme_id: null, nom: 'Rosacées', delai_retour_minimal_ans: 3, delai_retour_conseille_ans: 4 });
  for (const [e, nom] of [[FRAISE, 'Fraise'], [RADIS, 'Radis']] as const) await ajouter('espece', { id: e, ferme_id: null, famille_id: FAMILLE, nom, categorie: 'petit_fruit', perenne: 0, unite_recolte: 'kg', delai_retour_minimal_ans: null, delai_retour_conseille_ans: null, profil_croissance: null });
  await planche(P1, 'F-P1');
  await planche(P2, 'F-P2');
  await planche(P3, 'X-1', { zone_id: AUTRE_ZONE });
});
afterEach(() => {
  b.base.fermer();
});

describe('T152 suites : une série à cheval', () => {
  it('la planche manquante est nommée, même dans une autre zone, et s’ajoute ; ses pains comptent dans la série', async () => {
    await serie(S1, [[P1, 30], [P3, 15]]);
    const d = await donnees();
    expect(blocages(d, [P1], JOUR)).toEqual([{ plancheId: P3, code: 'X-1', libelle: 'Fraise', ajoutable: true }]);
    expect(planchesProposees(d, P1, [], JOUR).map((p) => p.emplacement.code)).toEqual(['F-P1', 'F-P2']);
    expect(planchesProposees(d, P1, [P3], JOUR).map((p) => p.emplacement.code)).toEqual(['F-P1', 'F-P2', 'X-1']);
    expect(blocages(d, [P1, P3], JOUR)).toEqual([]);
    await declarerSur(choix([P1, P3]));
    expect(lire(b, 'SELECT nombre_plants FROM serie WHERE id = ?', [S1])).toEqual([{ nombre_plants: 540 }]);
  });

  it('une gouttière où la série est déjà en pains ne bloque pas, et garde sa part', async () => {
    await planche(G1, 'F-G1', { sorte: 'gouttiere', nombre_pains: 30 });
    await serie(S1, [[P1, 30], [G1, 10]]);
    await ecrire('UPDATE occupation SET longueur_m = NULL, nombre_places = 10 WHERE emplacement_id = ?', [G1]);
    expect(blocages(await donnees(), [P1], JOUR)).toEqual([]);
    await declarerSur(choix([P1]));
    expect(lire(b, 'SELECT nombre_plants FROM serie WHERE id = ?', [S1])).toEqual([{ nombre_plants: 480 }]);
  });
});

describe('T152 suites : rien n’est deviné', () => {
  it('l’itinéraire de la ferme passe avant la bibliothèque ; deux valeurs différentes : rien n’est proposé', async () => {
    await serie(S1, [[P1, 30]]);
    await itineraire(id(50), FRAISE, enPains(12), null);
    expect(besoinsDeSaisie(await donnees(), [P1], JOUR)).toMatchObject({ plants: true, plantsProposes: 12, graines: false });
    await itineraire(id(51), FRAISE, enPains(10));
    expect(besoinsDeSaisie(await donnees(), [P1], JOUR).plantsProposes).toBe(10);
    await itineraire(id(52), FRAISE, enPains(8));
    expect(besoinsDeSaisie(await donnees(), [P1], JOUR).plantsProposes).toBeNull();
  });

  it('fraise connue et radis inconnu ensemble : rien n’est proposé ; planche vide : rien n’est demandé', async () => {
    await itineraire(id(50), FRAISE, enPains(12), null);
    await serie(S1, [[P1, 15]]);
    await serie(S2, [[P1, 15]], AU_SOL, RADIS);
    expect(besoinsDeSaisie(await donnees(), [P1], JOUR).plantsProposes).toBeNull();
    expect(besoinsDeSaisie(await donnees(), [P2], JOUR).plants).toBe(false);
    expect(preparer(await donnees(), choix([P2], { plantsParPain: null }), JOUR).ok).toBe(true);
  });

  it('série semée en place : les graines par trou se demandent', async () => {
    await serie(S1, [[P1, 30]], SEMEE, RADIS);
    expect(besoinsDeSaisie(await donnees(), [P1], JOUR)).toMatchObject({ graines: true, grainesProposees: null });
    const sans = preparer(await donnees(), choix([P1]), JOUR);
    expect(!sans.ok && sans.message).toMatch(/graines par trou/);
    expect(preparer(await donnees(), choix([P1], { grainesParTrou: 3 }), JOUR).ok).toBe(true);
  });
});

describe('T152 suites : la ferme a changé entre-temps', () => {
  it('entre l’aperçu et « Déclarer » : rien ne s’écrit', async () => {
    await serie(S1, [[P1, 10]]);
    const p = preparer(await donnees(), choix([P1]), JOUR);
    if (!p.ok) throw new Error(p.message);
    await serie(S2, [[P1, 20]]);
    const avant = tout();
    await expect(declarer(ctx(), choix([P1]), p.ecritures)).rejects.toThrow(FermeChangee);
    expect(tout()).toEqual(avant);
  });

  it('annulation après l’aller-retour du serveur (clés rangées autrement) : tout revient', async () => {
    await serie(S1, [[P1, 30]]);
    const avant = tout();
    const annuler = await declarerSur(choix([P1]));
    const { parametres } = lire(b, 'SELECT parametres FROM serie WHERE id = ?', [S1])[0] ?? {};
    const inverse = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(String(parametres)) as object).reverse()));
    await ecrire('UPDATE serie SET parametres = ?, modifie_le = ? WHERE id = ?', [inverse, '2026-10-19T09:00:00.000Z', S1]);
    await annuler?.();
    expect(tout()).toEqual(avant);
  });

  it('annulation quand une culture a été posée en pains depuis : refusée, rien ne change', async () => {
    await serie(S1, [[P1, 10]]);
    const annuler = await declarerSur(choix([P1]));
    await serie(S2, [[P1, 5]], enPains(12));
    await ecrire('UPDATE occupation SET longueur_m = NULL, nombre_places = 5 WHERE serie_id = ?', [S2]);
    const avant = tout();
    await expect(annuler?.()).rejects.toThrow(FermeChangee);
    expect(tout()).toEqual(avant);
  });
});

describe('T152 suites : gouttière déjà en défaut', () => {
  it('proposée avec ses pains, corrigée par la même déclaration, sans retour aux mètres', async () => {
    await planche(G1, 'F-G1', { sorte: 'gouttiere', nombre_pains: 25 });
    await serie(S1, [[G1, 30]]);
    const d = await donnees();
    expect([...sansPlaces(d, JOUR)]).toEqual([G1]);
    expect(planchesProposees(d, P1, [], JOUR).map((p) => p.emplacement.code)).toContain('F-G1');
    expect(await declarerSur(choix([G1], { pains: { [G1]: 25 } }))).toBeNull();
    expect(sansPlaces(await donnees(), JOUR).size).toBe(0);
    expect(lire(b, 'SELECT nombre_places FROM occupation WHERE serie_id = ?', [S1])).toEqual([{ nombre_places: 25 }]);
  });
});
