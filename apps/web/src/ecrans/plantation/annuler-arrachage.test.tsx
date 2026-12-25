// @vitest-environment happy-dom
/**
 * T154 (relecture critique) — dans le détail d'une plantation arrachée, sans limite de temps :
 *   « Annuler l’arrachage » → [data-testid="annuler-arrachage"] : [data-testid="planches-rouvertes"], bouton
 *     « Oui, annuler l’arrachage » ; place reprise depuis : [data-testid="place-reprise"], bouton bloqué ;
 *   « Corriger la date d’arrachage » → [data-testid="corriger-arrachage"] : « Date d’arrachage », « Enregistrer la date ».
 * « Annuler l’arrachage » rouvre toujours la partie arrachée à part, avec ses attributs : rien n'est réuni.
 * « Corriger » la date ou la variété → [data-testid="plantations-semblables"] : celles de même espèce, variété et
 * année dans la même zone, à cocher pour les corriger aussi, rien de coché d'avance. Une transaction.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { A, ajouterAsperges } from '../dicter/test/ferme-asperges.ts';
import { EcranPlan } from '../plan/EcranPlan.tsx';
import { CREE_LE, FERME, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { attendre, bouton, champ, creerBanc, desactive, remplir, texte, toucher, unTour, verifierOrdres, type Banc, type Ligne } from '../serie/test/outils.ts';
import { ordresPlantation, preparerArrachages, preparerCorrection } from './ecritures.ts';

const JOUR = '2026-09-30';
const ARRACHAGE = '2026-09-10';
let b: Banc;
let racine: Root;
let conteneur: HTMLDivElement;
let id = '';
const rang = (i: number): string => A.rangs[i] ?? '';

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await ajouterAsperges(b.base);
  const p = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: 300, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: [0, 1, 2].map((i) => ({ id: rang(i), longueurM: 30 })) });
  id = p.id;
  await b.porte.ecrireEnsemble(p.ordres);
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

async function arracher(rangs: readonly number[]): Promise<void> {
  await b.porte.ecrireEnsemble((await preparerArrachages(b.porte, [{ plantationId: id, date: ARRACHAGE, emplacementIds: rangs.map(rang) }])).ordres);
  b.remiseAZero();
}
const zone = (nom: string) => document.querySelector<HTMLElement>(`[data-testid="${nom}"]`);
async function ouvrir(i: number, action: string, formulaire: string): Promise<HTMLElement> {
  await act(async () => {
    racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => JOUR} />);
    await Promise.resolve();
  });
  await unTour();
  const barre = () => conteneur.querySelector<HTMLElement>(`[data-testid="ligne-plan"][data-id="${rang(i)}"] [data-testid="barre"]`);
  await attendre(() => barre() !== null, 'barre');
  await toucher(barre() ?? conteneur);
  await toucher(bouton(action, conteneur.querySelector('[role="dialog"]') ?? conteneur));
  await attendre(() => zone(formulaire) !== null, formulaire);
  await unTour();
  return zone(formulaire) ?? conteneur;
}
const plantations = () => b.base.lireDirect<Ligne>('SELECT * FROM plantation WHERE espece_id = ? AND supprime_le IS NULL ORDER BY date_arrachage', [A.asperge]);
const occupations = () => b.base.lireDirect<Ligne>('SELECT o.* FROM occupation o JOIN plantation p ON p.id = o.plantation_id WHERE p.espece_id = ? AND o.supprime_le IS NULL ORDER BY o.emplacement_id', [A.asperge]);
const semblable = () => zone('plantations-semblables')?.querySelector<HTMLElement>('input[type="checkbox"]') ?? conteneur;
async function reprendre(emplacement: string): Promise<void> {
  await b.base.writeTransaction(async (tx) => {
    const [serie] = await tx.getAll<{ id: string }>('SELECT id FROM serie WHERE ferme_id = ? LIMIT 1', [FERME]);
    await tx.execute('INSERT INTO occupation (id, ferme_id, emplacement_id, serie_id, longueur_m, prevu_du, prevu_au, cree_le, modifie_le) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)', ['0192f0c1-0154-7000-8000-0000000000fd', FERME, emplacement, serie?.id ?? '', '2026-09-20', '2026-11-15', CREE_LE, CREE_LE]);
  });
}

describe('T154 : annuler un arrachage bien après', () => {
  it('une partie : les planches sont nommées, elle rouvre à part ; « Annuler » l’arrache de nouveau', async () => {
    await arracher([0, 1]);
    const f = await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage');
    const dit = texte(zone('planches-rouvertes'));
    expect(['A-01', 'A-02', 'A-03'].map((c) => dit.includes(c))).toEqual([true, true, false]);
    expect(b.transactions()).toBe(0);
    await toucher(bouton('Oui, annuler l’arrachage', f));
    await attendre(() => plantations().every((p) => p.date_arrachage === null), 'rouverte');
    expect(b.transactions()).toBe(1);
    expect(plantations().map((p) => [p.id === id, p.nombre_plants]).sort()).toEqual([[false, null], [true, 300]]);
    expect(occupations().map((o) => [o.plantation_id === id, o.reel_au])).toEqual([[false, null], [false, null], [true, null]]);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => plantations().some((p) => p.date_arrachage === ARRACHAGE), 'arrachée de nouveau');
    expect(occupations().map((o) => o.reel_au)).toEqual([ARRACHAGE, ARRACHAGE, null]);
    verifierOrdres(b);
  });

  it('T152 : rang devenu gouttière depuis : dit avant, rouvert en pains, et dit après', async () => {
    await arracher([0]);
    await b.base.writeTransaction(async (tx) => {
      await tx.execute("UPDATE emplacement SET sorte = 'gouttiere', nombre_pains = 28 WHERE id = ?", [rang(0)]);
    });
    const f = await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage');
    expect(texte(zone('unite-changee'))).toMatch(/A-01.*en pains/);
    await toucher(bouton('Oui, annuler l’arrachage', f));
    await attendre(() => plantations().every((p) => p.date_arrachage === null), 'rouverte');
    expect(occupations().find((o) => o.emplacement_id === rang(0))).toMatchObject({ longueur_m: null, nombre_places: 28, reel_au: null });
    await attendre(() => texte(conteneur).includes('A-01 : 28 pains'), 'dit');
  });

  it('T152 : équipier : rien n’est écrit, et l’écran envoie vers le gérant', async () => {
    await arracher([0]);
    await b.base.writeTransaction(async (tx) => {
      await tx.execute("UPDATE emplacement SET sorte = 'gouttiere', nombre_pains = 28 WHERE id = ?", [rang(0)]);
      await tx.execute("UPDATE membre SET role = 'equipier'");
    });
    const f = await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage');
    await toucher(bouton('Oui, annuler l’arrachage', f));
    await attendre(() => /[Dd]emandez au gérant/.test(texte(f.querySelector('[role="alert"]'))), 'phrase');
    expect(plantations().some((p) => p.date_arrachage === ARRACHAGE)).toBe(true);
  });

  it('toute la plantation : elle rouvre', async () => {
    await arracher([0, 1, 2]);
    await toucher(bouton('Oui, annuler l’arrachage', await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage')));
    await attendre(() => plantations()[0]?.date_arrachage === null, 'rouverte');
    expect(occupations().map((o) => o.reel_au)).toEqual([null, null, null]);
  });

  it('l’origine a changé depuis : la partie arrachée rouvre telle qu’elle était, et l’écran le dit', async () => {
    await arracher([0]);
    await b.porte.ecrireEnsemble((await preparerCorrection(b.porte, id, { datePlantation: '2020-01-01', precisionDate: 'annee' }, JOUR)).ordres);
    const f = await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage');
    expect(texte(f)).toMatch(/de nouveau en place/);
    await toucher(bouton('Oui, annuler l’arrachage', f));
    await attendre(() => plantations().every((p) => p.date_arrachage === null), 'rouverte');
    expect(plantations().map((p) => p.date_plantation).sort()).toEqual(['2019-01-01', '2020-01-01']);
  });

  it('place reprise depuis : bloqué, la culture et la planche sont nommées', async () => {
    await arracher([0, 1]);
    await reprendre(rang(1));
    const f = await ouvrir(0, 'Annuler l’arrachage', 'annuler-arrachage');
    expect(texte(zone('place-reprise'))).toMatch(/A-02 : \S+.*20\/09\/2026/);
    expect(texte(zone('place-reprise'))).not.toContain('A-01');
    expect(desactive(bouton('Oui, annuler l’arrachage', f))).toBe(true);
    expect(b.transactions()).toBe(0);
  });
});

describe('T154 (contre-relecture) : deux plantations de la même phrase ne se réunissent jamais', () => {
  /** « … en 2019, le reste en 2019 » : A-01 à A-03 (300 plants, `id`), puis A-04 et A-05 (200), saisies à 40 ms près. */
  async function deuxPlantations(): Promise<string> {
    const p = ordresPlantation(FERME, { especeId: A.asperge, varieteId: null, nombrePlants: 200, datePlantation: '2019-01-01' as never, precisionDate: 'annee', emplacements: [3, 4].map((i) => ({ id: rang(i), longueurM: 30 })) });
    await b.porte.ecrireEnsemble(p.ordres);
    return p.id;
  }
  const lue = (p: string) => b.base.lireDirect<Ligne>('SELECT id, date_plantation, nombre_plants, date_arrachage, supprime_le FROM plantation WHERE id = ?', [p])[0];
  const planches = (p: string) => occupations().filter((o) => o.plantation_id === p).map((o) => o.emplacement_id);

  it('la seconde arrachée en entier puis rouverte : elle garde ses rangs et ses 200 plants, la première ne bouge pas', async () => {
    const seconde = await deuxPlantations();
    const avant = [lue(id), lue(seconde), planches(id), planches(seconde)];
    await b.porte.ecrireEnsemble((await preparerArrachages(b.porte, [{ plantationId: seconde, date: ARRACHAGE, emplacementIds: [rang(3), rang(4)] }])).ordres);
    const f = await ouvrir(3, 'Annuler l’arrachage', 'annuler-arrachage');
    await toucher(bouton('Oui, annuler l’arrachage', f));
    await attendre(() => occupations().every((o) => o.reel_au === null), 'rouverte');
    expect([lue(id), lue(seconde), planches(id), planches(seconde)]).toEqual(avant);
  });

  it('corriger l’année : l’autre est montrée avec ses planches et ses plants, rien de coché ; elle ne suit que cochée', async () => {
    const seconde = await deuxPlantations();
    const f = await ouvrir(1, 'Corriger', 'corriger-plantation');
    await remplir(champ('Année de plantation', f), '2020');
    const autres = zone('plantations-semblables');
    for (const dit of ['A-04', 'A-05', '200 plants']) expect(texte(autres)).toContain(dit);
    const cases = [...(autres?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
    expect(cases.map((c) => c.checked)).toEqual([false]);
    b.remiseAZero();
    await toucher(cases[0] ?? conteneur);
    await toucher(bouton('Enregistrer la correction', f));
    await attendre(() => lue(id)?.date_plantation === '2020-01-01', 'corrigée');
    expect(b.transactions()).toBe(1);
    expect([lue(seconde)?.date_plantation, lue(seconde)?.nombre_plants, lue(id)?.nombre_plants]).toEqual(['2020-01-01', 200, 300]);
  });
});

describe('T154 : corriger la date d’arrachage', () => {
  it('les planches suivent ; à venir, avant la plantation ou sur la culture suivante : bloqué', async () => {
    await arracher([0]);
    await reprendre(rang(0));
    const f = await ouvrir(0, 'Corriger la date d’arrachage', 'corriger-arrachage');
    const valider = () => desactive(bouton('Enregistrer la date', f));
    expect([champ('Date d’arrachage', f).value, valider()]).toEqual([ARRACHAGE, true]);
    for (const d of ['2026-10-01', '2018-12-31', '2026-09-25']) {
      await remplir(champ('Date d’arrachage', f), d);
      expect(valider(), d).toBe(true);
    }
    expect(texte(zone('place-reprise'))).toContain('A-01');
    await remplir(champ('Date d’arrachage', f), '2026-09-15');
    await toucher(bouton('Enregistrer la date', f));
    await attendre(() => plantations().some((p) => p.date_arrachage === '2026-09-15'), 'redatée');
    expect(b.transactions()).toBe(1);
    expect(occupations().map((o) => o.reel_au)).toEqual(['2026-09-15', null, null]);
  });
});

describe('T154 : corriger une plantation séparée', () => {
  it('la partie arrachée est montrée ; cochée : même lot, et « Annuler » rend les deux', async () => {
    await arracher([0]);
    const f = await ouvrir(1, 'Corriger', 'corriger-plantation');
    await remplir(champ('Année de plantation', f), '2020');
    expect(texte(zone('plantations-semblables'))).toMatch(/A-01.*arrachée le 10\/09\/2026/i);
    await toucher(semblable());
    await toucher(bouton('Enregistrer la correction', f));
    await attendre(() => plantations().every((p) => p.date_plantation === '2020-01-01'), 'corrigées');
    expect(b.transactions()).toBe(1);
    expect(occupations().map((o) => o.prevu_du)).toEqual(Array(3).fill('2020-01-01'));
    // Le nombre de plants reste celui de chaque partie.
    expect(plantations().map((p) => p.nombre_plants)).toEqual([300, null]);
    await toucher(bouton('Annuler', conteneur));
    await attendre(() => plantations().every((p) => p.date_plantation === '2019-01-01'), 'annulées');
  });

  it('pas cochée : l’autre ne bouge pas ; cochée, une date après son arrachage bloque les deux', async () => {
    await arracher([0]);
    const f = await ouvrir(1, 'Corriger', 'corriger-plantation');
    await remplir(champ('Ou le jour exact, si vous le savez', f), '2026-09-20');
    await toucher(semblable());
    expect(desactive(bouton('Enregistrer la correction', f))).toBe(true);
    await toucher(semblable());
    await toucher(bouton('Enregistrer la correction', f));
    await attendre(() => plantations().some((p) => p.date_plantation === '2026-09-20'), 'corrigée');
    expect(plantations().map((p) => p.date_plantation).sort()).toEqual(['2019-01-01', '2026-09-20']);
  });

  it('pas après une récolte ni une campagne : la raison est dite', async () => {
    const campagne = '0192f0c1-0154-7000-8000-0000000000ca';
    await b.base.writeTransaction(async (tx) => {
      await tx.execute('INSERT INTO campagne (id, ferme_id, plantation_id, annee, cree_le, modifie_le) VALUES (?, ?, ?, 2022, ?, ?)', [campagne, FERME, id, CREE_LE, CREE_LE]);
      await tx.execute("INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'recolte', '2022-05-03', ?, ?, 'saisie', ?, '[]', '[]', '{}', ?)", ['0192f0c1-0154-7000-8000-0000000000cb', FERME, CREE_LE, UTILISATEUR, campagne, CREE_LE]);
    });
    const f = await ouvrir(1, 'Corriger', 'corriger-plantation');
    await remplir(champ('Année de plantation', f), '2023');
    expect(texte(f)).toMatch(/campagne 2022/i);
    expect(desactive(bouton('Enregistrer la correction', f))).toBe(true);
    await remplir(champ('Ou le jour exact, si vous le savez', f), '2022-06-01');
    expect(texte(f)).toMatch(/récolte.*03\/05\/2022/i);
    expect(desactive(bouton('Enregistrer la correction', f))).toBe(true);
  });
});
