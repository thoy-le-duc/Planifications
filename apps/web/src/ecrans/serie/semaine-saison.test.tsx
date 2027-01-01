// @vitest-environment happy-dom
/**
 * T190, suite (1er janvier 2027) — la semaine proposée d'office se range toujours dans la saison qui couvre
 * aujourd'hui, ou dans la saison affichée. La règle suit les dates des saisons, pas l'année civile.
 * Ferme du plan : saisons 2023, 2026 et 2027. Le 1er janvier 2027 est en 2026-W53 (lundi 28 décembre).
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EcranPlan } from '../plan/EcranPlan.tsx';
import { LARGEUR_ETIQUETTE_PX, LARGEUR_SEMAINE_PX } from '../plan/calculs.ts';
import { FormulaireSerie } from './FormulaireSerie.tsx';
import { DELAI_APPUI_LONG_MS } from './test/contrat.ts';
import { EMPLACEMENT, ESPECE, FERME, SAISON, VARIETE } from './test/ferme-serie.ts';
import { attendre, bouton, champ, creerBanc, dialogueOuEchec, liste, patienter, remplir, series, texte, toucher, valeurSemaine, type Banc } from './test/outils.ts';

let b: Banc;
let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  b = await creerBanc();
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
  vi.stubGlobal('ResizeObserver', undefined);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
  b.base.fermer();
  vi.unstubAllGlobals();
});

const retirerSaison = async (id: string): Promise<void> => {
  await b.base.execute('DELETE FROM saison WHERE id = ?', [id]);
};
const dater = async (id: string, debut: string, fin: string): Promise<void> => {
  await b.base.execute('UPDATE saison SET debut = ?, fin = ? WHERE id = ?', [debut, fin, id]);
};

async function ouvrir(jour: string, saisonId?: string): Promise<HTMLElement> {
  await act(async () => {
    racine.render(<FormulaireSerie porte={b.porte} fermeId={FERME} depart={{ sorte: 'creation', ...(saisonId === undefined ? {} : { saisonId }) }} aujourdhui={() => jour} surFermer={() => undefined} />);
    await Promise.resolve();
  });
  await attendre(() => document.querySelector('[data-testid="selecteur-semaine"]') !== null, 'formulaire ouvert');
  return dialogueOuEchec('Nouvelle série');
}

async function choisirBatavia(d: HTMLElement): Promise<void> {
  await remplir(champ('Culture', d), 'bat');
  const choix = () => d.querySelector<HTMLElement>(`[data-testid="choix-culture"][data-espece="${ESPECE.batavia}"][data-variete="${VARIETE.grenobloise}"]`);
  await attendre(() => choix() !== null, 'Batavia proposée');
  await toucher(choix() ?? d);
  await remplir(liste(/^Ajouter une planche/, d), EMPLACEMENT.t2p01);
  await attendre(() => d.querySelector('[data-testid="date-serie"]') !== null, 'dates calculées');
}

describe('T190 : semaine proposée quand la saison du jour commence après le lundi', () => {
  for (const jour of ['2027-01-01', '2027-01-03', '2027-01-04']) {
    it(`${jour}, saisons 2026 et 2027 : 2027-W01`, async () => {
      expect(valeurSemaine(await ouvrir(jour))).toBe('2027-W01');
    });
    it(`${jour}, saison 2027 affichée : 2027-W01`, async () => {
      expect(valeurSemaine(await ouvrir(jour, SAISON.s2027))).toBe('2027-W01');
    });
  }

  it('31 décembre 2026 : la semaine du jour, dans la saison 2026', async () => {
    expect(valeurSemaine(await ouvrir('2026-12-31'))).toBe('2026-W53');
  });

  it('1er janvier 2027, saison 2027 seule (ferme neuve) : la série s’enregistre, en 2027', async () => {
    await retirerSaison(SAISON.s2026);
    const d = await ouvrir('2027-01-01');
    expect(valeurSemaine(d)).toBe('2027-W01');
    await choisirBatavia(d);
    const avant = new Set(series(b).map((s) => String(s.id)));
    await toucher(bouton('Planifier la série', d));
    await attendre(() => series(b).length === avant.size + 1, 'série enregistrée');
    expect(series(b).find((s) => !avant.has(String(s.id)))?.saison_id).toBe(SAISON.s2027);
  });

  it('1er janvier 2029, un lundi : la semaine du jour', async () => {
    await dater(SAISON.s2026, '2028-01-01', '2028-12-31');
    await dater(SAISON.s2027, '2029-01-01', '2029-12-31');
    expect(valeurSemaine(await ouvrir('2029-01-01'))).toBe('2029-W01');
  });

  it('saison qui commence un mercredi 1er mars : la semaine suivante', async () => {
    await dater(SAISON.s2026, '2027-03-01', '2028-02-29');
    await dater(SAISON.s2027, '2028-03-01', '2029-02-28');
    expect(valeurSemaine(await ouvrir('2028-03-03'))).toBe('2028-W10');
  });

  it('saison affichée à venir qui commence un mardi : sa première semaine entière', async () => {
    await dater(SAISON.s2027, '2030-01-01', '2030-12-31');
    expect(valeurSemaine(await ouvrir('2029-06-15', SAISON.s2027))).toBe('2030-W02');
  });
});

describe('T190 : une semaine choisie à la main dit dans quelle saison la série ira', () => {
  const avis = (d: HTMLElement): string => texte(d.querySelector('[data-testid="saison-de-la-serie"]'));

  it('1er janvier 2027 : rien sur la semaine proposée ; la semaine précédente annonce la saison 2026', async () => {
    const d = await ouvrir('2027-01-01');
    await choisirBatavia(d);
    expect(d.querySelector('[data-testid="saison-de-la-serie"]')).toBeNull();
    await toucher(bouton('Semaine précédente', d));
    expect(valeurSemaine(d)).toBe('2026-W53');
    expect(avis(d)).toBe('Cette série ira dans la saison 2026.');
  });
});

describe('T190 : Planches le 1er janvier 2027, saison 2027 affichée', () => {
  async function rendre(): Promise<void> {
    await act(async () => {
      racine.render(<EcranPlan porte={b.porte} fermeId={FERME} aujourdhui={() => '2027-01-01'} />);
      await Promise.resolve();
    });
    await attendre(() => conteneur.querySelector(`[data-testid="ligne-plan"][data-id="${EMPLACEMENT.t2p01}"]`) !== null, 'plan affiché');
    await patienter(50);
  }
  const semaineOuverte = async (): Promise<string> => {
    await attendre(() => document.querySelector('[data-testid="selecteur-semaine"]') !== null, 'formulaire ouvert');
    return valeurSemaine(dialogueOuEchec('Nouvelle série'));
  };

  it('« Planter ici » sur une planche vide : 2027-W01', async () => {
    await rendre();
    await toucher(bouton(/^Planter ici, T2-P01$/, conteneur));
    expect(await semaineOuverte()).toBe('2027-W01');
  });

  it('appui long sur la colonne de la semaine en cours : 2027-W01', async () => {
    await rendre();
    const ligne = conteneur.querySelector<HTMLElement>(`[data-testid="ligne-plan"][data-id="${EMPLACEMENT.t2p01}"]`);
    const point = { bubbles: true, cancelable: true, clientX: LARGEUR_ETIQUETTE_PX + LARGEUR_SEMAINE_PX / 2, clientY: 20, pointerId: 1, isPrimary: true, button: 0 };
    await act(async () => {
      ligne?.dispatchEvent(new PointerEvent('pointerdown', point));
      await Promise.resolve();
    });
    await patienter(DELAI_APPUI_LONG_MS + 150);
    expect(await semaineOuverte()).toBe('2027-W01');
  });
});

/** « Planter ici » et « Planter à la suite » de la 3D passent la semaine montrée : même règle. */
describe('T190 : semaine montrée de la grille, ramenée dans sa saison', () => {
  const CHEMIN = './semaine-saison.ts';
  const ramener = async (semaine: string, debut: string): Promise<string> =>
    ((await import(/* @vite-ignore */ CHEMIN)) as { semaineDansLaSaison(s: string, d: string): string }).semaineDansLaSaison(semaine, debut);

  it('la semaine à cheval sur le début devient la première semaine entière ; les autres restent', async () => {
    expect(await ramener('2026-W53', '2027-01-01')).toBe('2027-W01');
    expect(await ramener('2027-W14', '2027-01-01')).toBe('2027-W14');
    expect(await ramener('2029-W01', '2029-01-01')).toBe('2029-W01');
    expect(await ramener('2028-W09', '2028-03-01')).toBe('2028-W10');
  });
});
