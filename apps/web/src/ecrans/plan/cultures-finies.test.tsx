// @vitest-environment happy-dom
/**
 * T157, retour du chef — trop d'alertes : une seule ligne discrète en tête de Planches, « n cultures finies, arrachage
 * pas noté », ouvre la liste à cocher (tout coché, la fin prévue comme date d'arrachage, modifiable). Un seul
 * enregistrement, annulable en entier, jamais deux fois le même arrachage. Sur le plan, la marque ne se montre que sur
 * la dernière culture de la planche.
 * Ferme : ../serie/test/ferme-serie.ts, la batavia (05/04 → 07/06/2027) posée sur T2-P01 et T2-P02.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Id } from '@planif/core';
import { creerPorte, type PorteDonnees } from '@planif/sync';
import { EMPLACEMENT, FERME, OCCUPATION_LAITUE, SAISON, SERIE_LAITUE, UTILISATEUR } from '../serie/test/ferme-serie.ts';
import { creerBanc, type Banc, type Ligne } from '../serie/test/outils.ts';
import { arracherPlanche } from './arrachage-serie.ts';
import { arracherEnsemble } from './arrachages.ts';
import { chargerPlan, type Plan } from './calculs.ts';
import { EcranPlan } from './EcranPlan.tsx';
import { culturesFinies } from './finies.ts';

const [P1, P2, P3] = [EMPLACEMENT.t2p01, EMPLACEMENT.t2p02, EMPLACEMENT.t2p03];
const JOUR = '2027-06-20';
const S2027 = { id: SAISON.s2027, nom: '2027', debut: '2027-01-01', fin: '2027-12-31' };
const SUITE = '0192f0c1-1212-7000-8000-0000000015b1';
let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

const copier = async (table: string, id: string, change: Ligne): Promise<void> => {
  const [o] = b.base.lireDirect<Ligne>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
  const copie = { ...o, ...change };
  await b.base.execute(`INSERT INTO ${table} (${Object.keys(copie).join(', ')}) VALUES (${Object.keys(copie).map(() => '?').join(', ')})`, Object.values(copie));
};
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  await copier('occupation', OCCUPATION_LAITUE, { id: '0192f0c1-1212-7000-8000-000000001571', emplacement_id: P1 });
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
const porte = (): PorteDonnees => creerPorte(b.base, { utilisateurId: UTILISATEUR as Id<'Utilisateur'>, fermeId: FERME as Id<'Ferme'>, maintenant: () => new Date(`${JOUR}T08:00:00Z`) });
const plan = (): Promise<Plan> => chargerPlan(porte(), FERME, { saison: S2027, aujourdhui: JOUR });
const arrachages = () => b.base.lireDirect<{ date: string; emplacement_ids: string; remplace_sorte: string | null }>(`SELECT date, emplacement_ids, remplace_sorte FROM evenement WHERE type = 'realise' AND json_extract(detail, '$.etape') = 'arrachage' ORDER BY rowid`);
const items = async () => culturesFinies((await plan()).lignes).map((c) => ({ serieId: c.serieId, libelle: c.libelle, planches: c.planches, date: c.fin }));
const attendre = async (vrai: () => boolean, quoi: string): Promise<void> => {
  for (let k = 0; k < 200 && !vrai(); k++) {
    await act(async () => {
      await new Promise((f) => setTimeout(f, 10));
    });
  }
  expect(vrai(), quoi).toBe(true);
};
const ouvrir = async (): Promise<void> => {
  await act(async () => {
    racine.render(<EcranPlan porte={porte()} fermeId={FERME} aujourdhui={() => JOUR} />);
    await Promise.resolve();
  });
};
const q = (sel: string) => conteneur.querySelector<HTMLElement>(sel);
const bouton = (t: string | RegExp) => [...conteneur.querySelectorAll('button')].find((x) => (typeof t === 'string' ? x.textContent.trim() === t : t.test(x.textContent)));
const toucher = (e: HTMLElement | null | undefined): void => {
  if (e == null) throw new Error('rien à toucher');
  act(() => {
    e.click();
  });
};

describe('T157 : cultures finies, arrachage pas noté', () => {
  it('une ligne par série et par zone, ses planches, sa fin prévue ; arrachée, à venir ou suivie d’une autre : absente', async () => {
    const finies = culturesFinies((await plan()).lignes);
    expect(finies).toHaveLength(1);
    expect(finies[0]).toMatchObject({ serieId: SERIE_LAITUE, du: '2027-04-05', fin: '2027-06-07', zone: 'Tunnel 2' });
    expect(finies[0]?.planches.map((p) => p.code).sort()).toEqual(['T2-P01', 'T2-P02']);
    await arracherPlanche(porte(), FERME, JOUR, { serieId: SERIE_LAITUE, plancheId: P1, code: 'T2-P01', libelle: 'Batavia' });
    expect(culturesFinies((await plan()).lignes)[0]?.planches.map((p) => p.code)).toEqual(['T2-P02']);
    expect(culturesFinies((await chargerPlan(porte(), FERME, { saison: S2027, aujourdhui: '2027-06-01' })).lignes)).toEqual([]);
  });

  it('un enregistrement : chaque arrachage à sa date ; annulé en entier ; annuler deux fois ne change rien', async () => {
    const note = await arracherEnsemble(porte(), FERME, JOUR, await items());
    expect(note.notes).toBe(1);
    expect(arrachages().map((a) => [a.date, (JSON.parse(a.emplacement_ids) as string[]).sort(), a.remplace_sorte])).toEqual([['2027-06-07', [P1, P2].sort(), null]]);
    expect(culturesFinies((await plan()).lignes)).toEqual([]);
    await note.annuler();
    await note.annuler();
    expect(arrachages()).toHaveLength(2);
    expect(culturesFinies((await plan()).lignes)).toHaveLength(1);
  });

  it('déjà noté ailleurs entre-temps, en tout ou partie : jamais deux fois la même planche', async () => {
    const liste = await items();
    await arracherPlanche(porte(), FERME, JOUR, { serieId: SERIE_LAITUE, plancheId: P1, code: 'T2-P01', libelle: 'Batavia' });
    const note = await arracherEnsemble(porte(), FERME, JOUR, liste);
    expect(note.notes).toBe(1);
    expect(arrachages().map((a) => JSON.parse(a.emplacement_ids) as string[])).toEqual([[P1], [P2]]);
    const encore = await arracherEnsemble(porte(), FERME, JOUR, liste);
    expect([encore.notes, arrachages().length]).toEqual([0, 2]);
    await note.annuler();
    expect(culturesFinies((await plan()).lignes)[0]?.planches.map((p) => p.id), 'l’arrachage de l’autre reste').toEqual([P2]);
  });

  it('un arrachage du lot corrigé avant « Annuler » : annulé aussi', async () => {
    const note = await arracherEnsemble(porte(), FERME, JOUR, await items());
    const id = b.base.lireDirect<{ id: string }>(`SELECT id FROM evenement WHERE type = 'realise' AND date = '2027-06-07'`)[0]?.id ?? '';
    const { daterArrachage } = await import('./arrachage-serie.ts');
    expect(await daterArrachage(porte(), FERME, JOUR, id, '2027-06-10')).toBe(true);
    await note.annuler();
    expect(culturesFinies((await plan()).lignes)).toHaveLength(1);
  });

  it('900 séries : tout part, par envois que le serveur accepte (500 lignes au plus), et tout s’annule', async () => {
    await b.base.writeTransaction(async (tx) => {
      const [s] = b.base.lireDirect<Ligne>('SELECT * FROM serie WHERE id = ?', [SERIE_LAITUE]);
      for (let k = 0; k < 900; k++) {
        const c = { ...s, id: `0192f0c1-1212-7000-9000-${String(k).padStart(12, '0')}` };
        await tx.execute(`INSERT INTO serie (${Object.keys(c).join(', ')}) VALUES (${Object.keys(c).map(() => '?').join(', ')})`, Object.values(c));
      }
    });
    b.remiseAZero();
    const liste = Array.from({ length: 900 }, (_, k) => ({ serieId: `0192f0c1-1212-7000-9000-${String(k).padStart(12, '0')}`, libelle: 'Batavia', planches: [{ id: P3, code: 'T2-P03' }], date: '2027-06-07' }));
    const note = await arracherEnsemble(porte(), FERME, JOUR, liste);
    expect([note.notes, arrachages().length]).toEqual([900, 900]);
    await note.annuler();
    expect(arrachages().filter((a) => a.remplace_sorte === 'annulation')).toHaveLength(900);
  }, 60_000);
});

/** Relecture critique, B1 : seule une culture notée en place est cochée d'avance. */
const planter = (): Promise<unknown> => porte().saisirEvenement({ type: 'realise', date: '2027-04-05' as never, source: 'tap', culture: { sorte: 'serie', serieId: SERIE_LAITUE as Id<'Serie'> }, emplacementIds: [P1, P2] as never, note: null, photos: [], remplaceEvenement: null, detail: { etape: 'plantation', quantiteReelle: null } });

describe('T157 : l’écran', () => {
  it('la ligne en tête, la liste tout cochée, une date changée, un seul tap, puis « Annuler »', async () => {
    await planter();
    await ouvrir();
    await attendre(() => q('[data-testid="cultures-finies"]') !== null, 'ligne en tête');
    expect(q('[data-testid="cultures-finies"]')?.textContent.replace(/\s+/g, ' ')).toContain('1 culture finie, arrachage pas noté');
    expect(conteneur.querySelectorAll('[data-testid="cultures-finies"]')).toHaveLength(1);
    toucher(q('[data-testid="cultures-finies"]'));
    await attendre(() => q('[data-testid="culture-finie"]') !== null, 'liste');
    const cases = () => [...conteneur.querySelectorAll<HTMLInputElement>('[data-testid="culture-finie"] input[type="checkbox"]')];
    expect(cases().map((c) => c.checked)).toEqual([true]);
    expect(q('[data-testid="culture-finie"]')?.textContent).toContain('T2-P01, T2-P02');

    toucher(cases()[0]);
    expect(bouton(/^Noter/)?.disabled, 'rien de coché').toBe(true);
    toucher(cases()[0]);
    toucher(q('[data-testid="culture-finie"] [data-testid="date-arrachage"]'));
    const date = q('[data-testid="culture-finie"] input[type="date"]') as HTMLInputElement | null;
    expect([date?.value, date?.min, date?.max]).toEqual(['2027-06-07', '2027-04-05', JOUR]);
    act(() => {
      if (date === null) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(date, '2027-06-12');
      date.dispatchEvent(new Event('input', { bubbles: true }));
      date.dispatchEvent(new Event('change', { bubbles: true }));
    });
    toucher(bouton('Noter 1 arrachage'));
    await attendre(() => q('[data-testid="saisie-annulable"]') !== null, 'bandeau');
    expect(arrachages().map((a) => a.date)).toEqual(['2027-06-12']);
    await attendre(() => q('[data-testid="cultures-finies"]') === null, 'plus rien à noter');
    toucher(bouton('Annuler'));
    await attendre(() => q('[data-testid="cultures-finies"]') !== null, 'tout est revenu');
  }, 30_000);

  it('la marque ne se montre que sur la dernière culture de la planche ; le détail le dit toujours', async () => {
    await copier('serie', SERIE_LAITUE, { id: SUITE });
    // Une demi-planche chacune : la suite ne prouve pas le départ de la première.
    b.base.recevoir('UPDATE occupation SET longueur_m = 10 WHERE id = ?', [OCCUPATION_LAITUE]);
    await copier('occupation', OCCUPATION_LAITUE, { id: '0192f0c1-1212-7000-8000-000000001572', serie_id: SUITE, prevu_du: '2027-05-01', prevu_au: '2027-06-15' });
    await ouvrir();
    await attendre(() => q('[data-testid="cultures-finies"]') !== null, 'journal lu');
    const barres = [...conteneur.querySelectorAll<HTMLElement>(`[data-testid="ligne-plan"][data-id="${P2}"] [data-testid="barre"]`)];
    expect(barres.map((x) => [x.dataset.occupation, x.dataset.aVerifier])).toEqual([[OCCUPATION_LAITUE, undefined], ['0192f0c1-1212-7000-8000-000000001572', 'oui']]);
    toucher(barres[0]);
    expect(q('.plan-detail')?.textContent).toContain('peut-être encore occupée');
  }, 30_000);
});
