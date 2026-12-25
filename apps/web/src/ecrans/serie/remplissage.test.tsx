// @vitest-environment happy-dom
/**
 * Tests d'acceptation T144 — « j'ai 300 plants » dans le formulaire d'une série (création).
 * Ferme : ./test/ferme-remplir.ts (Tunnel 2 : quatre planches de 40 m, batavia à 1 rang tous les 50 cm).
 *
 * ── Contrat de l'écran ───────────────────────────────────────────────────────────────────────
 *
 * Culture choisie :
 *   - champ « Nombre de plants » (facultatif ; vide : le formulaire d'aujourd'hui) ;
 *   - groupe : bouton « Choisir des planches » (une case à cocher par planche, nommée de son code),
 *     boutons « Toute la zone <nom> » / « Toute la chapelle <nom> », champ « Nombre à droite » et
 *     bouton « Prendre à droite » (même règle que T142, `choisirPlanches`) ;
 *   - les planches choisies sont les `[data-testid="emplacement-serie"]`, dans l'ordre de
 *     remplissage (celui des codes au départ), avec « Monter <code> » ;
 *   - aperçu : un `[data-testid="apercu-planche"][data-emplacement]` par planche, avec sa bande
 *     `[data-testid="bande-planche"]` ; « 80 plants », « 40 m », « 10 m libres » ;
 *   - `[data-testid="apercu-manquants"]` : « 40 plants ne rentrent pas » ; « Planifier la série »
 *     ouvre alors une confirmation qui le redit, bouton « Planter quand même » : rien n'est écrit avant ;
 *   - écartement ou rangs absents de l'itinéraire : `[data-testid="plants-manque"]`, champs
 *     « Écartement sur le rang (cm) » et « Rangs » ; ils servent au calcul et sont gardés avec la
 *     série (clé `plantsNotes` de ses paramètres, avec le nombre de plants dit et ceux restés sans
 *     place) ; ce que l'itinéraire dit n'est pas réécrit ; rien ne s'enregistre tant qu'ils manquent.
 * Enregistrement : UNE série, une occupation par planche et par morceau libre, `position_m`
 * renseigné, `longueur_m` de la série = la somme ; une transaction ; « Annuler » enlève tout.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lireCultures } from '../plan3d/donnees-plants.ts';
import { FormulaireSerie, type SaisieSerieAnnulable } from './FormulaireSerie.tsx';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, PARAMETRES, SAISON, VARIETE } from './test/ferme-serie.ts';
import { cultiver, P4, placerTunnel, preparerRemplissage, TUNNEL, UN_RANG } from './test/ferme-remplir.ts';
import { aChamp, attendre, AUJOURDHUI, bouton, champ, creerBanc, dialogues, liste, MAINTENANT, occupationsValides, remplir, series, texte, toucher, unTour, type Banc, type Ligne } from './test/outils.ts';

const [P1, P2, P3] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02, EMPLACEMENT.t2p03];
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let enregistrees: SaisieSerieAnnulable[] = [];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await preparerRemplissage(b.base);
  await placerTunnel(b.base);
  b.remiseAZero();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  enregistrees = [];
});
afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
});

async function monter(depart: Parameters<typeof FormulaireSerie>[0]['depart']): Promise<void> {
  await act(async () => {
    racine.render(
      <FormulaireSerie porte={b.porte} fermeId={FERME} depart={depart} aujourdhui={() => AUJOURDHUI} maintenant={() => MAINTENANT} surFermer={() => undefined} surEnregistree={(s) => enregistrees.push(s)} />,
    );
    await Promise.resolve();
  });
  await unTour();
}

/** Nouvelle série de batavia, semaine 30 de 2027. */
async function ouvrir(): Promise<void> {
  await monter({ sorte: 'creation', semaine: '2027-W30' });
  await attendre(() => aChamp('Culture'), 'formulaire lu');
  await remplir(champ('Culture'), 'bat');
  const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`);
  if (choix === null) throw new Error('batavia absente');
  await toucher(choix);
}

const toutLeTunnel = () => toucher(bouton(/Toute la zone Tunnel 2/, conteneur));
const plants = (n: string) => remplir(champ('Nombre de plants', conteneur), n);
const choisies = () => [...conteneur.querySelectorAll('[data-testid="emplacement-serie"]')].map((e) => e.getAttribute('data-emplacement'));
const apercu = (id: string) => texte(conteneur.querySelector(`[data-testid="apercu-planche"][data-emplacement="${id}"]`));
const manquants = () => texte(conteneur.querySelector('[data-testid="apercu-manquants"]'));
const occupationsActives = (serieId: string): Ligne[] => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE serie_id = ? AND supprime_le IS NULL', [serieId]);
const nouvelles = (): Ligne[] => series(b).filter((s) => s.supprime_le === null);
const place = (o: Ligne) => [String(o.emplacement_id), o.position_m, o.longueur_m];
const parPlace = (l: Ligne[]) => l.map(place).sort((x, y) => String(x[0]).localeCompare(String(y[0])) || Number(x[1]) - Number(y[1]));
const attendu = (l: (readonly [string, number, number])[]) => [...l].sort((x, y) => x[0].localeCompare(y[0]) || x[1] - y[1]).map((x) => [...x]);

async function enregistrer(): Promise<Ligne> {
  await toucher(bouton('Planifier la série', conteneur));
  await attendre(() => enregistrees.length > 0, 'série enregistrée');
  const s = nouvelles().at(-1);
  if (s === undefined) throw new Error('aucune série');
  return s;
}

describe('T144 : 300 plants sur le Tunnel 2', () => {
  it('aperçu planche par planche : 80, 80, 80 puis 60 plants sur 30 m, 10 m libres ; rien d’écrit', async () => {
    await ouvrir();
    await toutLeTunnel();
    await plants('300');
    expect(choisies()).toEqual([...TUNNEL]);
    for (const id of [P1, P2, P3]) expect(apercu(id)).toMatch(/80 plants.*40 m|40 m.*80 plants/);
    expect(apercu(P4)).toContain('60 plants');
    expect(apercu(P4)).toContain('30 m');
    expect(apercu(P4)).toContain('10 m libres');
    expect(conteneur.querySelectorAll('[data-testid="bande-planche"]')).toHaveLength(4);
    expect(conteneur.querySelector('[data-testid="apercu-manquants"]')).toBeNull();
    expect(b.transactions()).toBe(0);
  });

  it('enregistré : UNE série de 150 m, quatre occupations placées, une transaction ; la 3D les lit à leur place ; « Annuler » enlève tout', async () => {
    await ouvrir();
    await toutLeTunnel();
    await plants('300');
    b.remiseAZero();
    const s = await enregistrer();
    expect(b.transactions()).toBe(1);
    expect(nouvelles()).toHaveLength(1);
    expect(s.longueur_m).toBe(150);
    expect(parPlace(occupationsActives(String(s.id)))).toEqual(attendu([[P1, 0, 40], [P2, 0, 40], [P3, 0, 40], [P4, 0, 30]]));
    occupationsValides(b, String(s.id));
    const cultures = await lireCultures(b.porte, FERME);
    const o = occupationsActives(String(s.id)).find((x) => x.emplacement_id === P4);
    expect(cultures.parOccupation.get(String(o?.id))?.place).toEqual({ unite: 'longueur', quantite: 30, positionM: 0 });
    await act(async () => {
      expect(await enregistrees[0]?.annuler()).toBeNull();
    });
    expect(nouvelles()).toEqual([]);
    expect(occupationsActives(String(s.id))).toEqual([]);
  });

  it('trou au milieu : la planche reçoit deux morceaux, la culture en place ne bouge pas, et la 3D dessine chacun à sa place', async () => {
    const deja = await cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, '2027-07-05', '2027-10-04', [[P1, 10, 10]]);
    await ouvrir();
    await toutLeTunnel();
    await plants('300');
    const s = await enregistrer();
    expect(s.id).not.toBe(deja.serie);
    expect(parPlace(occupationsActives(String(s.id)))).toEqual(attendu([[P1, 0, 10], [P1, 20, 20], [P2, 0, 40], [P3, 0, 40], [P4, 0, 40]]));
    expect(occupationsActives(deja.serie).map(place)).toEqual([[P1, 10, 10]]);
    const cultures = await lireCultures(b.porte, FERME);
    const surP1 = occupationsActives(String(s.id)).filter((o) => o.emplacement_id === P1).map((o) => cultures.parOccupation.get(String(o.id))?.place?.positionM);
    expect(surP1.sort()).toEqual([0, 20]);
    // Rouverte puis enregistrée sans rien changer : les deux morceaux de T2-P01 restent.
    await monter({ sorte: 'modification', serieId: String(s.id) });
    await attendre(() => choisies().length > 0, 'série lue');
    expect(choisies().filter((id) => id === P1)).toHaveLength(2);
    await toucher(bouton('Enregistrer', conteneur));
    await unTour();
    expect(parPlace(occupationsActives(String(s.id)))).toEqual(attendu([[P1, 0, 10], [P1, 20, 20], [P2, 0, 40], [P3, 0, 40], [P4, 0, 40]]));
  });

  it('deux fois de suite : la seconde part du premier mètre libre', async () => {
    await cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, '2027-07-26', '2027-09-13', [[P1, 40, 0], [P2, 10, 0]]);
    await ouvrir();
    await toutLeTunnel();
    await plants('60');
    const s = await enregistrer();
    expect(parPlace(occupationsActives(String(s.id)))).toEqual(attendu([[P2, 10, 30]]));
  });

  it('groupe insuffisant : « 40 plants ne rentrent pas », confirmé avant d’écrire quoi que ce soit', async () => {
    await ouvrir();
    await toutLeTunnel();
    await plants('360');
    expect(manquants()).toContain('40 plants ne rentrent pas');
    await toucher(bouton('Planifier la série', conteneur));
    const d = dialogues().find((x) => x.getAttribute('role') === 'alertdialog');
    expect(texte(d)).toContain('40 plants ne rentrent pas');
    expect(nouvelles()).toEqual([]);
    await toucher(bouton('Planter quand même', conteneur));
    await attendre(() => enregistrees.length > 0, 'enregistrée');
    expect(nouvelles()[0]?.longueur_m).toBe(160);
  });
});

describe('T144 : choisir et ordonner le groupe', () => {
  it('par cases à cocher, dans l’ordre des codes ; « Monter » change l’ordre du remplissage', async () => {
    await ouvrir();
    await toucher(bouton('Choisir des planches', conteneur));
    await toucher(champ(/T2-P02/, conteneur));
    await toucher(champ(/T2-P01/, conteneur));
    await plants('100');
    expect(choisies()).toEqual([P1, P2]);
    expect(apercu(P2)).toContain('20 plants');
    await toucher(bouton('Monter T2-P02', conteneur));
    expect(choisies()).toEqual([P2, P1]);
    expect(apercu(P2)).toContain('80 plants');
    const s = await enregistrer();
    expect(parPlace(occupationsActives(String(s.id)))).toEqual(attendu([[P2, 0, 40], [P1, 0, 10]]));
  });

  it('« les 2 à droite » : les deux planches les plus à l’est', async () => {
    await ouvrir();
    await remplir(champ('Nombre à droite', conteneur), '2');
    await toucher(bouton('Prendre à droite', conteneur));
    await plants('100');
    expect(choisies()).toEqual([P3, P4]);
  });

  it('toute la chapelle C3', async () => {
    await ouvrir();
    await toucher(bouton(/Toute la chapelle C3/, conteneur));
    expect(choisies()).toEqual([EMPLACEMENT.c3p01, EMPLACEMENT.c3p02]);
  });
});

describe('T144 : écartement ou rangs absents', () => {
  it('demandés, jamais devinés ; saisis, ils servent au calcul sans réécrire l’itinéraire', async () => {
    const volee = JSON.stringify({ ...PARAMETRES.bataviaEte, mode: 'semis_direct', dureePepiniereJours: null, densite: { facon: 'volee', largeurSemeeCm: 75, doseGParM2: 2 } });
    await b.base.writeTransaction(async (tx) => {
      for (const id of [ITINERAIRE.bataviaEte, ITINERAIRE.bataviaPrintemps]) await tx.execute(`UPDATE itineraire SET mode = 'semis_direct', parametres = ? WHERE id = ?`, [volee, id]);
    });
    await ouvrir();
    await toutLeTunnel();
    await plants('100');
    expect(texte(conteneur.querySelector('[data-testid="plants-manque"]'))).toMatch(/écartement/i);
    expect(conteneur.querySelector('[data-testid="apercu-planche"]')?.textContent ?? '').not.toContain('plants');
    b.remiseAZero();
    await toucher(bouton('Planifier la série', conteneur));
    expect(b.transactions()).toBe(0);
    await remplir(champ('Rangs', conteneur), String(UN_RANG.rangsParPlanche));
    await remplir(champ('Écartement sur le rang (cm)', conteneur), '50');
    expect(apercu(P2)).toContain('20 plants');
    const s = await enregistrer();
    // Relecture critique (chef) : ce qui a été tapé est gardé avec la série, sous `plantsNotes` ; l'itinéraire copié reste intact.
    const { plantsNotes, ...copie } = JSON.parse(String(s.parametres)) as Record<string, unknown>;
    expect(copie).toEqual(JSON.parse(volee));
    expect(plantsNotes).toEqual({ nombre: 100, sansPlace: 0, rangs: 1, ecartementCm: 50 });
    expect(liste('Itinéraire', conteneur).value).toBeDefined();
  });
});
