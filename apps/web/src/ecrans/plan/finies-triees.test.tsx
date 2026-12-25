// @vitest-environment happy-dom
/**
 * T157, relecture critique (B1, B2) — la liste des cultures finies ne coche d'avance que ce qui a vraiment été planté,
 * d'après le journal lu à l'ouverture ; propose une date qui ne contredit pas la dernière récolte ; et ne dit « libre »
 * que ce qui l'est. « Jamais plantée » retire la série, « Plantée, arrachée depuis » la garde. Même choix dans la fiche.
 * Une coupure en route se dit, et le dernier geste groupé reste annulable depuis la liste.
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) sur T2-P02.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type BaseLocale, type PorteDonnees } from '@planif/sync';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc, type Ligne } from '../serie/test/outils.ts';
import { arracherPlanche } from './arrachage-serie.ts';
import { arracherEnsemble, gesteGarde } from './arrachages.ts';
import { chargerPlan, type BarrePlan } from './calculs.ts';
import { EcranPlan } from './EcranPlan.tsx';
import { culturesFinies } from './finies.ts';

const [P1, P2] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02];
const JOUR = '2027-09-05';
const [SALADE, OCC_SALADE] = ['0192f0c1-1212-7000-8000-0000000015c1', '0192f0c1-1212-7000-8000-0000000015c2'];
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;
let instant: number;

const copier = async (table: string, id: string, change: Ligne): Promise<void> => {
  const [o] = b.base.lireDirect<Ligne>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  const copie = { ...o, ...change };
  await b.base.execute(`INSERT INTO ${table} (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
};
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  instant = Date.parse(`${JOUR}T08:00:00Z`);
  b = await creerBanc();
  // La batavia plantée, jamais arrachée ; une autre prévue derrière elle, jamais plantée.
  await copier('serie', SERIE_LAITUE, { id: SALADE });
  await copier('occupation', OCCUPATION_LAITUE, { id: OCC_SALADE, serie_id: SALADE, prevu_du: '2027-06-07', prevu_au: '2027-08-09' });
  // Dates de la série accordées à son occupation : « Annuler » les vérifie.
  b.base.recevoir(`UPDATE serie SET ancre_date = '2027-06-07', prevu_semis_pepiniere = '2027-05-10', prevu_mise_en_place = '2027-06-07', prevu_debut_recolte = '2027-07-26', prevu_fin_recolte = '2027-08-09' WHERE id = ?`, [SALADE]);
  await saisir('plantation', '2027-04-05', SERIE_LAITUE);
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
  localStorage.clear();
});
const porteSur = (base: BaseLocale): PorteDonnees => creerPorte(base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date((instant += 1000)) });
const porte = (): PorteDonnees => porteSur(b.base);
const saisir = (etape: 'plantation' | 'arrachage' | null, date: string, serieId: string, planches: readonly string[] = [P2]) =>
  porte().saisirEvenement({ type: etape === null ? 'recolte' : 'realise', date: date as never, source: 'tap', culture: { sorte: 'serie', serieId: serieId as Id<'Serie'> }, emplacementIds: planches as never, note: null, photos: [], remplaceEvenement: null, detail: (etape === null ? { quantite: 3, unite: 'piece', categorie: null } : { etape, quantiteReelle: null }) as never });
/** L'événement au journal, les dates pas rangées : une saisie d'avant T157. */
const avantT157 = async (...a: Parameters<typeof saisir>) => {
  await saisir(...a);
  b.base.recevoir('UPDATE occupation SET reel_du = NULL, reel_au = NULL WHERE serie_id = ?', [a[2]]);
};
const plan = () => chargerPlan(porte(), FERME, { saison: { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' }, aujourdhui: JOUR });
const barres = async (): Promise<ReadonlyMap<string, BarrePlan>> => new Map((await plan()).lignes.flatMap((l) => (l.sorte === 'emplacement' ? l.barres.map((x) => [x.occupationId, x] as const) : [])));
const arrachages = () => b.base.lireDirect<{ date: string; serie_id: string; remplace_sorte: string | null }>(`SELECT date, serie_id, remplace_sorte FROM evenement WHERE type = 'realise' AND json_extract(detail, '$.etape') = 'arrachage' ORDER BY rowid`);
const serie = (id: string) => b.base.lireDirect<{ statut: string; supprime_le: string | null }>('SELECT statut, supprime_le FROM serie WHERE id = ?', [id])[0];
const occupation = (id: string) => b.base.lireDirect<{ supprime_le: string | null; reel_au: string | null }>('SELECT supprime_le, reel_au FROM occupation WHERE id = ?', [id])[0];

const attendre = async (vrai: () => boolean, quoi: string): Promise<void> => {
  for (let k = 0; k < 300 && !vrai(); k++) {
    await act(async () => {
      await new Promise((f) => setTimeout(f, 10));
    });
  }
  expect(vrai(), quoi).toBe(true);
};
const q = (sel: string) => conteneur.querySelector<HTMLElement>(sel);
const texte = () => conteneur.textContent.replace(/\s+/g, ' ');
const bouton = (t: string | RegExp) => [...conteneur.querySelectorAll('button')].find((x) => (typeof t === 'string' ? x.textContent.trim() === t : t.test(x.textContent)));
const toucher = (e: HTMLElement | null | undefined): void => {
  if (e == null) throw new Error('rien à toucher');
  act(() => {
    e.click();
  });
};
const ouvrir = async (p: PorteDonnees = porte()): Promise<void> => {
  await act(async () => {
    racine.render(<EcranPlan porte={p} fermeId={FERME} utilisateurId={UTILISATEUR} aujourdhui={() => JOUR} />);
    await Promise.resolve();
  });
  await attendre(() => q('[data-testid="cultures-finies"]') !== null, 'ligne en tête');
};
const ouvrirListe = async (p?: PorteDonnees): Promise<void> => {
  await ouvrir(p);
  toucher(q('[data-testid="cultures-finies"]'));
  await attendre(() => q('[data-testid="finies-triees"]') !== null, 'journal lu, liste triée');
};
const lignes = (testid: string) => [...conteneur.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];

describe('T157 B1 : jamais plantée', () => {
  it('à part, sans case cochée ; « Noter » n’écrit que ce qui a poussé, et la planche n’est jamais dite libre sans réserve', async () => {
    await ouvrirListe();
    expect(lignes('culture-finie')).toHaveLength(1);
    expect(lignes('culture-finie')[0]?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
    expect(texte()).toContain('Plantation jamais notée');
    expect(lignes('jamais-plantee')).toHaveLength(1);
    expect(lignes('jamais-plantee')[0]?.querySelectorAll('[aria-pressed="true"], input:checked')).toHaveLength(0);
    toucher(bouton('Noter 1 arrachage'));
    await attendre(() => q('[data-testid="saisie-annulable"]') !== null, 'bandeau');
    expect(arrachages().map((a) => a.serie_id)).toEqual([SERIE_LAITUE]);
    expect(q('[data-testid="saisie-annulable"]')?.textContent, 'la salade y est peut-être encore').toContain('pas encore libre');
  }, 30_000);

  it('« Jamais plantée » : série abandonnée, occupations retirées, rien au journal ; la batavia garde sa réserve ; annulé, tout revient', async () => {
    await ouvrirListe();
    toucher(lignes('culture-finie')[0]?.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    expect(bouton(/^(Noter|Retirer)/)?.disabled ?? true).toBe(true);
    toucher(bouton('Jamais plantée'));
    toucher(bouton('Retirer 1 culture'));
    await attendre(() => q('[data-testid="saisie-annulable"]') !== null, 'bandeau');
    expect(serie(SALADE)).toEqual({ statut: 'abandonnee', supprime_le: null });
    expect(occupation(OCC_SALADE)?.supprime_le).not.toBeNull();
    expect(arrachages()).toEqual([]);
    expect((await barres()).get(OCCUPATION_LAITUE)?.aVerifier).toBe(true);
    toucher(bouton('Annuler'));
    await attendre(() => occupation(OCC_SALADE)?.supprime_le === null, 'revenue');
    expect(serie(SALADE)?.statut).toBe('prevue');
  }, 30_000);

  it('« Plantée, arrachée depuis » : la date est demandée, l’arrachage noté', async () => {
    await ouvrirListe();
    toucher(lignes('culture-finie')[0]?.querySelector<HTMLInputElement>('input[type="checkbox"]'));
    toucher(bouton('Plantée, arrachée depuis'));
    expect(lignes('jamais-plantee')[0]?.querySelector<HTMLInputElement>('input[type="date"]')?.value).toBe('2027-08-09');
    toucher(bouton('Noter 1 arrachage'));
    await attendre(() => arrachages().length === 1, 'écrit');
    expect(arrachages()).toEqual([{ date: '2027-08-09', serie_id: SALADE, remplace_sorte: null }]);
  }, 30_000);

  it('plantée avant T157 (au journal, dates pas rangées) : avec les plantées, malgré la colonne vide', async () => {
    await avantT157('plantation', '2027-06-08', SALADE);
    await ouvrirListe();
    expect(lignes('jamais-plantee')).toHaveLength(0);
    expect(lignes('culture-finie').length).toBeGreaterThan(0);
  }, 30_000);

  it('dans la fiche : « Arraché ? » demande d’abord si elle a été plantée', async () => {
    await ouvrir();
    toucher(q(`[data-occupation="${OCC_SALADE}"]`));
    toucher(bouton('Arraché ?'));
    await attendre(() => bouton('Jamais plantée') !== undefined, 'choix');
    expect(arrachages(), 'rien d’écrit avant le choix').toEqual([]);
    toucher(bouton('Jamais plantée'));
    await attendre(() => serie(SALADE)?.statut === 'abandonnee', 'retirée');
    await attendre(() => q('[data-testid="saisie-annulable"]') !== null, 'annulable');
  }, 30_000);

  it('dans la fiche, même avec une date réelle rangée dans le plan : c’est le journal qui dit si elle a été plantée', async () => {
    b.base.recevoir('UPDATE occupation SET reel_du = prevu_du WHERE id = ?', [OCC_SALADE]);
    await ouvrir();
    toucher(q(`[data-occupation="${OCC_SALADE}"]`));
    toucher(bouton('Arraché ?'));
    await attendre(() => bouton('Jamais plantée') !== undefined, 'choix');
    expect(arrachages()).toEqual([]);
  }, 30_000);
});

describe('T157 B2 : récolte après la fin prévue', () => {
  it('date proposée : la dernière récolte ; la planche se libère', async () => {
    await saisir(null, '2027-06-20', SERIE_LAITUE);
    await ouvrirListe();
    expect(lignes('culture-finie')[0]?.textContent).toContain('20 juin');
    toucher(bouton('Noter 1 arrachage'));
    await attendre(() => arrachages().length === 1, 'écrit');
    expect(arrachages()[0]?.date).toBe('2027-06-20');
    expect(occupation(OCCUPATION_LAITUE)?.reel_au).toBe('2027-06-20');
  }, 30_000);

  it('ce qui est vraiment libre : dit planche par planche, d’après la place', async () => {
    const deux = [SERIE_LAITUE].map((serieId) => ({ serieId, libelle: 'Batavia', planches: [{ id: P2, code: 'T2-P02' }], date: '2027-06-07' }));
    const avec = await arracherEnsemble(porte(), FERME, JOUR, deux);
    expect([avec.libres, avec.planches], 'la salade prévue y est peut-être encore').toEqual([0, 1]);
    await avec.annuler();
    b.base.recevoir(`UPDATE occupation SET supprime_le = '2027-09-01T08:00:00.000Z' WHERE id = ?`, [OCC_SALADE]);
    const sans = await arracherEnsemble(porte(), FERME, JOUR, deux);
    expect([sans.libres, sans.planches]).toEqual([1, 1]);
  });
});

describe('T157 : arrachage noté avant T157', () => {
  it('« Arraché ? » range la série et le dit ; une seconde fois : rien à faire', async () => {
    await avantT157('arrachage', '2027-06-01', SERIE_LAITUE);
    expect(occupation(OCCUPATION_LAITUE)?.reel_au).toBeNull();
    const p = { serieId: SERIE_LAITUE, plancheId: P2, code: 'T2-P02', libelle: 'Batavia' };
    const note = await arracherPlanche(porte(), FERME, JOUR, p);
    expect(note?.titre).toBe('Déjà noté le 1er juin : planche libérée');
    expect(note?.rienDeNouveau).toBe(true);
    expect(occupation(OCCUPATION_LAITUE)?.reel_au).toBe('2027-06-01');
    expect(arrachages()).toHaveLength(1);
    expect(await arracherPlanche(porte(), FERME, JOUR, p)).toBeNull();
  });

  it('dans la liste : pas proposé comme non noté ; un geste libère ces planches', async () => {
    await avantT157('arrachage', '2027-06-01', SERIE_LAITUE);
    b.base.recevoir(`UPDATE occupation SET supprime_le = '2027-09-01T08:00:00.000Z' WHERE id = ?`, [OCC_SALADE]);
    await ouvrirListe();
    expect(lignes('culture-finie')).toHaveLength(0);
    toucher(bouton(/^Libérer 1 planche/));
    await attendre(() => occupation(OCCUPATION_LAITUE)?.reel_au === '2027-06-01', 'rangée');
    expect(arrachages()).toHaveLength(1);
  }, 30_000);
});

describe('T157 : coupure pendant le geste groupé', () => {
  const N = 300;
  const id = (k: number) => `0192f0c1-1212-7000-9000-${String(k).padStart(12, '0')}`;
  const liste = Array.from({ length: N }, (_, k) => ({ serieId: id(k), libelle: 'Batavia', planches: [{ id: P1, code: 'T2-P01' }], date: '2027-06-07' }));
  const semer = async () => {
    for (let k = 0; k < N; k++) {
      await copier('serie', SERIE_LAITUE, { id: id(k) });
      await copier('occupation', OCCUPATION_LAITUE, { id: `${id(k)}-o`, serie_id: id(k), emplacement_id: P1, reel_du: '2027-04-05' });
    }
  };
  /** Base qui n'accepte que `n` transactions d'écriture. */
  const coupee = (n: number): BaseLocale => ({
    getAll: (sql, p) => b.base.getAll(sql, p),
    execute: (sql, p) => b.base.execute(sql, p),
    onChange: (g, o) => b.base.onChange(g, o),
    writeTransaction: (fn) => (n-- > 0 ? b.base.writeTransaction(fn) : Promise.reject(new Error('base fermée'))),
  });
  const actifs = () => arrachages().filter((a) => a.remplace_sorte === null).length - arrachages().filter((a) => a.remplace_sorte === 'annulation').length;

  it('l’annulation échoue aussi : l’erreur dit combien restent ; le geste gardé les annule tous plus tard', async () => {
    await semer();
    const erreur: unknown = await arracherEnsemble(porteSur(coupee(1)), FERME, JOUR, liste).then(() => null, (e: unknown) => e);
    expect(erreur).toMatchObject({ name: 'GesteCoupe', notes: 200 });
    expect(actifs()).toBe(200);
    const garde = await gesteGarde(porte(), FERME, JOUR);
    expect(garde?.notes).toBe(200);
    await garde?.annuler();
    expect(actifs()).toBe(0);
    expect(await gesteGarde(porte(), FERME, JOUR)).toBeNull();
  }, 60_000);

  it('dans la liste : le dernier geste groupé s’annule ; un nouveau geste le remplace', async () => {
    await semer();
    await arracherEnsemble(porteSur(coupee(1)), FERME, JOUR, liste).catch(() => undefined);
    await ouvrirListe();
    expect(texte()).toMatch(/Dernier geste groupé.*200 arrachages/);
    toucher(bouton('Annuler ce geste'));
    await attendre(() => actifs() === 0, 'annulé');
  }, 60_000);

  it('annulation réussie après une panne : rien ne reste, et c’est l’erreur d’origine', async () => {
    await semer();
    let k = 0;
    const base: BaseLocale = { ...coupee(1000), writeTransaction: (fn) => (++k === 2 ? Promise.reject(new Error('disque plein')) : b.base.writeTransaction(fn)) };
    await expect(arracherEnsemble(porteSur(base), FERME, JOUR, liste)).rejects.toThrow('disque plein');
    expect(actifs()).toBe(0);
    expect(await gesteGarde(porte(), FERME, JOUR)).toBeNull();
  }, 60_000);
});

it('T157 : la marque de réserve se pose sur la dernière culture vraiment plantée', async () => {
  const { barreAMarquer } = await import('./finies.ts');
  const ligne = (await plan()).lignes.find((l) => l.id === P2);
  expect(ligne?.sorte === 'emplacement' ? barreAMarquer(ligne)?.occupationId : null).toBe(OCCUPATION_LAITUE);
  expect(culturesFinies((await plan()).lignes).map((f) => f.serieId).sort()).toEqual([SERIE_LAITUE, SALADE].sort());
});
