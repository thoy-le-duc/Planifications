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
import { ordresPlantation, preparerAnnulationArrachage, preparerArrachages } from '../plantation/ecritures.ts';
import { defaireSerie } from '../serie/ecritures.ts';
import { blocages, culturesASaisir, planchesProposees, preparer, sansPlaces, type Choix, type SaisieCulture } from './calculs.ts';
import { ConversionRefusee, ecrireOuConvertir, phraseDUnite } from './convertir.ts';
import { lireAnciennes, lireHorsSol, type DonneesHorsSol } from './donnees.ts';
import { declarer, FermeChangee, revenirEnPlanche, type ContexteHorsSol } from './ecritures.ts';
import { blocagesRetour, densitesAChoisir, preparerRetour, type ChoixRetour } from './retour.ts';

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
/** La même saisie pour toutes les cultures (12 plants par pain), sauf `saisie`. */
async function choix(ids: readonly string[], saisie: Partial<SaisieCulture> = {}, pains = 30): Promise<Choix> {
  const cultures = culturesASaisir(await donnees(), ids, JOUR);
  return { ids, pains: Object.fromEntries(ids.map((i) => [i, pains])), saisies: Object.fromEntries(cultures.map((c) => [c.cle, { plants: 12, graines: null, ...saisie }])) };
}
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
    await declarerSur(await choix([P1, P3]));
    expect(lire(b, 'SELECT nombre_plants FROM serie WHERE id = ?', [S1])).toEqual([{ nombre_plants: 540 }]);
  });

  it('une gouttière où la série est déjà en pains ne bloque pas, et garde sa part', async () => {
    await planche(G1, 'F-G1', { sorte: 'gouttiere', nombre_pains: 30 });
    await serie(S1, [[P1, 30], [G1, 10]]);
    await ecrire('UPDATE occupation SET longueur_m = NULL, nombre_places = 10 WHERE emplacement_id = ?', [G1]);
    expect(blocages(await donnees(), [P1], JOUR)).toEqual([]);
    await declarerSur(await choix([P1]));
    expect(lire(b, 'SELECT nombre_plants FROM serie WHERE id = ?', [S1])).toEqual([{ nombre_plants: 480 }]);
  });
});

describe('T152 suites : rien n’est deviné', () => {
  const proposes = async (ids: readonly string[]) => culturesASaisir(await donnees(), ids, JOUR).map((c) => [c.libelle, c.plantsProposes]);

  it('l’itinéraire de la ferme passe avant la bibliothèque ; deux valeurs différentes : rien n’est proposé', async () => {
    await serie(S1, [[P1, 30]]);
    await itineraire(id(50), FRAISE, enPains(12), null);
    expect(await proposes([P1])).toEqual([['Fraise', 12]]);
    await itineraire(id(51), FRAISE, enPains(10));
    expect(await proposes([P1])).toEqual([['Fraise', 10]]);
    await itineraire(id(52), FRAISE, enPains(8));
    expect(await proposes([P1])).toEqual([['Fraise', null]]);
  });

  it('fraise connue et radis inconnu ensemble : un champ chacun ; planche vide : rien n’est demandé', async () => {
    await itineraire(id(50), FRAISE, enPains(12), null);
    await serie(S1, [[P1, 15]]);
    await serie(S2, [[P1, 15]], AU_SOL, RADIS);
    expect(await proposes([P1])).toEqual([['Fraise', 12], ['Radis', null]]);
    expect(await proposes([P2])).toEqual([]);
    expect(preparer(await donnees(), await choix([P2]), JOUR).ok).toBe(true);
    const [fraise, radis] = culturesASaisir(await donnees(), [P1], JOUR);
    await declarerSur({ ids: [P1], pains: { [P1]: 30 }, saisies: { [fraise?.cle ?? '']: { plants: 12, graines: null }, [radis?.cle ?? '']: { plants: 40, graines: null } } });
    expect(lire(b, 'SELECT nombre_plants FROM serie ORDER BY id')).toEqual([{ nombre_plants: 180 }, { nombre_plants: 600 }]);
  });

  it('série semée en place : les graines par trou se demandent', async () => {
    await serie(S1, [[P1, 30]], SEMEE, RADIS);
    expect(culturesASaisir(await donnees(), [P1], JOUR)).toMatchObject([{ semee: true, grainesProposees: null }]);
    const sans = preparer(await donnees(), await choix([P1]), JOUR);
    expect(!sans.ok && sans.message).toMatch(/graines par trou/);
    expect(preparer(await donnees(), await choix([P1], { graines: 3 }), JOUR).ok).toBe(true);
  });
});

describe('T152 suites : la ferme a changé entre-temps', () => {
  it('entre l’aperçu et « Déclarer » : rien ne s’écrit', async () => {
    await serie(S1, [[P1, 10]]);
    const c = await choix([P1]);
    const p = preparer(await donnees(), c, JOUR);
    if (!p.ok) throw new Error(p.message);
    await serie(S2, [[P1, 20]]);
    const avant = tout();
    await expect(declarer(ctx(), c, p.ecritures)).rejects.toThrow(FermeChangee);
    expect(tout()).toEqual(avant);
  });

  it('annulation après l’aller-retour du serveur (clés rangées autrement) : tout revient', async () => {
    await serie(S1, [[P1, 30]]);
    const avant = tout();
    const annuler = await declarerSur(await choix([P1]));
    const { parametres } = lire(b, 'SELECT parametres FROM serie WHERE id = ?', [S1])[0] ?? {};
    const inverse = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(String(parametres)) as object).reverse()));
    await ecrire('UPDATE serie SET parametres = ?, modifie_le = ? WHERE id = ?', [inverse, '2026-10-19T09:00:00.000Z', S1]);
    await annuler?.();
    expect(tout()).toEqual(avant);
  });

  it('annulation quand une culture a été posée en pains depuis : refusée, rien ne change', async () => {
    await serie(S1, [[P1, 10]]);
    const annuler = await declarerSur(await choix([P1]));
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
    expect(await declarerSur(await choix([G1], {}, 25))).toBeNull();
    expect(sansPlaces(await donnees(), JOUR).size).toBe(0);
    expect(lire(b, 'SELECT nombre_places FROM occupation WHERE serie_id = ?', [S1])).toEqual([{ nombre_places: 25 }]);
  });
});

// ── Relecture critique ───────────────────────────────────────────────────────────────────────

describe('T152 relecture : une série déjà en pains garde sa valeur', () => {
  beforeEach(async () => {
    await planche(G1, 'F-G1', { sorte: 'gouttiere', nombre_pains: 30 });
    await serie(S1, [[G1, 15]], enPains(8));
    await serie(S2, [[P1, 15]]);
    await itineraire(id(50), FRAISE, enPains(12), null);
  });

  it('elle a son champ à elle ; gardée, ses paramètres ne changent pas', async () => {
    const cultures = culturesASaisir(await donnees(), [G1, P1], JOUR);
    expect(cultures.map((c) => [c.dejaEnPains, c.plantsProposes]).sort()).toEqual([[false, 12], [true, 8]]);
    const saisies = Object.fromEntries(cultures.map((c) => [c.cle, { plants: c.plantsProposes, graines: null }]));
    const [avant] = lire(b, 'SELECT parametres FROM serie WHERE id = ?', [S1]);
    await declarerSur({ ids: [G1, P1], pains: { [G1]: 30, [P1]: 30 }, saisies });
    expect(lire(b, 'SELECT parametres FROM serie WHERE id = ?', [S1])).toEqual([avant]);
    expect(lire(b, 'SELECT nombre_plants FROM serie ORDER BY id')).toEqual([{ nombre_plants: 120 }, { nombre_plants: 180 }]);
  });

  it('changée, l’aperçu le dit', async () => {
    const p = preparer(await donnees(), await choix([G1]), JOUR);
    expect(p.ok && p.lignes.map((l) => l.change)).toEqual(['8 plants par pain deviennent 12']);
  });
});

describe('T152 relecture : rouvrir une culture sur un emplacement qui a changé d’unité', () => {
  const PL_DU = '2025-03-01';
  async function arracheePuisDeclaree(): Promise<string> {
    const p = ordresPlantation(FERME, { especeId: FRAISE, varieteId: null, nombrePlants: null, datePlantation: PL_DU as never, precisionDate: 'jour', emplacements: [{ id: P1, longueurM: 30 }] });
    await b.porte.ecrireEnsemble(p.ordres);
    await b.porte.ecrireEnsemble((await preparerArrachages(b.porte, [{ plantationId: p.id, date: '2026-10-01', emplacementIds: [P1] }])).ordres);
    await declarerSur(await choix([P1]));
    return p.id;
  }
  const enPlace = () => lire(b, 'SELECT reel_au, longueur_m, nombre_places FROM occupation WHERE plantation_id IS NOT NULL');

  it('gérant : l’arrachage s’annule, la culture revient en pains, et c’est dit', async () => {
    const plantation = await arracheePuisDeclaree();
    b.remiseAZero();
    const dit = await ecrireOuConvertir(b.porte, (await preparerAnnulationArrachage(b.porte, plantation)).ordres);
    expect(dit).toMatch(/F-P1 : 30 pains/);
    expect(enPlace()).toEqual([{ reel_au: null, longueur_m: null, nombre_places: 30 }]);
    expect(sansPlaces(await donnees(), JOUR).size).toBe(0);
  });

  it('équipier : rien n’est écrit, la phrase nomme la planche et le gérant', async () => {
    const plantation = await arracheePuisDeclaree();
    await ecrire("UPDATE membre SET role = 'equipier'", []);
    const avant = enPlace();
    const e: unknown = await ecrireOuConvertir(b.porte, (await preparerAnnulationArrachage(b.porte, plantation)).ordres).catch((x: unknown) => x);
    expect(phraseDUnite(e)).toMatch(/F-P1.*[Dd]emandez au gérant/);
    expect(enPlace()).toEqual(avant);
  });

  /** Une série finie sur F-P1 (gouttière depuis), dont on défait le raccourcissement. */
  async function serieRaccourcie(): Promise<Parameters<typeof defaireSerie>[1]> {
    await serie(S1, [[P1, 30]]);
    const [s] = lire(b, 'SELECT * FROM serie WHERE id = ?', [S1]);
    const [o] = lire(b, 'SELECT * FROM occupation WHERE serie_id = ?', [S1]);
    const courtes = calculerDatesSerie({ ...AU_SOL, dureeAvantRecolteJours: 5, fenetreRecolteJours: 5 } as unknown as ParametresItineraire, { type: 'plantation', date: '2026-09-07' as never });
    const [avant, apres] = [{ prevu_debut_recolte: s?.prevu_debut_recolte ?? null, prevu_fin_recolte: s?.prevu_fin_recolte ?? null, parametres: s?.parametres ?? null }, { prevu_debut_recolte: courtes.debutRecolte, prevu_fin_recolte: courtes.finRecolte, parametres: JSON.stringify({ ...AU_SOL, dureeAvantRecolteJours: 5, fenetreRecolteJours: 5 }) }];
    await ecrire('UPDATE serie SET prevu_debut_recolte = ?, prevu_fin_recolte = ?, parametres = ? WHERE id = ?', [...Object.values(apres), S1]);
    await ecrire('UPDATE occupation SET prevu_au = ? WHERE id = ?', [courtes.finRecolte, o?.id ?? null]);
    await declarerSur(await choix([P1]));
    return { serieId: S1, lignes: [{ table: 'serie', id: S1, avant, apres, supprimeLe: null, creee: false }, { table: 'occupation', id: String(o?.id), avant: { prevu_au: o?.prevu_au ?? null }, apres: { prevu_au: courtes.finRecolte }, supprimeLe: null, creee: false }] };
  }

  it('série finie rouverte par « Annuler » : en pains, avec les plants par pain de l’itinéraire', async () => {
    const ecriture = await serieRaccourcie();
    await itineraire(id(50), FRAISE, enPains(12), null);
    const r = await defaireSerie({ porte: b.porte, fermeId: FERME, maintenant: () => MAINTENANT }, ecriture);
    expect(r).toMatchObject({ converti: expect.stringMatching(/F-P1 : 30 pains/) as unknown });
    expect(lire(b, 'SELECT longueur_m, nombre_plants FROM serie WHERE id = ?', [S1])).toEqual([{ longueur_m: null, nombre_plants: 360 }]);
    expect(lire(b, 'SELECT longueur_m, nombre_places FROM occupation WHERE serie_id = ?', [S1])).toEqual([{ longueur_m: null, nombre_places: 30 }]);
  });

  it('… plants par pain inconnus : rien n’est écrit, et la phrase dit quoi faire', async () => {
    const ecriture = await serieRaccourcie();
    const avant = tout();
    const e: unknown = await defaireSerie({ porte: b.porte, fermeId: FERME, maintenant: () => MAINTENANT }, ecriture).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ConversionRefusee);
    expect(phraseDUnite(e)).toMatch(/itinéraire/);
    expect(tout()).toEqual(avant);
  });
});

describe('T152 relecture : une gouttière cultivée redevient une planche', () => {
  const choixRetour = (ids: readonly string[], itineraires: ChoixRetour['itineraires'] = {}): ChoixRetour => ({ ids, itineraires });
  async function revenir(c: ChoixRetour): Promise<(() => Promise<void>) | null> {
    const p = preparerRetour(await donnees(), await anciennes(), c, JOUR);
    if (!p.ok) throw new Error(p.message);
    return revenirEnPlanche(ctx(), c, p.ecritures);
  }
  const anciennes = () => lireAnciennes((sql, p) => b.porte.lire(sql, p), FERME);
  const modification = (n: number, table: string, ligne: string, avant: object, apres: object) =>
    ajouter('modification', { id: id(200 + n), ferme_id: FERME, nom_table: table, ligne_id: ligne, auteur_id: null, horodatage: `2026-10-1${String(n)}T08:00:00.000Z`, operation: 'modification', avant: JSON.stringify(avant), apres: JSON.stringify(apres), proposition_id: null });

  it('sans la conversion, la porte refuse ; avec elle, mètres et densité de l’itinéraire de la série, puis « Annuler » remet tout', async () => {
    await itineraire(ITI, FRAISE, AU_SOL);
    await serie(S1, [[P1, 10]]);
    await declarerSur(await choix([P1]));
    const avant = tout();
    await expect(b.porte.ecrireEnsemble([{ sql: "UPDATE emplacement SET sorte = 'planche', nombre_pains = NULL WHERE id = ?", parametres: [P1] }])).rejects.toThrow(/F-P1/);
    const annuler = await revenir(choixRetour([P1]));
    expect(lire(b, 'SELECT sorte, nombre_pains FROM emplacement WHERE id = ?', [P1])).toEqual([{ sorte: 'planche', nombre_pains: null }]);
    expect(lire(b, 'SELECT longueur_m, nombre_places FROM occupation')).toEqual([{ longueur_m: 10, nombre_places: null }]);
    const [s] = lire(b, 'SELECT parametres, longueur_m, nombre_plants FROM serie WHERE id = ?', [S1]);
    expect(s).toMatchObject({ longueur_m: 10, nombre_plants: null });
    expect(JSON.parse(String(s?.parametres))).toMatchObject({ densite: AU_SOL.densite });
    await annuler?.();
    expect(tout()).toEqual(avant);
  });

  it('l’historique d’abord : les mètres, la place et la densité d’avant, tant que les pains n’ont pas changé', async () => {
    await serie(S1, [[P1, 10.4]]);
    const occupation = String(lire(b, 'SELECT id FROM occupation')[0]?.id);
    await declarerSur(await choix([P1]));
    const autre = { ...AU_SOL, densite: { facon: 'ecartement', rangsParPlanche: 3, ecartementSurRangCm: 25 } };
    await modification(1, 'Occupation', occupation, { longueur_m: 10.4, position_m: 2 }, { nombre_places: 11 });
    await modification(2, 'Serie', S1, { parametres: autre }, { parametres: enPains(12) });
    await revenir(choixRetour([P1]));
    expect(lire(b, 'SELECT longueur_m, position_m FROM occupation')).toEqual([{ longueur_m: 10.4, position_m: 2 }]);
    expect(JSON.parse(String(lire(b, 'SELECT parametres FROM serie')[0]?.parametres))).toMatchObject({ densite: autre.densite });
  });

  it('série née en pains : la densité se choisit, jamais devinée ; à cheval sur deux gouttières, les deux ensemble', async () => {
    await planche(G1, 'F-G1', { sorte: 'gouttiere', nombre_pains: 30 });
    await itineraire(ITI, FRAISE, enPains(12));
    await itineraire(id(51), FRAISE, AU_SOL);
    await serie(S1, [[P1, 30], [G1, 15]], enPains(12));
    await ecrire('UPDATE emplacement SET sorte = ?, nombre_pains = 30 WHERE id = ?', ['gouttiere', P1]);
    await ecrire('UPDATE occupation SET nombre_places = longueur_m, longueur_m = NULL', []);
    const d = await donnees();
    expect(blocagesRetour(d, [P1], JOUR).map((x) => x.code)).toEqual(['F-G1']);
    expect(densitesAChoisir(d, await anciennes(), [P1, G1], JOUR)).toMatchObject([{ serieId: S1, choix: [{ id: id(51) }] }]);
    expect(preparerRetour(d, await anciennes(), choixRetour([P1, G1]), JOUR).ok).toBe(false);
    await revenir(choixRetour([P1, G1], { [S1]: id(51) }));
    expect(lire(b, 'SELECT longueur_m FROM serie')).toEqual([{ longueur_m: 45 }]);
  });
});
