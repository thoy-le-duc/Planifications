// @vitest-environment happy-dom
/**
 * Tests d'acceptation T154 (critique) — corriger et arracher à l'écran (Planches et 3D), « à venir », conflit
 * de l'année en cours. Ferme : ../dicter/test/ferme-asperges.ts ; asperges « en 2019 » sur A-01 … A-03.
 *
 * Contrat d'écran nouveau, dans le détail d'une plantation (Planches) et la fiche de planche (3D) :
 * boutons « Corriger » et « Arracher ».
 *   [data-testid="corriger-plantation"] : « Année de plantation », « Ou le jour exact, si vous le savez »,
 *     « Nombre de plants (facultatif) » (préremplis), bouton « Enregistrer la correction ».
 *   [data-testid="arracher-plantation"] : « Date d’arrachage » (préremplie au jour), boutons « Toute la
 *     plantation » et « Certaines planches » (aucun choisi d'avance), cases nommées « <zone> <code> »,
 *     [data-testid="planches-arrachees"], bouton « Valider l’arrachage » ; date à venir : bloqué.
 * Une transaction, puis le bandeau « saisie-annulable » (« Annuler »). « Supprimer » dit « erreur de saisie ».
 */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, ajouterAsperges, codeRang } from '../dicter/test/ferme-asperges.ts';
import { chargerPlan, chargerSaisons } from '../plan/calculs.ts';
import { EcranPlan } from '../plan/EcranPlan.tsx';
import { FichePlanche } from '../plan3d/FichePlanche.tsx';
import { CREE_LE, FERME, SAISON } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, creerBanc, desactive, texte, toucher, unTour, verifierOrdres, type Banc, type Ligne } from '../serie/test/outils.ts';
import { EcranPlantation } from './EcranPlantation.tsx';
import { ordresPlantation } from './ecritures.ts';

const JOUR = '2026-09-30';
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // T190 : les écritures lisent l'horloge (« à venir ») : la date est figée, l'essai ne dépend pas du jour où il tourne.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${JOUR}T08:00:00Z`) });
  b = await creerBanc();
  await ajouterAsperges(b.base);
  b.remiseAZero();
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
  vi.useRealTimers();
});

async function planter(datePlantation = '2019-01-01', precisionDate: 'annee' | 'jour' = 'annee', saisie = '2026-09-01T08:00:00Z', rangs = [0, 1, 2]): Promise<string> {
  const { id, ordres } = ordresPlantation(
    FERME,
    { especeId: A.asperge, varieteId: null, nombrePlants: 300, datePlantation: datePlantation as never, precisionDate, emplacements: rangs.map((i) => ({ id: A.rangs[i] ?? '', longueurM: 30 })) },
    () => new Date(saisie),
  );
  await b.porte.ecrireEnsemble(ordres);
  b.remiseAZero();
  return id;
}
const rendre = async (e: ReactNode) => {
  await act(async () => {
    racine.render(e);
    await Promise.resolve();
  });
  await unTour();
};
async function detail(rang = 1): Promise<HTMLElement> {
  await rendre(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} />);
  const barre = () => conteneur.querySelector<HTMLElement>(`[data-testid="ligne-plan"][data-id="${A.rangs[rang] ?? ''}"] [data-testid="barre"]`);
  await attendre(() => barre() !== null, 'barre');
  await toucher(barre() ?? conteneur);
  const d = conteneur.querySelector<HTMLElement>('[role="dialog"]');
  if (d === null) throw new Error('détail fermé');
  return d;
}
const zone = (nom: string) => () => document.querySelector<HTMLElement>(`[data-testid="${nom}"]`);
async function ouvrir(action: 'Corriger' | 'Arracher'): Promise<HTMLElement> {
  await toucher(bouton(action, await detail()));
  const f = zone(action === 'Corriger' ? 'corriger-plantation' : 'arracher-plantation');
  await attendre(() => f() !== null, `formulaire ${action}`);
  await unTour();
  return f() ?? conteneur;
}
function champ(f: HTMLElement, nom: string): HTMLInputElement {
  const l = [...f.querySelectorAll('label')].find((x) => texte(x) === nom);
  const c = l === undefined ? null : (document.getElementById(l.htmlFor) ?? l.querySelector('input'));
  if (c === null) throw new Error(`pas de champ « ${nom} »`);
  return c as HTMLInputElement;
}
async function remplir(f: HTMLElement, nom: string, valeur: string): Promise<void> {
  const c = champ(f, nom);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(c, valeur);
    c.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await unTour();
}
async function cocher(f: HTMLElement, code: string): Promise<void> {
  const c = f.querySelector<HTMLElement>(`input[aria-label="Asperges ${code}"]`);
  if (c === null) throw new Error(`pas de case ${code}`);
  await toucher(c);
}
const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? AND supprime_le IS NULL ORDER BY date_arrachage', [A.asperge]);
const occupations = () => b.base.lireDirect<Ligne>('SELECT o.* FROM occupation o JOIN plantation p ON p.id = o.plantation_id WHERE p.espece_id = ? AND o.supprime_le IS NULL ORDER BY o.emplacement_id', [A.asperge]);
const annuler = async () => {
  await attendre(() => zone('saisie-annulable')() !== null, 'bandeau');
  await toucher(bouton('Annuler', conteneur));
};

describe('T154 : corriger à l’écran', () => {
  it('année et nombre de plants : une transaction, les occupations suivent ; « Annuler » rend l’ancienne', async () => {
    const id = await planter();
    const f = await ouvrir('Corriger');
    expect(champ(f, 'Année de plantation').value).toBe('2019');
    await remplir(f, 'Année de plantation', '2020');
    await remplir(f, 'Nombre de plants (facultatif)', '250');
    expect(b.transactions()).toBe(0);
    await toucher(bouton('Enregistrer la correction', f));
    await attendre(() => plantations()[0]?.date_plantation === '2020-01-01', 'corrigée');
    expect(b.transactions()).toBe(1);
    expect([plantations()[0]?.id, plantations()[0]?.precision_date, plantations()[0]?.nombre_plants]).toEqual([id, 'annee', 250]);
    expect(occupations().map((o) => [o.prevu_du, o.reel_du])).toEqual(Array(3).fill(['2020-01-01', '2020-01-01']));
    await annuler();
    await attendre(() => plantations()[0]?.date_plantation === '2019-01-01', 'annulée');
    expect([plantations()[0]?.nombre_plants, occupations()[0]?.prevu_du]).toEqual([300, '2019-01-01']);
    verifierOrdres(b);
  });
});

describe('T154 : arracher à l’écran', () => {
  it('rien de choisi d’avance ; date à venir ou avant la plantation : bloqué', async () => {
    await planter('2019-03-15', 'jour');
    const f = await ouvrir('Arracher');
    expect(champ(f, 'Date d’arrachage').value).toBe(JOUR);
    expect(desactive(bouton('Valider l’arrachage', f))).toBe(true);
    await toucher(bouton('Toute la plantation', f));
    expect(desactive(bouton('Valider l’arrachage', f))).toBe(false);
    for (const d of ['2026-10-01', '2019-03-14']) {
      await remplir(f, 'Date d’arrachage', d);
      expect(desactive(bouton('Valider l’arrachage', f)), d).toBe(true);
    }
    expect(b.transactions()).toBe(0);
  });

  it('certaines planches : noms en clair, deux plantations en une transaction ; « Annuler » n’en rend qu’une', async () => {
    const id = await planter();
    const f = await ouvrir('Arracher');
    await toucher(bouton('Certaines planches', f));
    await cocher(f, codeRang(0));
    await cocher(f, codeRang(1));
    const dit = texte(f.querySelector('[data-testid="planches-arrachees"]'));
    expect([dit.includes('A-01'), dit.includes('A-02'), dit.includes('A-03')]).toEqual([true, true, false]);
    await toucher(bouton('Valider l’arrachage', f));
    await attendre(() => plantations().length === 2, 'séparée');
    expect(b.transactions()).toBe(1);
    const [gardee, arrachee] = plantations();
    expect([gardee?.id, gardee?.date_arrachage, arrachee?.date_arrachage, arrachee?.date_plantation]).toEqual([id, null, JOUR, '2019-01-01']);
    expect(occupations().map((o) => [o.plantation_id, o.reel_au])).toEqual([[arrachee?.id, JOUR], [arrachee?.id, JOUR], [id, null]]);
    await annuler();
    await attendre(() => plantations().length === 1, 'annulé');
    expect(occupations().map((o) => [o.plantation_id, o.reel_au])).toEqual(Array(3).fill([id, null]));
    verifierOrdres(b);
  });

  it('hors des planches gardées, la place est libre pour le plan : la barre finit ce jour-là', async () => {
    await planter();
    const f = await ouvrir('Arracher');
    await toucher(bouton('Toute la plantation', f));
    await toucher(bouton('Valider l’arrachage', f));
    await attendre(() => plantations()[0]?.date_arrachage === JOUR, 'arrachée');
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2026);
    if (saison === undefined) throw new Error('saison 2026 absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: JOUR });
    const barres = plan.lignes.flatMap((l) => (l.sorte === 'emplacement' && l.id === A.rangs[0] ? l.barres : []));
    expect(barres.map((x) => [x.au, x.plantee])).toEqual([[JOUR, 'plantée en 2019']]);
  });
});

describe('T154 : supprimer ne sert qu’à l’erreur de saisie', () => {
  it('la confirmation le dit, et renvoie à « Arracher »', async () => {
    await planter();
    await toucher(bouton('Supprimer cette plantation', await detail()));
    await attendre(() => zone('confirmer-suppression')() !== null, 'confirmation');
    const question = texte(zone('confirmer-suppression')());
    expect(question).toMatch(/erreur de saisie/i);
    expect(question).toMatch(/arrach/i);
  });
});

describe('T154 : la fiche de planche de la 3D', () => {
  async function fiche(semaine: number): Promise<void> {
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2027);
    if (saison === undefined) throw new Error('saison 2027 absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: '2027-03-01' });
    await rendre(<FichePlanche porte={b.porte} plan={plan} plancheId={A.rangs[0] ?? ''} semaine={semaine} occupationId={null} surFermer={() => undefined} />);
  }
  it.each<['Corriger' | 'Arracher', string]>([
    ['Corriger', 'corriger-plantation'],
    ['Arracher', 'arracher-plantation'],
  ])('« %s » y ouvre le même formulaire', async (action, nom) => {
    await planter();
    await fiche(9);
    await toucher(bouton(action, conteneur));
    await attendre(() => zone(nom)() !== null, nom);
  });
  it('arrachée le 01/03/2027 : visible avant, « Libre » après', async () => {
    await planter();
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('UPDATE plantation SET date_arrachage = ?', ['2027-03-01']);
      await tx.execute('UPDATE occupation SET reel_au = ? WHERE plantation_id IS NOT NULL', ['2027-03-01']);
    });
    await fiche(2);
    expect(texte(conteneur.querySelector('[data-testid="fiche-culture"]'))).toContain('Asperge, plantée en 2019');
    await fiche(14);
    expect(conteneur.querySelector('[data-testid="fiche-libre"]')).not.toBeNull();
    // Une plantation arrachée ne s'arrache plus depuis cette fiche.
    expect([...conteneur.querySelectorAll('button')].map((x) => texte(x))).not.toContain('Arracher');
  });
});

describe('T154 : une plantation à venir', () => {
  it('« en mars » : un jour exact à venir s’enregistre, « à planter », sans début réel', async () => {
    await rendre(<EcranPlantation porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} emplacementId={A.rangs[0]} surFermer={() => undefined} />);
    await attendre(() => conteneur.querySelector('select') !== null, 'formulaire');
    const culture = conteneur.querySelector('select');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(culture, A.asperge);
      culture?.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await unTour();
    await remplir(conteneur, 'Ou le jour exact, si vous le savez', '2027-03-15');
    expect(texte(conteneur)).toContain('à planter le 15/03/2027');
    expect(texte(conteneur)).not.toContain('plantée le');
    await toucher(bouton('Enregistrer', conteneur));
    await attendre(() => plantations().length === 1, 'prévue');
    expect([plantations()[0]?.date_plantation, plantations()[0]?.precision_date]).toEqual(['2027-03-15', 'jour']);
    expect(occupations().map((o) => [o.prevu_du, o.reel_du])).toEqual([['2027-03-15', null]]);
  });
  it('dans Planches : « à planter », et pas d’« Arracher »', async () => {
    await planter('2026-11-15', 'jour');
    const d = await detail();
    expect(texte(d)).toContain('à planter le 15/11/2026');
    expect([...d.querySelectorAll('button')].map((x) => texte(x))).not.toContain('Arracher');
    expect(() => bouton('Corriger', d)).not.toThrow();
  });
});

describe('T154 : une année seule ne cache plus un conflit de l’année en cours', () => {
  async function serieDeLEte(): Promise<void> {
    await b.base.writeTransaction(async (tx) => {
      const [serie] = await tx.getAll<{ id: string }>('SELECT id FROM serie WHERE ferme_id = ? LIMIT 1', [FERME]);
      await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)', ['0192f0c1-0154-7000-8000-0000000000fe', FERME, A.rangs[4] ?? '', serie?.id ?? '', '2026-06-01', '2026-09-30', CREE_LE, CREE_LE]);
    });
  }
  it('« en 2026 » saisie en mars, série de juin à septembre : conflit sur le plan', async () => {
    await serieDeLEte();
    await planter('2026-01-01', 'annee', '2026-03-15T08:00:00Z', [4]);
    const saison = (await chargerSaisons(b.porte, FERME)).find((s) => s.id === SAISON.s2026);
    if (saison === undefined) throw new Error('saison 2026 absente');
    const plan = await chargerPlan(b.porte, FERME, { saison, aujourdhui: JOUR });
    const conflits = plan.lignes.flatMap((l) => (l.sorte === 'emplacement' && l.id === A.rangs[4] ? l.conflits.map((c) => c.sorte) : []));
    expect(conflits).toEqual(['surcharge']);
  });
  it('à la saisie, en mars : le conflit est dit avant d’enregistrer', async () => {
    await serieDeLEte();
    await rendre(<EcranPlantation porte={b.porte} fermeId={FERME} aujourdhui={() => '2026-03-15'} emplacementId={A.rangs[4]} surFermer={() => undefined} />);
    await attendre(() => conteneur.querySelector('select') !== null, 'formulaire');
    await remplir(conteneur, 'Année de plantation', '2026');
    expect(texte(conteneur.querySelector('[data-testid="conflits-plantation"]'))).toContain('A-05');
  });
});
