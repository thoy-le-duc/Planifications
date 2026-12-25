// @vitest-environment happy-dom
/** T144 — ce que le formulaire dit et écrit autour du remplissage : place supposée, plan changé, position qui ne tient plus, gouttières. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { SuitePlanche } from '../plan3d/SuitePlanche.tsx';
import { FormulaireSerie, type DepartSerie, type SaisieSerieAnnulable } from './FormulaireSerie.tsx';
import { EMPLACEMENT, ESPECE, FERME, ITINERAIRE, SAISON, VARIETE } from './test/ferme-serie.ts';
import { cultiver, P4, preparerRemplissage } from './test/ferme-remplir.ts';
import { attendre, AUJOURDHUI, bouton, champ, creerBanc, desactive, MAINTENANT, remplir, series, texte, toucher, unTour, type Banc, type Ligne } from './test/outils.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let enregistrees: SaisieSerieAnnulable[] = [];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await preparerRemplissage(b.base);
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

async function monter(depart: DepartSerie): Promise<void> {
  await act(async () => {
    racine.render(<FormulaireSerie porte={b.porte} fermeId={FERME} depart={depart} aujourdhui={() => AUJOURDHUI} maintenant={() => MAINTENANT} surFermer={() => undefined} surEnregistree={(s) => enregistrees.push(s)} />);
    await Promise.resolve();
  });
  await attendre(() => conteneur.querySelector('.serie-carte') !== null, 'formulaire lu');
}
async function batavia(depart: Partial<Extract<DepartSerie, { sorte: 'creation' }>> = {}): Promise<void> {
  await monter({ sorte: 'creation', semaine: '2027-W30', ...depart });
  await remplir(champ('Culture', conteneur), 'bat');
  const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`);
  if (choix === null) throw new Error('batavia absente');
  await toucher(choix);
}
const chou = (places: Parameters<typeof cultiver>[6], du = '2027-07-05', au = '2027-10-04') => cultiver(b.base, SAISON.s2027, ESPECE.chou, ITINERAIRE.chouAutomne, du, au, places);
const actives = (emplacement: string): Ligne[] => b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE emplacement_id = ? AND supprime_le IS NULL ORDER BY cree_le, id', [emplacement]);

describe('T144 : ce qui est supposé est dit', () => {
  it('une culture sans position : rangée depuis le début, et l’aperçu dit que sa place n’est pas notée', async () => {
    await chou([[P1, 10, null]]);
    await batavia();
    await toucher(bouton(/Toute la zone Tunnel 2/, conteneur));
    await remplir(champ('Nombre de plants', conteneur), '100');
    const dit = texte(conteneur.querySelector('[data-testid="apercu-supposees"]'));
    expect(dit).toContain('Place exacte pas notée');
    expect(dit).toContain('T2-P01');
    expect(dit).not.toContain('T2-P02');
    // 30 m sur P1 après les 10 m supposés, puis 20 m sur P2.
    expect(texte(conteneur.querySelector(`[data-testid="apercu-planche"][data-emplacement="${P1}"]`))).toContain('60 plants');
  });
});

describe('T144 : une position écrite est toujours libre', () => {
  it('le plan change pendant la saisie (synchro) : rien n’est écrit, le nouvel aperçu se relit', async () => {
    await batavia();
    await toucher(bouton(/Toute la zone Tunnel 2/, conteneur));
    await remplir(champ('Nombre de plants', conteneur), '80');
    await chou([[P1, 40, 0]]);
    const avant = series(b).length;
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => texte(conteneur.querySelector('[role="alert"]')).includes('Le plan vient de changer'), 'plan changé');
    expect(series(b)).toHaveLength(avant);
    expect(texte(conteneur.querySelector(`[data-testid="apercu-planche"][data-emplacement="${P2}"]`))).toContain('80 plants');
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => enregistrees.length === 1, 'enregistrée');
    expect(actives(P2).map((o) => [o.position_m, o.longueur_m])).toEqual([[0, 40]]);
  });

  it('« Planter à la suite » puis une autre semaine où la place est prise : le conflit se dit, la position ne s’écrit pas', async () => {
    await chou([[P1, 40, 0]]);
    await batavia({ emplacementId: P1, quantite: 10, positionM: 30 });
    expect(conteneur.querySelectorAll('[data-testid="conflit-serie"]').length).toBeGreaterThan(0);
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => enregistrees.length === 1, 'enregistrée');
    expect(actives(P1).at(-1)).toMatchObject({ longueur_m: 10, position_m: null });
  });

  it('modifiée : la longueur qui ne tient plus à sa place efface la position ; sinon elle reste', async () => {
    await chou([[P1, 30, 0], [P2, 10, 0]]);
    await batavia({ emplacementId: P1 });
    await toucher(bouton('Prendre un groupe de planches', conteneur));
    await toucher(bouton('Choisir des planches', conteneur));
    await toucher(champ('T2-P02', conteneur));
    await remplir(champ('Nombre de plants', conteneur), '40');
    await toucher(bouton('Planifier la série', conteneur));
    await attendre(() => enregistrees.length === 1, 'créée');
    const siennes = (id: string) => actives(id).filter((o) => o.serie_id === series(b).at(-1)?.id).map((o) => [o.position_m, o.longueur_m]);
    expect([siennes(P1), siennes(P2)]).toEqual([[[30, 10]], [[10, 10]]]);
    await monter({ sorte: 'modification', serieId: String(series(b).at(-1)?.id) });
    await attendre(() => conteneur.querySelectorAll('[data-testid="emplacement-serie"]').length === 2 && conteneur.querySelector('[data-testid="apercu-planche"]') === null, 'série rouverte');
    await remplir(champ('Longueur T2-P01', conteneur), '20');
    await remplir(champ('Longueur T2-P02', conteneur), '12');
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => enregistrees.length === 2, 'enregistrée');
    expect([siennes(P1), siennes(P2)]).toEqual([[[null, 20]], [[10, 12]]]);
    await act(async () => {
      expect(await enregistrees[1]?.annuler()).toBeNull();
    });
    expect([siennes(P1), siennes(P2)]).toEqual([[[30, 10]], [[10, 10]]]);
  });
});

describe('T144 : saisies impossibles', () => {
  it('nombre illisible, ou aucune place : dit, rien ne s’enregistre', async () => {
    await chou([[P4, 40, 0]]);
    await batavia({ emplacementId: P4 });
    await remplir(champ('Nombre de plants', conteneur), '12,5');
    expect(texte(conteneur)).toContain('nombre de plants entier');
    expect(desactive(bouton('Planifier la série', conteneur))).toBe(true);
    await remplir(champ('Nombre de plants', conteneur), '10');
    expect(texte(conteneur)).toContain('Aucun plant ne rentre');
    expect(desactive(bouton('Planifier la série', conteneur))).toBe(true);
    await unTour();
  });
});

describe('T144 : deux téléphones hors ligne au même endroit', () => {
  it('les deux saisies sont là ; le plan et la fiche disent le conflit, les deux cultures et les mètres en cause', async () => {
    const [a, c] = [await chou([[P1, 10, 0]]), await cultiver(b.base, SAISON.s2027, ESPECE.batavia, ITINERAIRE.bataviaEte, '2027-07-05', '2027-10-04', [[P1, 12, 4]])];
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
    if (saison === undefined) throw new Error('saison 2027 absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-07-12' });
    const ligne = plan.lignes.find((l) => l.sorte === 'emplacement' && l.id === P1);
    if (ligne?.sorte !== 'emplacement') throw new Error('planche absente');
    expect(ligne.barres.map((x) => x.occupationId).sort()).toEqual([...a.occupations, ...c.occupations].sort());
    expect(ligne.conflits).toHaveLength(1);
    expect(ligne.conflits[0]?.nom).toMatch(/^Chevauchement : (Chou.* et Batavia.*|Batavia.* et Chou.*)$/);
    expect(ligne.conflits[0]?.metres).toBe('de 4 à 10 m');
    // La fiche 3D : pas de « Planter à la suite » sur une place à vérifier.
    await act(async () => {
      racine.render(<SuitePlanche porte={b.porte} plan={plan} plancheId={P1} semaine={plan.semaines.findIndex((s) => s.lundi === '2027-07-12')} surPlanter={() => undefined} />);
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector('[data-testid="fiche-bande"]') !== null, 'bande');
    expect(texte(conteneur)).toContain('Deux cultures sont notées au même endroit');
    expect(conteneur.querySelector('[data-testid="planter-a-la-suite"]')).toBeNull();
  });
});
