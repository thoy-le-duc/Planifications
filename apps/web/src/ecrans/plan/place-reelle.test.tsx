// @vitest-environment happy-dom
/**
 * Tests d'acceptation T157 — le téléphone : Planches, 3D, voix, formulaire d'une série, sur la base
 * locale et SANS réseau. Ferme : ../serie/test/ferme-serie.ts, la batavia (30 m sur T2-P02, prévue
 * du 05/04 au 07/06/2027) posée aussi sur T2-P01. Règles : packages/core/src/planification/
 * occupations-reelles.test.ts. Les écrans ne lisent que l'occupation : la porte range `reel_du` / `reel_au` à
 * l'écriture (./dates-rangees.test.ts), et le serveur pour les autres téléphones.
 *
 * Contrat : `BarrePlan.du`/`au` = période réelle ; `BarrePlan.aVerifier` = « peut-être encore
 * occupée ». Après un arrachage d'une seule planche, « Fait » d'arrachage doit rester possible sur
 * l'autre (aujourd'hui refusé : « déjà fait »), jamais deux fois sur la même.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detecterConflits, periodeOccupation, type Id } from '@planif/core';
import { remplir } from '@planif/core/remplissage';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { DejaFait } from '@planif/sync/fait-unique';
import type { Culture } from '../aujourdhui/calculs.ts';
import { changerDate, evenementDuJournal, annulerSaisie, marquerFait, type ContexteEcriture } from '../aujourdhui/ecritures.ts';
import { repondre } from '../dicter/repondre.ts';
import { contenuFiche, premierCreneau } from '../plan3d/fiche-planche.ts';
import { lireCultures } from '../plan3d/donnees-plants.ts';
import { FormulaireSerie } from '../serie/FormulaireSerie.tsx';
import { lireBibliotheque } from '../serie/donnees.ts';
import { EMPLACEMENT, ESPECE, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR, VARIETE } from '../serie/test/ferme-serie.ts';
import { aChamp, attendre, champ, creerBanc, remplir as saisir, texte, toucher, unTour, type Banc, type Ligne } from '../serie/test/outils.ts';
import { chargerPlan, type BarrePlan, type Plan } from './calculs.ts';

const P1 = EMPLACEMENT.t2p01;
const P2 = EMPLACEMENT.t2p02;
const OCCUPATION_P1 = '0192f0c1-1212-7000-8000-000000001571';

let b: Banc;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  const [o] = b.base.lireDirect<Ligne>('SELECT * FROM occupation WHERE id = ?', [OCCUPATION_LAITUE]);
  const copie = { ...o, id: OCCUPATION_P1, emplacement_id: P1 };
  const colonnes = Object.keys(copie);
  await b.base.execute(`INSERT INTO occupation (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, Object.values(copie));
});
afterEach(() => {
  b.base.fermer();
});

const porteAu = (jour: string): PorteDonnees =>
  creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${jour}T08:00:00Z`) });
const ctx = (jour: string): ContexteEcriture => ({ porte: porteAu(jour), fermeId: FERME, aujourdhui: jour });
const batavia = (planches: readonly string[]): Culture => ({
  cible: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> },
  cibleId: SERIE_LAITUE,
  especeId: ESPECE.batavia,
  varieteId: VARIETE.grenobloise,
  espece: 'Batavia',
  variete: 'Grenobloise',
  unite: 'piece',
  famille: null,
  emplacements: planches.map((id) => ({ id, code: id === P1 ? 'T2-P01' : 'T2-P02', zone: 'Tunnel 2' })) as unknown as Culture['emplacements'],
});
const arracher = (jour: string, planches: readonly string[] = [P1, P2]) => marquerFait(ctx(jour), batavia(planches), 'arrachage');

const plan = (jour: string): Promise<Plan> => chargerPlan(porteAu(jour), FERME, { saison: { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' }, aujourdhui: jour });
function barre(p: Plan, planche: string): BarrePlan & { readonly aVerifier?: boolean } {
  const l = p.lignes.find((x) => x.sorte === 'emplacement' && x.id === planche);
  const s = l?.sorte === 'emplacement' ? l.barres.find((x) => x.serieId === SERIE_LAITUE) : undefined;
  if (s === undefined) throw new Error(`barre absente sur ${planche}`);
  return s;
}
const libreDit = async (jour: string, quand?: string) => {
  const r = await repondre(porteAu(jour), FERME, { outil: 'place_libre', args: { zone: 'Tunnel 2', ...(quand === undefined ? {} : { quand }) } }, { aujourdhui: jour, synchro: { aJour: true, le: null } });
  return { ...r, tout: [r.phrase, ...r.detail].join(' | ').replace(/\s+/g, ' ') };
};
const occupationsLues = () => b.base.lireDirect<Ligne>('SELECT * FROM occupation ORDER BY id');

describe('T157 : planté en avance, arraché en avance', () => {
  it('planté 5 jours plus tôt : Planches part du 31/03, en réel', async () => {
    await marquerFait(ctx('2027-03-31'), batavia([P1, P2]), 'plantation');
    const s = barre(await plan('2027-04-01'), P2);
    expect([s.du, s.etat]).toEqual(['2027-03-31', 'reel']);
  });

  it('arraché le 18/05 : même résultat dans Planches, la 3D, la fiche, la voix, les conflits et « Remplir »', async () => {
    const prevu = () => occupationsLues().map((o) => [o.id, o.prevu_du, o.prevu_au]);
    const avant = prevu();
    await arracher('2027-05-18');
    expect(prevu(), 'le prévu reste').toEqual(avant);
    expect(occupationsLues().filter((o) => o.serie_id === SERIE_LAITUE).map((o) => [o.reel_du, o.reel_au])).toEqual([['2027-04-05', '2027-05-18'], ['2027-04-05', '2027-05-18']]);
    const jour = '2027-05-20';
    const p = await plan(jour);
    for (const id of [P1, P2]) expect(['2027-05-18', '2027-05-19']).toContain(barre(p, id).au);

    const cultures = await lireCultures(porteAu(jour), FERME);
    expect(['2027-05-18', '2027-05-19']).toContain(cultures.parOccupation.get(OCCUPATION_LAITUE)?.annuelle?.arrachage.reelle);

    const semaine = p.semaines.findIndex((s) => s.lundi === '2027-05-24');
    expect(contenuFiche(p, P2, semaine, null)?.actuelle).toBeNull();
    expect(premierCreneau(p, P2, semaine, new Map([[OCCUPATION_LAITUE, 30]]), 30)).toMatchObject({ semaine, libre: 30 });

    const voix = await libreDit(jour, 'la semaine prochaine');
    expect(voix.tout).toMatch(/T2-P01 ?: 30 m|\b60 m\b/);
    expect(voix.tout).toMatch(/\b60 m\b/);

    const bib = await lireBibliotheque(porteAu(jour), FERME, jour);
    const planche = bib.planches.find((x) => x.id === P2);
    const occupations = (bib.occupationsPar.get(P2) ?? []).map((o) => o.occupation);
    if (planche === undefined) throw new Error('T2-P02 absente');
    expect(occupations.map((o) => periodeOccupation(o).au !== '2027-06-07')).toEqual([true]);
    const r = remplir({ demandes: [], densite: { facon: 'rangs', rangs: 3, ecartementCm: 30 }, planches: [{ emplacement: planche.emplacement, occupations }], periode: { du: '2027-05-24', au: '2027-07-01' } });
    expect(r.restes[0]?.libre).toBe(3000);
    const [modele] = occupations;
    if (modele === undefined) throw new Error('occupation absente');
    const suivante = { ...modele, id: 'n' as Id<'Occupation'>, occupant: { sorte: 'serie' as const, serieId: 'x' as Id<'Serie'> }, prevuDu: '2027-05-24' as typeof modele.prevuDu, prevuAu: '2027-07-01' as typeof modele.prevuAu, reel: null };
    expect(detecterConflits(planche.emplacement, [...occupations, suivante])).toEqual([]);
  });

  it('une planche sur deux : T2-P02 reste prise ; puis « Fait » sur elle seule, une seule fois', async () => {
    await arracher('2027-05-10', [P1]);
    let p = await plan('2027-05-12');
    expect(['2027-05-10', '2027-05-11']).toContain(barre(p, P1).au);
    expect(barre(p, P2).au).toBe('2027-06-07');
    const voix = await libreDit('2027-05-12', 'la semaine prochaine');
    expect(voix.tout).toMatch(/\b30 m\b/);
    expect(voix.tout).not.toMatch(/\b60 m\b/);

    await arracher('2027-05-18', [P2]);
    p = await plan('2027-05-19');
    expect(['2027-05-18', '2027-05-19']).toContain(barre(p, P2).au);
    expect(['2027-05-10', '2027-05-11']).toContain(barre(p, P1).au);
    await expect(arracher('2027-05-19', [P2])).rejects.toBeInstanceOf(DejaFait);
  });

  it('annuler rend l’occupation d’avant ; corriger la date la déplace', async () => {
    const id = await arracher('2027-05-18');
    const lu = await evenementDuJournal(ctx('2027-05-19'), id);
    if (lu === null) throw new Error('saisie absente');
    const corrigee = await changerDate(ctx('2027-05-19'), lu, '2027-05-12');
    expect(['2027-05-12', '2027-05-13']).toContain(barre(await plan('2027-05-19'), P2).au);
    const derniere = await evenementDuJournal(ctx('2027-05-20'), corrigee);
    if (derniere === null) throw new Error('correction absente');
    await annulerSaisie(ctx('2027-05-20'), derniere);
    const s = barre(await plan('2027-05-20'), P2);
    expect([s.du, s.au]).toEqual(['2027-04-05', '2027-06-07']);
  });
});

describe('T157 : second téléphone, vieux téléphone, autre ferme', () => {
  /** La ligne du journal telle que la synchro l'apporte : un « Fait » ordinaire, sans aucune colonne nouvelle. */
  const recevoir = (ferme: string, id: string): void => {
    b.base.recevoir(
      `INSERT INTO evenement (id, ferme_id, auteur_id, date, horodatage, type, source, serie_id, emplacement_ids, detail, photos) VALUES (?, ?, ?, '2027-05-18', '2027-05-18T06:00:00.000Z', 'realise', 'tap', ?, ?, ?, '[]')`,
      [id, ferme, UTILISATEUR, SERIE_LAITUE, JSON.stringify([P1, P2]), JSON.stringify({ etape: 'arrachage', quantiteReelle: null })],
    );
  };

  it('arrachage d’un autre téléphone (même ancien) : le serveur range les dates, la place se libère sans rien écrire ici', async () => {
    recevoir(FERME, '0192f0c1-1212-7000-8000-000000001579');
    // Puis les occupations, recalculées par le serveur (apps/api/src/sync/dates-reelles.integration.test.ts).
    b.base.recevoir(`UPDATE occupation SET reel_du = '2027-04-05', reel_au = '2027-05-18' WHERE serie_id = ?`, [SERIE_LAITUE]);
    expect(['2027-05-18', '2027-05-19']).toContain(barre(await plan('2027-05-20'), P2).au);
  });

  it('une saisie d’une autre ferme ne libère rien', async () => {
    recevoir('0192f0c1-1212-7000-8000-00000000f057', '0192f0c1-1212-7000-8000-000000001578');
    expect(barre(await plan('2027-05-20'), P2).au).toBe('2027-06-07');
  });
});

describe('T157 : fin prévue dépassée sans arrachage', () => {
  it('Planches et la fiche : « peut-être encore occupée » ; la voix le dit, avec le même chiffre', async () => {
    const p = await plan('2027-06-10');
    expect(barre(p, P2).aVerifier).toBe(true);
    const semaine = p.semaines.findIndex((s) => s.lundi === '2027-06-14');
    const creneau = premierCreneau(p, P2, semaine, new Map([[OCCUPATION_LAITUE, 30]]), 30) as { aVerifier?: boolean } | null;
    expect(creneau === null || creneau.aVerifier === true, 'jamais « libre » sans réserve dans la 3D').toBe(true);
    expect((await libreDit('2027-06-10')).tout).toMatch(/peut-être|à vérifier/);
  });

  it('arrachage noté : plus aucune réserve', async () => {
    await arracher('2027-06-10');
    const p = await plan('2027-06-12');
    expect(barre(p, P2).aVerifier).not.toBe(true);
    expect((await libreDit('2027-06-12')).tout).not.toMatch(/peut-être|à vérifier/);
  });

  it('planter sur cette planche : le formulaire prévient « peut-être encore »', async () => {
    const conteneur = document.createElement('div');
    document.body.append(conteneur);
    const racine = createRoot(conteneur);
    await act(async () => {
      racine.render(
        <FormulaireSerie porte={porteAu('2027-06-10')} fermeId={FERME} depart={{ sorte: 'creation', semaine: '2027-W24', emplacementId: P2 }} aujourdhui={() => '2027-06-10'} maintenant={() => new Date('2027-06-10T08:00:00Z')} surFermer={() => undefined} />,
      );
      await Promise.resolve();
    });
    await unTour();
    await attendre(() => aChamp('Culture'), 'formulaire lu');
    await saisir(champ('Culture'), 'bat');
    const choix = conteneur.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-variete="${VARIETE.grenobloise}"]`);
    if (choix === null) throw new Error('batavia absente');
    await toucher(choix);
    await unTour();
    expect(texte(conteneur)).toMatch(/peut-être encore/i);
    act(() => {
      racine.unmount();
    });
    conteneur.remove();
  });
});
