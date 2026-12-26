// @vitest-environment happy-dom
/**
 * Tests d'acceptation T162 — récolte : une question quand la quantité étonne
 * (docs/backlog/T162-quantite-etonnante.md). Vrai écran, ferme du jour au 15 juillet 2026, à
 * laquelle on ajoute une série de carottes (3 kg/m sur 30 m), une série sans rendement et des
 * asperges sans campagne. Sans réseau.
 *
 * ── Contrat ─────────────────────────────────────────────────────────────────────────────────
 *
 * Pavé de récolte : une fois la référence de la culture lue, le dialogue « Récolte » porte
 * data-quantite="lue". « Valider » une quantité étonnante ouvre un alertdialog (« Quantité à
 * confirmer ») : data-testid="quantite-etonnante", « Oui, c’est ça » et « Corriger ». Sous délai
 * avant récolte : un seul alertdialog, « Récolter quand même ? », le délai d'abord.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import type { ModuleEcranAujourdhui } from './test/contrat.ts';
import { ecrireFermeDuJour, ESPECE, FERME, SERIE, UTILISATEUR } from './test/ferme-du-jour.ts';
import { attendre, bouton, dialogue, dialogueOuEchec, texte, toucher } from '../itineraires/test/outils.ts';

const CHEMIN_ECRAN = './index.ts';
const AUJOURDHUI = '2026-07-15';
const C = '2026-01-01T08:00:00.000Z';
const id = (n: number) => `0192f0c1-6262-7000-8000-${n.toString(16).padStart(12, '0')}`;
const ZONE_PLEIN_CHAMP = '0192f0c1-1313-7000-8000-000000000011';

const CAROTTES = id(1);
const SANS_RENDEMENT = id(2);
const ASPERGES = id(3);
const BOUILLIE = id(4);
const PLANCHE = (n: number) => id(0x200 + n);

let ecran: ModuleEcranAujourdhui;
let base: BaseMemoire;
let porte: PorteDonnees;
let avant: Set<string>;
let conteneur: HTMLDivElement;
let racine: Root;

beforeAll(async () => {
  ecran = (await import(/* @vite-ignore */ CHEMIN_ECRAN)) as ModuleEcranAujourdhui;
  // Le morceau que l'écran charge à la demande : transformé avant le premier test, dont l'attente est courte.
  await import('./quantite.ts');
});

interface LigneEvenement {
  readonly id: string;
  readonly note: string | null;
  readonly detail: string;
}
const nouveaux = (): LigneEvenement[] => base.lireDirect<LigneEvenement>('SELECT * FROM evenement ORDER BY horodatage, id').filter((e) => !avant.has(e.id));
const quantites = (): number[] => nouveaux().map((e) => (JSON.parse(e.detail) as { quantite: number }).quantite);

async function inserer(table: string, l: Readonly<Record<string, string | number | null>>): Promise<void> {
  const colonnes = Object.keys(l);
  await base.writeTransaction(async (tx) => {
    await tx.execute(`INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(l));
  });
}

async function planche(n: number): Promise<string> {
  await inserer('emplacement', { id: PLANCHE(n), ferme_id: FERME, zone_id: ZONE_PLEIN_CHAMP, code: `A-${String(n).padStart(2, '0')}`, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2024-01-01', actif_au: null, remplace: '[]', cree_le: C, modifie_le: C });
  return PLANCHE(n);
}

let numero = 0x400;
interface Note {
  readonly serie?: string;
  readonly planches?: readonly string[];
  readonly unite?: string;
  readonly annule?: boolean;
}
/** Une récolte déjà au journal (et son annulation). */
async function recolte(date: string, quantite: number, n: Note): Promise<void> {
  const l = { ferme_id: FERME, type: 'recolte', date, auteur_id: UTILISATEUR, source: 'tap', serie_id: n.serie ?? null, campagne_id: null, emplacement_ids: JSON.stringify(n.planches ?? []), note: null, photos: '[]', detail: JSON.stringify({ quantite, unite: n.unite ?? 'kg', categorie: null }) };
  const origine = id(numero++);
  await inserer('evenement', { ...l, id: origine, horodatage: `${date}T07:00:00.000Z`, remplace_sorte: null, remplace_evenement_id: null, cree_le: `${date}T07:00:00.000Z` });
  if (n.annule === true) await inserer('evenement', { ...l, id: id(numero++), horodatage: `${date}T08:00:00.000Z`, remplace_sorte: 'annulation', remplace_evenement_id: origine, cree_le: `${date}T08:00:00.000Z` });
}

/** Une série de carottes (kg) de 30 m sur la planche `n`, semée en mai ; `rendement` en kg/m. */
async function serie(sid: string, n: number, rendement: number | null): Promise<void> {
  const modele = base.lireDirect<{ parametres: string }>('SELECT parametres FROM serie WHERE id = ?', [SERIE.carotte])[0]?.parametres ?? '{}';
  const parametres = JSON.stringify({ ...(JSON.parse(modele) as object), rendementAttendu: rendement === null ? null : { par: 'metre', quantite: rendement, unite: 'kg' } });
  await inserer('serie', { id: sid, ferme_id: FERME, saison_id: null, espece_id: ESPECE.carotte, variete_id: null, itineraire_id: null, parametres, ancre_type: 'semis', ancre_date: '2026-05-01', prevu_semis_pepiniere: null, prevu_mise_en_place: '2026-05-01', prevu_debut_recolte: '2026-09-01', prevu_fin_recolte: '2026-09-30', longueur_m: 30, nombre_plants: null, statut: 'en_cours', cree_le: C, modifie_le: C, supprime_le: null });
  await inserer('occupation', { id: id(0x100 + n), ferme_id: FERME, emplacement_id: await planche(n), serie_id: sid, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: '2026-05-01', prevu_au: '2026-09-30', reel_du: '2026-05-01', reel_au: null, cree_le: C, modifie_le: C });
}

/** 40 griffes d'asperges sur A-03, sans campagne ; 1,5 kg par plant à l'itinéraire : 60 kg par an. */
async function asperges(rendement: number | null): Promise<void> {
  await inserer('plantation', { id: ASPERGES, ferme_id: FERME, espece_id: ESPECE.asperge, variete_id: null, date_plantation: '2019-03-01', nombre_plants: 40, date_arrachage: null, cree_le: C, modifie_le: C });
  await inserer('occupation', { id: id(0x103), ferme_id: FERME, emplacement_id: await planche(3), serie_id: null, plantation_id: ASPERGES, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2019-03-01', prevu_au: '9999-12-31', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });
  if (rendement !== null) {
    await inserer('itineraire', { id: id(0x301), ferme_id: FERME, espece_id: ESPECE.asperge, variete_id: null, nom: 'Asperges', mode: 'plant_achete', parametres: JSON.stringify({ mode: 'plant_achete', perenne: { rendementParPlantParAn: { par: 'plant', quantite: rendement, unite: 'kg' } } }), cree_le: C, modifie_le: C, supprime_le: null });
  }
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${AUJOURDHUI}T09:00:00.000Z`) });
  base = creerBaseMemoire(SCHEMA_LOCAL);
  await ecrireFermeDuJour(base, AUJOURDHUI);
  await serie(CAROTTES, 1, 3);
  await serie(SANS_RENDEMENT, 2, null);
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
  base.fermer();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const recolteOuverte = () => dialogueOuEchec('Récolte');
const question = () => conteneur.querySelector('[data-testid="quantite-etonnante"]');
const phrase = () => {
  const q = question();
  return q === null ? null : texte(q).replace(/\s+/g, ' ');
};

async function ouvrir(cible: string): Promise<void> {
  avant = new Set(base.lireDirect<{ id: string }>('SELECT id FROM evenement').map((e) => e.id));
  const Ecran = ecran.EcranAujourdhui;
  await act(async () => {
    racine.render(<Ecran porte={porte} fermeId={FERME} aujourdhui={() => AUJOURDHUI} />);
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('[data-testid="tache"]') !== null, 'tâches affichées');
  await toucher(bouton(/^Noter une récolte/, conteneur));
  await attendre(() => dialogue('Récolte') !== undefined, 'la récolte s’ouvre');
  await toucher(bouton(/^Autre culture/, recolteOuverte()));
  const carte = () => recolteOuverte().querySelector<HTMLElement>(`[data-testid="choix-culture"][data-cible="${cible}"]`);
  await attendre(() => carte() !== null, 'culture proposée');
  const proposee = carte();
  if (proposee !== null) await toucher(proposee);
}
const lue = () => attendre(() => recolteOuverte().dataset.quantite === 'lue', 'référence lue');
async function taper(chiffres: string): Promise<void> {
  for (const c of chiffres) await toucher(bouton(c === ',' ? 'Virgule' : c, recolteOuverte()));
}
async function valider(): Promise<void> {
  await toucher(bouton(/^Valider/, recolteOuverte()));
}
async function peser(cible: string, chiffres: string): Promise<void> {
  await ouvrir(cible);
  await lue();
  await taper(chiffres);
  await valider();
}
const ecrite = () => attendre(() => dialogue('Récolte') === undefined, 'récolte écrite');

describe('règle 2 : 3 kg/m sur 30 m', () => {
  it('270 kg au total : aucune question', async () => {
    await recolte('2026-07-01', 200, { serie: CAROTTES });
    await peser(CAROTTES, '70');
    await ecrite();
    expect(quantites()).toEqual([70]);
  });
  it('271 kg : question ; « Corriger » garde le pavé, « Oui, c’est ça » écrit sans redemander', async () => {
    // Une autre quantité après « Corriger » : la question revient, et « Oui » écrit.
    await recolte('2026-07-01', 200, { serie: CAROTTES });
    await peser(CAROTTES, '71');
    expect(phrase()).toContain('71 kg de carotte sur 30 m : c’est bien ça ?');
    expect(phrase()).toContain('271 kg');
    expect(nouveaux()).toEqual([]);
    await toucher(bouton('Corriger', recolteOuverte()));
    expect(question()).toBeNull();
    expect(recolteOuverte().querySelector('[data-testid="quantite"]')?.textContent).toBe('71');
    await taper('1');
    await valider();
    await toucher(bouton('Oui, c’est ça', recolteOuverte()));
    await ecrite();
    expect(quantites()).toEqual([711]);
  });
  it('après « Corriger », la même quantité revalidée s’écrit sans redemander', async () => {
    await recolte('2026-07-01', 200, { serie: CAROTTES });
    await peser(CAROTTES, '71');
    await toucher(bouton('Corriger', recolteOuverte()));
    await valider();
    await ecrite();
    expect(quantites()).toEqual([71]);
  });
  it('quantité changée puis remise : pas de seconde question ; unité changée : elle revient', async () => {
    await recolte('2026-07-01', 2, { serie: CAROTTES, unite: 'botte' });
    await recolte('2026-07-01', 200, { serie: CAROTTES });
    await peser(CAROTTES, '71');
    await toucher(bouton('Corriger', recolteOuverte()));
    await toucher(bouton('Bottes', recolteOuverte()));
    await valider();
    expect(phrase()).toContain('71 bottes de carotte');
    await toucher(bouton('Corriger', recolteOuverte()));
    await toucher(bouton('kg', recolteOuverte()));
    await taper('5');
    await toucher(bouton('Effacer', recolteOuverte()));
    await valider();
    await ecrite();
    expect(quantites()).toEqual([71]);
  });
  it('90 kg attendus, 275 déjà notés, au plus 40 : 45 kg sans question', async () => {
    for (const q of [40, 40, 40, 40, 40, 40, 35]) await recolte('2026-07-01', q, { serie: CAROTTES });
    await peser(CAROTTES, '45');
    await ecrite();
    expect(quantites()).toEqual([45]);
  });
  it('… et 401 kg : question', async () => {
    for (const q of [40, 40, 40, 40, 40, 40, 35]) await recolte('2026-07-01', q, { serie: CAROTTES });
    await peser(CAROTTES, '401');
    expect(phrase()).toContain('401 kg de carotte');
    expect(nouveaux()).toEqual([]);
  });
  it('une récolte annulée ne compte pas', async () => {
    await recolte('2026-07-01', 500, { serie: CAROTTES, annule: true });
    await peser(CAROTTES, '270');
    await ecrite();
    expect(quantites()).toEqual([270]);
  });
});

describe('série déplacée en cours de culture', () => {
  it('ses mètres ne comptent pas deux fois : 30 m, pas 60', async () => {
    base.lireDirect('UPDATE occupation SET reel_au = ? WHERE serie_id = ? RETURNING id', ['2026-06-01', CAROTTES]);
    await inserer('occupation', { id: id(0x110), ferme_id: FERME, emplacement_id: await planche(4), serie_id: CAROTTES, plantation_id: null, evenement_id: null, longueur_m: 30, nombre_places: null, position_m: 0, prevu_du: '2026-05-01', prevu_au: '2026-09-30', reel_du: '2026-06-01', reel_au: null, cree_le: C, modifie_le: C });
    await recolte('2026-07-01', 200, { serie: CAROTTES });
    await peser(CAROTTES, '71');
    expect(phrase()).toContain('71 kg de carotte sur 30 m');
  });
});

describe('règle 3 : sans rendement, 10 fois la plus grosse', () => {
  it('12 kg au plus : 120 kg sans question', async () => {
    await recolte('2026-07-01', 12, { serie: SANS_RENDEMENT });
    await peser(SANS_RENDEMENT, '120');
    await ecrite();
  });
  it('12 kg au plus : 120,01 kg, question', async () => {
    await recolte('2026-07-01', 12, { serie: SANS_RENDEMENT });
    await peser(SANS_RENDEMENT, '120,01');
    expect(phrase()).toContain('120,01 kg de carotte sur 30 m : c’est bien ça ?');
    expect(nouveaux()).toEqual([]);
  });
  it('rendement en kg, récolte en bottes : la plus grosse en bottes', async () => {
    await recolte('2026-07-01', 2, { serie: CAROTTES, unite: 'botte' });
    await ouvrir(CAROTTES);
    await lue();
    await toucher(bouton('Bottes', recolteOuverte()));
    await taper('21');
    await valider();
    expect(phrase()).toContain('21 bottes de carotte');
  });
  it('aucune référence : aucune question', async () => {
    await recolte('2026-07-01', 1, { serie: CAROTTES });
    await peser(SANS_RENDEMENT, '99999');
    await ecrite();
  });
});

describe('pérenne sans campagne : ses planches seules, l’année civile', () => {
  const sur = { planches: [PLANCHE(3)] };
  it('1,5 kg × 40 plants : 180 kg sur l’année sans question ; 2025 et l’annulée ne comptent pas', async () => {
    await asperges(1.5);
    await recolte('2025-05-01', 170, sur);
    await recolte('2026-05-01', 100, sur);
    await recolte('2026-05-02', 500, { ...sur, annule: true });
    await peser(ASPERGES, '80');
    await ecrite();
  });
  it('181 kg sur l’année : question, et la récolte s’écrit avec ses planches seules', async () => {
    await asperges(1.5);
    await recolte('2026-05-01', 100, sur);
    await peser(ASPERGES, '81');
    expect(phrase()).toContain('81 kg d’asperge sur 40 plants : c’est bien ça ?');
    await toucher(bouton('Oui, c’est ça', recolteOuverte()));
    await ecrite();
    expect(quantites()).toEqual([81]);
  });
  it('sans rendement : la plus grosse, toutes années', async () => {
    await asperges(null);
    await recolte('2025-05-01', 12, sur);
    await peser(ASPERGES, '121');
    expect(phrase()).toContain('121 kg d’asperge');
  });
  it('deux espèces sur la planche : culture ambiguë, aucune question', async () => {
    await asperges(1.5);
    await recolte('2026-05-01', 12, sur);
    await inserer('plantation', { id: id(5), ferme_id: FERME, espece_id: ESPECE.fraise, variete_id: null, date_plantation: '2019-03-01', nombre_plants: 40, date_arrachage: null, cree_le: C, modifie_le: C });
    await inserer('occupation', { id: id(0x105), ferme_id: FERME, emplacement_id: PLANCHE(3), serie_id: null, plantation_id: id(5), evenement_id: null, longueur_m: 30, nombre_places: null, position_m: null, prevu_du: '2019-03-01', prevu_au: '9999-12-31', reel_du: null, reel_au: null, cree_le: C, modifie_le: C });
    await peser(ASPERGES, '999');
    await ecrite();
  });
});

describe('délai avant récolte et quantité : un seul écran, le délai d’abord', () => {
  beforeEach(async () => {
    await inserer('produit_phyto', { id: BOUILLIE, ferme_id: FERME, nom_commercial: 'Bouillie bordelaise', numero_amm: '9300417', substance_active: 'cuivre', delai_avant_recolte_jours: 3, utilisable_en_bio: 1, dose_maximale: null, cree_le: C, modifie_le: C, supprime_le: null });
    await inserer('evenement', { id: id(6), ferme_id: FERME, type: 'traitement', date: '2026-07-14', horodatage: '2026-07-14T07:00:00.000Z', auteur_id: UTILISATEUR, source: 'tap', serie_id: CAROTTES, campagne_id: null, emplacement_ids: JSON.stringify([PLANCHE(1)]), note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify({ produitPhytoId: BOUILLIE, dose: { valeur: 2, unite: 'L/ha' }, surfaceTraiteeM2: 24, cible: 'mildiou', operateur: '', recolteAutoriseeLe: '2026-07-17' }), cree_le: '2026-07-14T07:00:00.000Z' });
  });
  const confirmation = () => [...conteneur.querySelectorAll('[role="alertdialog"]')];

  it('les deux dans le même écran ; pas de « Oui, c’est ça » qui passerait le délai', async () => {
    await ouvrir(CAROTTES);
    await lue();
    await attendre(() => recolteOuverte().querySelector('[data-testid="alerte-dar"]') !== null, 'délai lu');
    await taper('800');
    await valider();
    expect(confirmation()).toHaveLength(1);
    const t = texte(confirmation()[0]).replace(/\s+/g, ' ');
    expect(t.indexOf('Récolte interdite')).toBeGreaterThanOrEqual(0);
    expect(t.indexOf('Récolte interdite')).toBeLessThan(t.indexOf('c’est bien ça ?'));
    expect([...(confirmation()[0]?.querySelectorAll('button') ?? [])].map((b) => texte(b))).toEqual(['Récolter quand même', 'Corriger', 'Ne pas récolter']);
    expect(nouveaux()).toEqual([]);
    await toucher(bouton('Récolter quand même', recolteOuverte()));
    await ecrite();
    expect(nouveaux()).toHaveLength(1);
    expect(nouveaux()[0]?.note).toContain('Récolte confirmée malgré l’alerte');
  });
  it('après « Corriger », le délai se redemande, la question de quantité non', async () => {
    await ouvrir(CAROTTES);
    await lue();
    await attendre(() => recolteOuverte().querySelector('[data-testid="alerte-dar"]') !== null, 'délai lu');
    await taper('800');
    await valider();
    await toucher(bouton('Corriger', recolteOuverte()));
    await valider();
    expect(confirmation()).toHaveLength(1);
    expect(texte(confirmation()[0])).toContain('Récolte interdite');
    expect(question()).toBeNull();
    expect(nouveaux()).toEqual([]);
  });
  it('délai sans quantité étonnante : la confirmation d’avant', async () => {
    await peser(CAROTTES, '5');
    await attendre(() => confirmation().length === 1, 'confirmation du délai');
    expect(question()).toBeNull();
  });
});

describe('règle 7 : jamais un « Valider » retenu', () => {
  it('référence illisible : la récolte s’écrit sans question', async () => {
    const lire = porte.lire.bind(porte);
    // La lecture du rendement de la série échoue.
    porte.lire = ((sql: string, p?: readonly unknown[]) => (sql.includes('SELECT parametres, longueur_m, nombre_plants FROM serie') ? Promise.reject(new Error('base muette')) : lire(sql, p)));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await ouvrir(CAROTTES);
    await taper('800');
    await valider();
    await ecrite();
    expect(quantites()).toEqual([800]);
  });
  it('référence pas encore lue : de même', async () => {
    const lire = porte.lire.bind(porte);
    porte.lire = ((sql: string, p?: readonly unknown[]) => (sql.includes('SELECT parametres, longueur_m, nombre_plants FROM serie') ? new Promise<never>(() => undefined) : lire(sql, p)));
    await ouvrir(CAROTTES);
    await taper('800');
    await valider();
    await ecrite();
    expect(quantites()).toEqual([800]);
  });
});
