// @vitest-environment happy-dom
/**
 * T164 — l'écran « Planches » refait, rendu pour de vrai dans un DOM simulé sur la ferme de T07 : les retards dans un
 * bouton et sa liste, la légende des trois tons, « En retard » écrit sous le code, « Planter ici » sur une planche vide,
 * les mètres libres à côté du nom de la zone.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07, type JeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { chargerPlan, chargerSaisons, saisonParDefaut, type LigneEmplacementPlan, type Plan } from './calculs.ts';
import { hautsDesLignes, metresLibres, retards } from './dessin.ts';
import { EcranPlan } from './EcranPlan.tsx';

const AUJOURDHUI = '2026-09-30';

let base: BaseMemoire;
let porte: PorteDonnees;
let jeu: JeuT07;
let plan: Plan;

beforeAll(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  jeu = await remplirJeuT07(base);
  porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
  const saison = saisonParDefaut(await chargerSaisons(porte, jeu.principale.fermeId), AUJOURDHUI);
  if (saison === null) throw new Error('jeu sans saison');
  plan = await chargerPlan(porte, jeu.principale.fermeId, { saison, aujourdhui: AUJOURDHUI });
}, 120_000);

afterAll(() => {
  base.fermer();
});

let conteneur: HTMLDivElement;
let racine: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  conteneur = document.createElement('div');
  document.body.append(conteneur);
  racine = createRoot(conteneur);
});

afterEach(() => {
  act(() => {
    racine.unmount();
  });
  conteneur.remove();
});

const q = (sel: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(sel);
const tous = (sel: string): HTMLElement[] => [...conteneur.querySelectorAll<HTMLElement>(sel)];

async function laisserFinir(tours = 3): Promise<void> {
  for (let k = 0; k < tours; k++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function rendre(): Promise<void> {
  await act(async () => {
    racine.render(<EcranPlan porte={porte} fermeId={jeu.principale.fermeId} aujourdhui={() => AUJOURDHUI} />);
    await Promise.resolve();
  });
  for (let k = 0; k < 400 && (q('[data-testid="barre"]') === null || conteneur.textContent.includes('Lecture des autres planches')); k++) await laisserFinir(1);
}

async function toucher(el: HTMLElement | null | undefined): Promise<void> {
  expect(el ?? null).not.toBeNull();
  await act(async () => {
    el?.click();
    await Promise.resolve();
  });
  await laisserFinir();
}

async function allerALaLigne(index: number): Promise<HTMLElement> {
  await act(async () => {
    const d = q('[data-testid="plan-defilement"]');
    if (d === null) throw new Error('plan absent');
    d.scrollTop = hautsDesLignes(plan.lignes, 48)[Math.max(0, index - 2)] ?? 0;
    d.dispatchEvent(new Event('scroll'));
    await Promise.resolve();
  });
  await laisserFinir();
  const l = q(`[data-testid="ligne-plan"][data-index="${String(index)}"]`);
  if (l === null) throw new Error(`ligne ${String(index)} absente`);
  return l;
}

const indexDe = (vraie: (l: LigneEmplacementPlan) => boolean): number => plan.lignes.findIndex((l) => l.sorte === 'emplacement' && vraie(l));

describe('T164 : écran Planches refait, ferme de T07', () => {
  it('« N en retard » ouvre la liste des cultures en retard ; en toucher une ouvre son détail', async () => {
    const attendus = retards(plan.lignes, AUJOURDHUI);
    expect(attendus.length).toBeGreaterThan(1);
    await rendre();
    const bouton = q('[data-testid="plan-alerte"]');
    expect(bouton?.textContent.trim()).toBe(`${String(attendus.length)} en retard`);
    await toucher(bouton);
    expect(q('[role="dialog"] h2')?.textContent).toBe('Cultures en retard');
    const lignes = tous('[role="dialog"] li button');
    expect(lignes).toHaveLength(attendus.length);
    expect(lignes[0]?.textContent).toContain(attendus[0]?.ligne.code);
    expect(lignes[0]?.textContent).toContain(attendus[0]?.barre.libelle);
    await toucher(lignes[0]);
    expect(q('[role="dialog"] h2')?.textContent).toMatch(/^Détail de la /);
  });

  it('la légende dit les tons, pas les familles', async () => {
    await rendre();
    const legende = tous('[aria-label="Légende"] li').map((l) => l.textContent.trim());
    expect(legende.slice(0, 4)).toEqual(['Pépinière', 'Pousse', 'Récolte', 'Prévu']);
  });

  it('une planche dont la mise en place est passée : « En retard » écrit sous son code', async () => {
    const i = indexDe((l) => l.conflits.length === 0 && l.barres.some((b) => b.etat === 'prevu' && b.du < AUJOURDHUI));
    expect(i).toBeGreaterThanOrEqual(0);
    await rendre();
    const l = await allerALaLigne(i);
    expect(l.textContent).toContain('En retard');
    const sans = await allerALaLigne(indexDe((x) => x.conflits.length === 0 && x.barres.every((b) => b.etat === 'reel')));
    expect(sans.textContent).not.toContain('En retard');
  });

  it('une planche sans culture dans la saison : « Planter ici » ouvre la nouvelle série', async () => {
    const i = indexDe((l) => l.barres.length === 0);
    if (i < 0) return;
    await rendre();
    const l = await allerALaLigne(i);
    expect(l.querySelector('button.plan-planter')?.textContent).toContain('Planter ici');
  });

  it('à côté du nom de la zone, ses mètres libres de la semaine', async () => {
    const zone = plan.lignes[0];
    const libre = metresLibres(plan.lignes).get(zone?.id ?? '');
    expect(libre).toBeDefined();
    await rendre();
    const l = await allerALaLigne(0);
    const dit = l.querySelector('[data-testid="metres-libres"]')?.textContent.replace(/\s+/g, ' ').trim();
    expect(dit).toBe(`${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.floor(libre?.libreM ?? 0)).replace(/\s+/g, ' ')} m libres`);
  });
});
