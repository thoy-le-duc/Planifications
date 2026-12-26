// @vitest-environment happy-dom
/**
 * T11h — suites de T11g : l'instantané de « Planches » est vraiment en lecture seule.
 *   B1  base arrivée mais plan pas encore relu : pas de bouton « Modifier la série » ;
 *   B2  détail ouvert sur l'instantané, puis plan relu : le détail reste et suit le plan relu (T160) ; fermé
 *       si la culture n'y est plus ;
 *   B3  saisons lues avant le plan : le sélecteur montre la saison de l'instantané.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { creerPorte, SCHEMA_LOCAL, type PorteDonnees } from '@planif/sync';
import type { Id } from '@planif/core';
import { creerBaseMemoire, type BaseMemoire } from '../../../../../packages/sync/src/test/base-memoire.ts';
import { remplirJeuT07, type JeuT07 } from '../../../../../packages/sync/src/test/jeu-t07.ts';
import { CLE_SESSION } from '../../connexion/session.ts';
import { cleMontree } from '../../donnees/ferme-memorisee.ts';
import { EcranPlan } from './EcranPlan.tsx';
import { type StockageInstantane } from './instantane.ts';

const AUJOURDHUI = '2026-09-30';
const AUTRE_JOUR = '2024-06-15';

let base: BaseMemoire;
let porte: PorteDonnees;
let jeu: JeuT07;

beforeAll(async () => {
  base = creerBaseMemoire(SCHEMA_LOCAL);
  jeu = await remplirJeuT07(base);
  porte = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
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

const attendre = (ms: number) =>
  new Promise<void>((r) => {
    setTimeout(r, ms);
  });

async function laisserFinir(tours = 10): Promise<void> {
  for (let k = 0; k < tours; k++) {
    await act(async () => {
      await attendre(0);
    });
  }
}

const q = (sel: string): HTMLElement | null => conteneur.querySelector<HTMLElement>(sel);
const bouton = (texte: string): HTMLButtonElement | undefined => [...conteneur.querySelectorAll('button')].find((b) => b.textContent.includes(texte));

function stockage(connecte: string): StockageInstantane & { readonly valeurs: Map<string, string> } {
  const valeurs = new Map<string, string>();
  valeurs.set(CLE_SESSION, JSON.stringify({ utilisateurId: connecte, email: 'x@ferme.fr', jetonAcces: 'aaa.bbb.ccc', jetonRenouvellement: 'r'.repeat(43) }));
  return {
    valeurs,
    getItem: (c) => valeurs.get(c) ?? null,
    setItem: (c, v) => {
      valeurs.set(c, v);
    },
    removeItem: (c) => {
      valeurs.delete(c);
    },
  };
}

/** Rend l'écran sur la base, attend le plan complet puis l'instantané gardé. */
async function garderUnInstantane(s: StockageInstantane): Promise<void> {
  await act(async () => {
    racine.render(<EcranPlan porte={porte} fermeId={jeu.principale.fermeId} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => AUJOURDHUI} />);
    await Promise.resolve();
  });
  for (let k = 0; k < 400 && (q('[data-testid="barre"]') === null || conteneur.textContent.includes('Lecture des autres planches')); k++) await laisserFinir(1);
  expect(q('[data-testid="barre"]'), 'barres dessinées').not.toBeNull();
  await act(async () => {
    await attendre(1_200);
  });
}


/** Instantané gardé, puis lancement suivant : base pas encore ouverte, instantané dessiné. */
async function relancerSurInstantane(jour: string): Promise<StockageInstantane> {
  const s = stockage(jeu.utilisateurId);
  await garderUnInstantane(s);
  act(() => {
    racine.unmount();
  });
  s.valeurs.set(cleMontree(jeu.utilisateurId), jeu.principale.fermeId);
  racine = createRoot(conteneur);
  act(() => {
    racine.render(<EcranPlan porte={null} fermeId={null} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => jour} />);
  });
  expect(q('[data-testid="barre"]'), 'instantané dessiné').not.toBeNull();
  return s;
}

const ouvrirPremiereBarre = (): void => {
  act(() => {
    q('[data-testid="barre"]')?.click();
  });
  expect(q('.plan-detail'), 'détail ouvert').not.toBeNull();
};

describe('T11h — instantané de Planches en lecture seule', () => {
  it('B1 : base arrivée mais plan pas relu : pas de « Modifier la série »', async () => {
    const s = await relancerSurInstantane(AUJOURDHUI);
    ouvrirPremiereBarre();
    // act synchrone : la base est là, mais aucune lecture n'a encore eu le temps de finir.
    act(() => {
      racine.render(<EcranPlan porte={porte} fermeId={jeu.principale.fermeId} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => AUJOURDHUI} />);
    });
    expect(conteneur.textContent, 'toujours sur l’instantané').toContain('Lecture des autres planches');
    expect(q('.plan-detail')).not.toBeNull();
    expect(bouton('Modifier la série')).toBeUndefined();
  }, 60_000);

  /** La base s'ouvre, par une porte neuve (rien en cache), et le plan relu remplace l'instantané. */
  async function relire(s: StockageInstantane): Promise<void> {
    const neuve = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
    await act(async () => {
      racine.render(<EcranPlan porte={neuve} fermeId={jeu.principale.fermeId} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => AUJOURDHUI} />);
      await Promise.resolve();
    });
    for (let k = 0; k < 400 && conteneur.textContent.includes('Lecture des autres planches'); k++) await laisserFinir(1);
    expect(conteneur.textContent).not.toContain('Lecture des autres planches');
  }
  const ECRITURES = ['Modifier la série', 'Corriger', 'Arracher', 'Supprimer cette plantation'];
  interface LigneOccupation {
    readonly reel_du: string | null;
    readonly reel_au: string | null;
    readonly supprime_le: string | null;
  }

  // T160 : la feuille se fermait seule sous le doigt ; règle 2 de T11h, « se ferme (ou se met à jour) ».
  it('B2 : détail ouvert sur l’instantané, puis plan relu : il reste ouvert, à jour, même bouton « Fermer » et même focus ; les boutons qui écrivent paraissent', async () => {
    const s = await relancerSurInstantane(AUJOURDHUI);
    const barre = q('[data-testid="barre"]');
    const id = barre?.dataset.occupation ?? '';
    ouvrirPremiereBarre();
    const feuille = q('.plan-detail');
    const fermer = bouton('Fermer');
    expect(document.activeElement).toBe(fermer);
    for (const b of ECRITURES) expect(bouton(b), `instantané : ${b}`).toBeUndefined();
    const places = [...(feuille?.querySelectorAll('.plan-modifier') ?? [])].map((x) => x.textContent);
    expect(places, 'leur place est gardée').toContain('Modifier la série');
    const avant = feuille?.querySelector('dl')?.textContent;

    const [o] = base.lireDirect<LigneOccupation>('SELECT reel_du, reel_au, supprime_le FROM occupation WHERE id = ?', [id]);
    base.recevoir(`UPDATE occupation SET reel_du = '2026-01-07', reel_au = '2026-11-19' WHERE id = ?`, [id]);
    try {
      await relire(s);
      expect(q('.plan-detail'), 'la même feuille').toBe(feuille);
      expect(feuille?.querySelector('dl')?.textContent).not.toBe(avant);
      expect(feuille?.querySelector('dl')?.textContent).toContain('19');
      expect(bouton('Fermer'), 'le même bouton').toBe(fermer);
      expect(document.activeElement, 'le focus n’a pas bougé').toBe(fermer);
      expect(bouton('Modifier la série')).toBeDefined();
      const boutons = () => [...(feuille?.querySelectorAll('.plan-modifier') ?? [])];
      const deja = boutons().slice(0, places.length);
      expect(deja.map((x) => x.textContent), 'aux mêmes places').toEqual(places);
      // T174 : l'arrachage de la série se lit après l'ouverture, plus ou moins tard selon la charge : on attend qu'il soit là.
      for (let k = 0; k < 2_000 && bouton('Annuler l’arrachage') === undefined; k++) await laisserFinir(1);
      expect(boutons().map((x) => x.textContent), 'le nouveau en dernier, les autres dans le même ordre').toEqual([...places, 'Annuler l’arrachage']);
      expect(boutons().slice(0, places.length).every((x, k) => x === deja[k]), 'les mêmes boutons, pas recréés').toBe(true);
      expect(bouton('Annuler l’arrachage')?.closest('.plan-actions'), 'au-dessus d’eux dans la feuille, posée en bas (plan.css)').not.toBeNull();
      expect(document.activeElement, 'le focus n’a toujours pas bougé').toBe(fermer);
      expect(feuille?.querySelectorAll('.plan-modifier[aria-hidden]').length).toBe(0);
    } finally {
      base.recevoir('UPDATE occupation SET reel_du = ?, reel_au = ? WHERE id = ?', [o?.reel_du ?? null, o?.reel_au ?? null, id]);
    }
  }, 60_000);

  it('B2 : une planche que le début du plan ne relit pas encore : le détail attend le plan complet, sans bouton qui écrit', async () => {
    const s = await relancerSurInstantane(AUJOURDHUI);
    const barre = [...conteneur.querySelectorAll<HTMLElement>('[data-testid="barre"]')].at(-1);
    const id = barre?.dataset.occupation ?? '';
    act(() => {
      barre?.click();
    });
    const feuille = q('.plan-detail');
    expect(feuille).not.toBeNull();
    // La lecture de toute la ferme attend ; celle du début, non.
    let lacher = (): void => undefined;
    const toute = new Promise<void>((fini) => (lacher = fini));
    const p = creerPorte(base, { utilisateurId: jeu.utilisateurId as Id<'Utilisateur'>, fermeId: jeu.principale.fermeId as Id<'Ferme'> });
    const retenue: PorteDonnees = { ...p, lire: (sql, x) => (sql.includes('FROM occupation WHERE ferme_id') ? toute.then(() => p.lire(sql, x)) : p.lire(sql, x)) };
    await act(async () => {
      racine.render(<EcranPlan porte={retenue} fermeId={jeu.principale.fermeId} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => AUJOURDHUI} />);
      await Promise.resolve();
    });
    for (let k = 0; k < 200 && bouton('Nouvelle série')?.disabled === true; k++) await laisserFinir(1);
    expect(bouton('Nouvelle série')?.disabled, 'début relu').toBe(false);
    expect(q(`[data-occupation="${id}"]`), 'pas dans le début du plan').toBeNull();
    expect(q('.plan-detail')).toBe(feuille);
    for (const b of ECRITURES) expect(bouton(b), b).toBeUndefined();
    lacher();
    for (let k = 0; k < 400 && conteneur.textContent.includes('Lecture des autres planches'); k++) await laisserFinir(1);
    expect(q('.plan-detail')).toBe(feuille);
    expect(bouton('Modifier la série')).toBeDefined();
  }, 60_000);

  it('B2 : la culture n’est plus dans le plan relu : le détail se ferme', async () => {
    const s = await relancerSurInstantane(AUJOURDHUI);
    const id = q('[data-testid="barre"]')?.dataset.occupation ?? '';
    ouvrirPremiereBarre();
    base.recevoir(`UPDATE occupation SET supprime_le = '2026-09-30T06:00:00.000Z' WHERE id = ?`, [id]);
    try {
      await relire(s);
      expect(q(`[data-occupation="${id}"]`)).toBeNull();
      expect(q('.plan-detail'), 'détail d’une culture disparue').toBeNull();
      expect(document.activeElement, 'le focus revient au plan').not.toBe(document.body);
      expect(q('.plan-annonce')?.textContent).toMatch(/n’est plus au plan/);
    } finally {
      base.recevoir('UPDATE occupation SET supprime_le = NULL WHERE id = ?', [id]);
    }
  }, 60_000);

  it.each([false, true])('B2 : les conflits d’une planche, ouverts sur l’instantané, restent ; plus aucun conflit (%s) : la feuille se ferme', async (disparait) => {
    const s = await relancerSurInstantane(AUJOURDHUI);
    const etiquette = q('[data-testid="etiquette-conflit"]');
    const ligne = etiquette?.closest<HTMLElement>('[data-testid="ligne-plan"]')?.dataset.id ?? '';
    act(() => {
      etiquette?.click();
    });
    const feuille = q('.plan-detail');
    expect(feuille, 'conflits ouverts').not.toBeNull();
    if (disparait) base.recevoir(`UPDATE occupation SET supprime_le = '2026-09-30T06:00:00.000Z' WHERE emplacement_id = ? AND supprime_le IS NULL`, [ligne]);
    try {
      await relire(s);
      if (disparait) expect(q('.plan-detail')).toBeNull();
      else expect(q('.plan-detail')).toBe(feuille);
    } finally {
      if (disparait) base.recevoir(`UPDATE occupation SET supprime_le = NULL WHERE emplacement_id = ? AND supprime_le = '2026-09-30T06:00:00.000Z'`, [ligne]);
    }
  }, 60_000);

  /** Relecture due à une ligne arrivée par la synchro, écran ouvert sur le plan complet. */
  async function attendre(vrai: () => boolean, quoi: string): Promise<void> {
    for (let k = 0; k < 400 && !vrai(); k++) await laisserFinir(1);
    expect(vrai(), quoi).toBe(true);
  }
  const dit = () => q('.plan-detail [role="status"]')?.textContent ?? '';

  it('T160 : culture supprimée par une synchro, plan complet déjà là : le détail reste ouvert, dit qu’elle n’y est plus, sans bouton qui écrit ; « Fermer » rend le focus à sa planche', async () => {
    await relire(await relancerSurInstantane(AUJOURDHUI));
    const barre = q('[data-testid="barre"]');
    const id = barre?.dataset.occupation ?? '';
    const planche = barre?.closest<HTMLElement>('[data-testid="ligne-plan"]');
    ouvrirPremiereBarre();
    const feuille = q('.plan-detail');
    const culture = feuille?.querySelector('.plan-detail-culture')?.textContent;
    const zone = q('.plan-detail [role="status"]');
    expect(zone).not.toBeNull();
    expect(bouton('Modifier la série')).toBeDefined();
    expect(dit()).toBe('');
    base.recevoir(`UPDATE occupation SET supprime_le = '2026-09-30T06:00:00.000Z' WHERE id = ?`, [id]);
    try {
      await attendre(() => dit() !== '', 'la phrase en tête');
      expect(dit()).toBe('Cette culture n’est plus au plan : supprimée ou déplacée ailleurs.');
      expect(q('.plan-detail'), 'la même feuille').toBe(feuille);
      expect(q('.plan-detail [role="status"]'), 'la zone lue était là avant : le lecteur d’écran l’annonce').toBe(zone);
      expect(feuille?.querySelector('.plan-detail-culture')?.textContent, 'toujours lisible').toBe(culture);
      expect(document.activeElement).toBe(bouton('Fermer'));
      for (const b of ECRITURES) expect(bouton(b), b).toBeUndefined();
      act(() => {
        bouton('Fermer')?.click();
      });
      expect(q('.plan-detail')).toBeNull();
      expect(document.activeElement?.closest<HTMLElement>('[data-testid="ligne-plan"]')?.dataset.id).toBe(planche?.dataset.id);
    } finally {
      base.recevoir('UPDATE occupation SET supprime_le = NULL WHERE id = ?', [id]);
    }
  }, 60_000);

  it('T160 : culture déplacée sur une autre planche : le détail la suit, même feuille, même focus', async () => {
    await relire(await relancerSurInstantane(AUJOURDHUI));
    const barre = q('[data-testid="barre"]');
    const id = barre?.dataset.occupation ?? '';
    const ancienne = barre?.closest<HTMLElement>('[data-testid="ligne-plan"]')?.dataset.id ?? '';
    ouvrirPremiereBarre();
    const feuille = q('.plan-detail');
    const [autre] = base.lireDirect<{ id: string; code: string }>(
      `SELECT id, code FROM emplacement WHERE ferme_id = ?1 AND id <> ?2 AND supprime_le IS NULL AND actif_au IS NULL AND sorte = (SELECT sorte FROM emplacement WHERE id = ?2) ORDER BY code DESC LIMIT 1`,
      [jeu.principale.fermeId, ancienne],
    );
    if (autre === undefined) throw new Error('aucune autre planche');
    base.recevoir('UPDATE occupation SET emplacement_id = ? WHERE id = ?', [autre.id, id]);
    try {
      await attendre(() => feuille?.querySelector('dd.plan-code')?.textContent === autre.code, 'la nouvelle planche');
      expect(q('.plan-detail')).toBe(feuille);
      expect(document.activeElement).toBe(bouton('Fermer'));
      expect(bouton('Modifier la série')).toBeDefined();
      expect(dit()).toBe('');
    } finally {
      base.recevoir('UPDATE occupation SET emplacement_id = ? WHERE id = ?', [ancienne, id]);
    }
  }, 60_000);

  it('B3 : saisons lues avant le plan : le sélecteur garde la saison de l’instantané', async () => {
    // Autre jour au lancement suivant : la saison par défaut lue n'est pas celle de l'instantané.
    const s = await relancerSurInstantane(AUTRE_JOUR);
    const select = conteneur.querySelector('select');
    const attendue = select?.value;
    expect(attendue, 'saison de l’instantané').toBeTruthy();
    // Chaque changement de l'écran : tant que l'instantané est dessiné, la saison montrée est la sienne.
    const vus: (string | undefined)[] = [];
    const veilleur = new MutationObserver(() => {
      if (conteneur.textContent.includes('Lecture des autres planches')) vus.push(conteneur.querySelector('select')?.value);
    });
    veilleur.observe(conteneur, { childList: true, subtree: true, attributes: true, characterData: true });
    await act(async () => {
      racine.render(<EcranPlan porte={porte} fermeId={jeu.principale.fermeId} utilisateurId={jeu.utilisateurId} stockage={s} aujourdhui={() => AUTRE_JOUR} />);
      await Promise.resolve();
    });
    for (let k = 0; k < 400 && conteneur.textContent.includes('Lecture des autres planches'); k++) await laisserFinir(1);
    veilleur.disconnect();
    // Sans correction, la lecture des saisons change le sélecteur ; avec, l'écran ne bouge pas : aucun changement vu est permis.
    expect(vus.every((v) => v === attendue), `saisons montrées ${JSON.stringify(vus)}`).toBe(true);
  }, 60_000);
});
