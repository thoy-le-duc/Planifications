// @vitest-environment happy-dom
/** T144, relecture critique — ce qu'une série remplie garde une fois rouverte, et les écrans qui comptaient une occupation par planche. */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lireCulturesEnPlace } from '../aujourdhui/traitement/donnees.ts';
import { modifierItineraire } from '../itineraires/ecritures.ts';
import { avertissementHorsService } from '../parcellaire/ecritures.ts';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { FichePlanche } from '../plan3d/FichePlanche.tsx';
import { lireBesoinsSerie } from './besoins-serie.ts';
import { FormulaireSerie, type DepartSerie } from './FormulaireSerie.tsx';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, PARAMETRES, SAISON, VARIETE } from './test/ferme-serie.ts';
import { cultiver, P4, preparerRemplissage } from './test/ferme-remplir.ts';
import { attendre, AUJOURDHUI, bouton, champ, creerBanc, liste, MAINTENANT, remplir, series, texte, toucher, type Banc, type Ligne } from './test/outils.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
const G1 = '0192f0c1-1444-7000-8000-000000000001';
const ITI = '0192f0c1-1444-7000-8000-000000000002';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let enregistrees = 0;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await preparerRemplissage(b.base);
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  enregistrees = 0;
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

async function monter(depart: DepartSerie): Promise<void> {
  await act(async () => {
    racine.render(createElement(FormulaireSerie, { key: JSON.stringify(depart), porte: b.porte, fermeId: FERME, depart, aujourdhui: () => AUJOURDHUI, maintenant: () => MAINTENANT, surFermer: () => undefined, surEnregistree: () => (enregistrees += 1) }));
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('.serie-carte') !== null, 'formulaire lu');
}
async function planter(recherche: string, selecteur: string, emplacementId: string, plants: string, avant: () => Promise<void> = () => Promise.resolve()): Promise<Ligne> {
  await monter({ sorte: 'creation', semaine: '2027-W30', emplacementId });
  await remplir(champ('Culture', conteneur), recherche);
  const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"]${selecteur}`);
  if (choix === null) throw new Error(`${recherche} absente`);
  await toucher(choix);
  await avant();
  await remplir(champ('Nombre de plants', conteneur), plants);
  await toucher(bouton('Planifier la série', conteneur));
  const quandMeme = [...document.querySelectorAll('button')].find((x) => texte(x) === 'Planter quand même');
  if (quandMeme !== undefined) await toucher(quandMeme);
  await attendre(() => enregistrees === 1, 'créée');
  const s = series(b).at(-1);
  if (s === undefined) throw new Error('aucune série');
  return s;
}
const batavia = `[data-variete="${VARIETE.grenobloise}"]`;
const notes = (s: Ligne | undefined) => (JSON.parse(String(s?.parametres)) as { plantsNotes?: unknown }).plantsNotes;

describe('T144 : rouvrir une série remplie', () => {
  it('38 pains pour 300 plants : enregistrée sans rien changer, elle porte toujours 300 plants', async () => {
    await b.base.execute("INSERT INTO emplacement (id, ferme_id, zone_id, code, sorte, longueur_m, largeur_m, nombre_pains, nombre_places, actif_du, actif_au, remplace, cree_le, modifie_le, supprime_le) SELECT ?, ferme_id, zone_id, 'G1', 'gouttiere', 60, 0.3, 60, NULL, '2020-01-01', NULL, '[]', cree_le, modifie_le, NULL FROM emplacement WHERE id = ?", [G1, P1]);
    const parametres = { mode: 'plant_achete', densite: { facon: 'contenants', trousParContenant: 8 }, periodeUsage: null, typeAbri: 'hors_sol', dureeAvantRecolteJours: 60, fenetreRecolteJours: 70, margeSecurite: 0, rendementAttendu: null, perenne: null };
    await b.base.execute("INSERT INTO itineraire (id, ferme_id, espece_id, variete_id, nom, mode, parametres, cree_le, modifie_le, supprime_le) VALUES (?, ?, ?, NULL, 'En gouttière', 'plant_achete', ?, ?, ?, NULL)", [ITI, FERME, ESPECE.batavia, JSON.stringify(parametres), MAINTENANT.toISOString(), MAINTENANT.toISOString()]);
    const s = await planter('bat', batavia, G1, '300', () => remplir(liste('Itinéraire', conteneur), ITI));
    expect(s.nombre_plants).toBe(300);
    await monter({ sorte: 'modification', serieId: String(s.id) });
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => enregistrees === 2, 'enregistrée');
    expect(series(b).at(-1)?.nombre_plants).toBe(300);
    // Un pain de plus : le nombre dit ne vaut plus, il se recalcule.
    await monter({ sorte: 'modification', serieId: String(s.id) });
    await remplir(champ('Pains G1', conteneur), '40');
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => enregistrees === 3, 'modifiée');
    expect(series(b).at(-1)?.nombre_plants).toBe(320);
    expect(notes(series(b).at(-1))).toMatchObject({ nombre: null });
  });

  it('« Planter quand même » : les plants sans place restent écrits, et se relisent en rouvrant la série', async () => {
    const s = await planter('bat', batavia, P1, '100');
    expect(notes(s)).toEqual({ nombre: 100, sansPlace: 20 });
    await monter({ sorte: 'modification', serieId: String(s.id) });
    const dit = texte(conteneur.querySelector('[data-testid="plants-notes"]'));
    expect(dit).toContain('100 plants');
    expect(dit).toContain('20 plants');
    expect(dit).toContain('sans place');
    // Sans rien changer : rien ne bouge.
    const avant = series(b).at(-1)?.parametres;
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => enregistrees === 2, 'enregistrée');
    expect(series(b).at(-1)?.parametres).toBe(avant);
  });

  it('itinéraire sans écartement : la densité tapée reste, et les besoins en plants se lisent après', async () => {
    const volee = JSON.stringify({ ...PARAMETRES.bataviaEte, mode: 'semis_direct', dureePepiniereJours: null, densite: { facon: 'volee', largeurSemeeCm: 75, doseGParM2: 2 } });
    for (const id of [ITINERAIRE.bataviaEte, ITINERAIRE.bataviaPrintemps]) await b.base.execute("UPDATE itineraire SET mode = 'semis_direct', parametres = ? WHERE id = ?", [volee, id]);
    const s = await planter('bat', batavia, P1, '60', async () => {
      await remplir(champ('Nombre de plants', conteneur), '60');
      await remplir(champ('Rangs', conteneur), '1');
      await remplir(champ('Écartement sur le rang (cm)', conteneur), '50');
    });
    expect(notes(s)).toEqual({ nombre: 60, sansPlace: 0, rangs: 1, ecartementCm: 50 });
    const { besoins } = (await lireBesoinsSerie(b.porte, String(s.id))) ?? { besoins: [] };
    expect(besoins.find((x) => x.cle === 'plants')?.valeur).toBe(60);
    // L'itinéraire modifié puis appliqué à la série à venir : ses plants restent.
    const autre = JSON.stringify({ ...(JSON.parse(volee) as object), margeSecurite: 12 });
    await modifierItineraire({ porte: b.porte, fermeId: FERME, maintenant: () => MAINTENANT } as Parameters<typeof modifierItineraire>[0], String(s.itineraire_id), { nom: 'Batavia', mode: 'semis_direct', parametres: autre }, [String(s.id)], [], AUJOURDHUI);
    const apres = series(b).at(-1);
    expect(JSON.parse(String(apres?.parametres))).toMatchObject({ margeSecurite: 12 });
    expect(notes(apres)).toEqual(notes(s));
  });
});

describe('T144 : une série en deux morceaux sur une planche', () => {
  /** 15 m et 5 m sur T2-P04 (0,8 m de large), autour de rien. */
  const deuxMorceaux = () => cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2027-07-26', '2027-10-04', [[P4, 15, 0], [P4, 5, 30], [P2, 10, 0]]);

  it('registre phyto : les mètres des deux morceaux s’additionnent, la planche se cite une fois', async () => {
    const { serie } = await deuxMorceaux();
    const culture = (await lireCulturesEnPlace(b.porte, FERME, '2027-08-02')).find((c) => c.cibleId === serie);
    expect(culture?.emplacements.map((e) => [e.code, e.longueurM, e.largeurM])).toEqual([['T2-P02', 10, 0.8], ['T2-P04', 20, 0.8]]);
  });

  it('« Ma ferme » compte une culture, pas deux ; les besoins comptent deux planches', async () => {
    const { serie } = await deuxMorceaux();
    const dit = await avertissementHorsService({ porte: b.porte, fermeId: FERME, aujourdhui: '2027-08-02' } as Parameters<typeof avertissementHorsService>[0], P4);
    expect(dit).toContain('1 culture');
    expect((await lireBesoinsSerie(b.porte, serie))?.nbEmplacements).toBe(2);
  });

  it('fiche 3D : pas « Aussi sur la planche : Batavia » pour la même série ; « Fraises hors-sol » seulement s’il y a des fraises', async () => {
    await deuxMorceaux();
    await cultiver(b.base, SAISON.s2027, ESPECE.fraise, ITINERAIRE.bataviaEte, '2027-09-06', '2027-11-01', [[P1, 40, 0]]);
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
    if (saison === undefined) throw new Error('saison absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-08-02' });
    const fiche = async (plancheId: string) => {
      await act(async () => {
        racine.render(createElement(FichePlanche, { porte: b.porte, plan, plancheId, semaine: plan.semaines.findIndex((s) => s.lundi === '2027-08-02'), occupationId: null, surFermer: () => undefined, surDeclarerHorsSol: () => undefined }));
        await Promise.resolve();
      });
      await attendre(() => conteneur.querySelector(`[data-testid="fiche-planche"][data-planche="${plancheId}"] [data-testid="fiche-bande"]`) !== null, 'fiche lue');
    };
    await fiche(P4);
    expect(texte(conteneur)).toContain('Batavia');
    expect(texte(conteneur)).not.toContain('Aussi sur la planche');
    expect(conteneur.querySelector('[data-testid="fiche-hors-sol"]')).toBeNull();
    // Des fraises à venir : proposé.
    await fiche(P1);
    await attendre(() => conteneur.querySelector('[data-testid="fiche-hors-sol"]') !== null, 'proposition');
  });
});
