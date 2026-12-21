// @vitest-environment happy-dom
/**
 * Tests d'acceptation T113 (règle 2) : les commandes de la vue 3D se rangent en une barre fine (Lecture/Pause,
 * curseur de semaine avec son libellé, bouton « Plus ») et un tiroir (tout le reste). Aucune commande d'avant
 * n'est perdue. Composant `Commandes3d.tsx` (export `Commandes3d`), présentation seule : la vue lui donne l'état
 * et les actions. Le tiroir est toujours dans le DOM ; au téléphone la feuille de style le masque tant qu'il est
 * fermé (`data-ouvert="non"`), sur ordinateur il se déploie dans la barre.
 *
 * Contrat :
 *   barre   `barre-3d`   : `lecture-3d`, `curseur-semaine`, `semaine-3d`, `plus-3d` (aria-expanded, aria-controls = id du tiroir) ;
 *   tiroir  `tiroir-3d`  : `soleil-maintenant`, `curseur-heure`, `heure-3d`, `vitesse-3d`, `prevu-seul-3d`,
 *                          `vue-ensemble-3d`, `filtres-bouton-3d`, `qualite-3d`, `modifier-plan` (si `peutModifier`),
 *                          et les `enfantsTiroir` (la liste « À placer »).
 * « Plus » ouvre et ferme le tiroir (`data-ouvert` « oui » / « non »).
 */
import { act, createElement, type ComponentType, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

interface Proprietes {
  readonly libelleSemaine: string;
  readonly semaine: number;
  readonly nbSemaines: number;
  readonly surSemaine: (n: number) => void;
  readonly enLecture: boolean;
  readonly surLecture: () => void;
  readonly soleil: { readonly mode: 'maintenant' | 'manuel'; readonly quarts: number; readonly quartsMax: number; readonly libelle: string; readonly surMaintenant: () => void; readonly surHeure: (q: number) => void };
  readonly vitesse: number;
  readonly vitesses: readonly number[];
  readonly surVitesse: (v: number) => void;
  readonly prevuSeul: boolean;
  readonly surPrevuSeul: (b: boolean) => void;
  readonly surVueEnsemble: () => void;
  readonly filtresOuverts: boolean;
  readonly idPanneau: string;
  readonly surFiltres: () => void;
  readonly peutModifier: boolean;
  readonly surModifierPlan: () => void;
  readonly qualite: { readonly reglage: string; readonly libelleAuto: string; readonly surChoisir: (r: string) => void };
  readonly enfantsTiroir?: ReactElement;
  readonly replie?: boolean;
  readonly surDeplier?: () => void;
  readonly surReplier?: () => void;
}

let Commandes3d: ComponentType<Proprietes>;
beforeAll(async () => {
  const chemin = './Commandes3d.tsx';
  Commandes3d = ((await import(/* @vite-ignore */ chemin)) as { Commandes3d: ComponentType<Proprietes> }).Commandes3d;
});

const racines: Root[] = [];
afterEach(() => {
  for (const r of racines.splice(0)) act(() => { r.unmount(); });
  document.body.innerHTML = '';
});

function monter(surcharge: Partial<Proprietes> = {}) {
  const actions = { surSemaine: vi.fn(), surLecture: vi.fn(), surMaintenant: vi.fn(), surHeure: vi.fn(), surVitesse: vi.fn(), surPrevuSeul: vi.fn(), surVueEnsemble: vi.fn(), surFiltres: vi.fn(), surModifierPlan: vi.fn(), surQualite: vi.fn() };
  const props: Proprietes = {
    libelleSemaine: 'S51',
    semaine: 10,
    nbSemaines: 52,
    surSemaine: actions.surSemaine,
    enLecture: false,
    surLecture: actions.surLecture,
    soleil: { mode: 'maintenant', quarts: 64, quartsMax: 96, libelle: '16 h 15', surMaintenant: actions.surMaintenant, surHeure: actions.surHeure },
    vitesse: 1,
    vitesses: [0.5, 1, 2, 4],
    surVitesse: actions.surVitesse,
    prevuSeul: false,
    surPrevuSeul: actions.surPrevuSeul,
    surVueEnsemble: actions.surVueEnsemble,
    filtresOuverts: false,
    idPanneau: 'panneau',
    surFiltres: actions.surFiltres,
    peutModifier: true,
    surModifierPlan: actions.surModifierPlan,
    qualite: { reglage: 'auto', libelleAuto: 'Auto (Champ)', surChoisir: actions.surQualite },
    enfantsTiroir: createElement('p', { 'data-testid': 'a-placer-test' }, 'À placer (2)'),
    ...surcharge,
  };
  const div = document.createElement('div');
  document.body.append(div);
  const racine = createRoot(div);
  racines.push(racine);
  act(() => { racine.render(createElement(Commandes3d, props)); });
  const id = (t: string): HTMLElement | null => document.querySelector(`[data-testid="${t}"]`);
  return { actions, id };
}

const DANS_BARRE = ['lecture-3d', 'curseur-semaine', 'semaine-3d', 'plus-3d'];
const DANS_TIROIR = ['soleil-maintenant', 'curseur-heure', 'heure-3d', 'vitesse-3d', 'prevu-seul-3d', 'vue-ensemble-3d', 'filtres-bouton-3d', 'qualite-3d', 'modifier-plan', 'a-placer-test'];

describe('T113 : la barre et le tiroir', () => {
  it('la barre porte Lecture, le curseur de semaine avec son libellé et « Plus »', () => {
    const { id } = monter();
    const barre = id('barre-3d');
    expect(barre).not.toBeNull();
    for (const t of DANS_BARRE) expect(barre?.querySelector(`[data-testid="${t}"]`), t).not.toBeNull();
    expect(id('semaine-3d')?.textContent).toBe('S51');
    expect(id('lecture-3d')?.textContent).toContain('Lecture');
  });

  it('le tiroir porte toutes les autres commandes d’avant : aucune n’est perdue', () => {
    const { id } = monter();
    const tiroir = id('tiroir-3d');
    expect(tiroir).not.toBeNull();
    for (const t of DANS_TIROIR) expect(tiroir?.querySelector(`[data-testid="${t}"]`), t).not.toBeNull();
    expect(tiroir?.textContent).toContain('Vue d’ensemble');
    expect(tiroir?.textContent).toContain('Prévu seul');
    expect(tiroir?.textContent).toContain('Maintenant');
    expect(tiroir?.textContent).toContain('Modifier le plan');
    expect(tiroir?.textContent).toContain('Filtres');
  });

  it('chaque commande de la barre et du tiroir est exposée une seule fois', () => {
    const { id } = monter();
    for (const t of [...DANS_BARRE, ...DANS_TIROIR.filter((x) => x !== 'a-placer-test')]) expect(document.querySelectorAll(`[data-testid="${t}"]`).length, t).toBe(1);
    expect(id('barre-3d')?.contains(id('tiroir-3d'))).toBe(true);
  });

  it('« Plus » ouvre et ferme le tiroir, et dit ce qu’il commande', () => {
    const { id } = monter();
    const plus = id('plus-3d');
    expect(id('tiroir-3d')?.getAttribute('data-ouvert')).toBe('non');
    expect(plus?.getAttribute('aria-expanded')).toBe('false');
    expect(plus?.getAttribute('aria-controls')).toBe(id('tiroir-3d')?.id);
    act(() => { plus?.click(); });
    expect(id('tiroir-3d')?.getAttribute('data-ouvert')).toBe('oui');
    expect(plus?.getAttribute('aria-expanded')).toBe('true');
    act(() => { plus?.click(); });
    expect(id('tiroir-3d')?.getAttribute('data-ouvert')).toBe('non');
  });

  it('les commandes agissent : Lecture, Maintenant, Vue d’ensemble, Filtres, Modifier le plan', () => {
    const { id, actions } = monter();
    act(() => { id('lecture-3d')?.click(); });
    act(() => { id('soleil-maintenant')?.click(); });
    act(() => { id('vue-ensemble-3d')?.click(); });
    act(() => { id('filtres-bouton-3d')?.click(); });
    act(() => { id('modifier-plan')?.click(); });
    expect(actions.surLecture).toHaveBeenCalledTimes(1);
    expect(actions.surMaintenant).toHaveBeenCalledTimes(1);
    expect(actions.surVueEnsemble).toHaveBeenCalledTimes(1);
    expect(actions.surFiltres).toHaveBeenCalledTimes(1);
    expect(actions.surModifierPlan).toHaveBeenCalledTimes(1);
  });

  it('Pause remplace Lecture en lecture ; sans droit de modifier, pas de « Modifier le plan »', () => {
    const { id } = monter({ enLecture: true, peutModifier: false });
    expect(id('lecture-3d')?.textContent).toContain('Pause');
    expect(id('modifier-plan')).toBeNull();
  });

  it('Lecture est désactivée avec moins de deux semaines, le curseur de semaine reste net (min, max, valeur)', () => {
    const { id } = monter({ nbSemaines: 1, semaine: 0 });
    expect((id('lecture-3d') as HTMLButtonElement).disabled).toBe(true);
    const curseur = id('curseur-semaine') as HTMLInputElement;
    expect([curseur.min, curseur.max, curseur.value]).toEqual(['0', '0', '0']);
  });

  it('le libellé de l’heure et du curseur de semaine ne s’appellent plus « étiquette » (la bulle « Heure ne » de la capture)', () => {
    monter();
    expect(document.querySelector('.plan3d-etiquette')).toBeNull();
  });
});

describe('T117 : la ligne repliée', () => {
  it('par défaut (replie non donné), la barre est dépliée : une poignée « Replier » et pas de ligne repliée', () => {
    const { id } = monter();
    expect(id('barre-3d')?.getAttribute('data-replie')).toBe('non');
    expect(id('replier-3d')).not.toBeNull();
    expect(id('deplier-3d')).toBeNull();
  });

  it('repliée : une ligne fine (un seul bouton) avec la semaine affichée, qui déplie d’un tap', () => {
    const surDeplier = vi.fn();
    const { id } = monter({ replie: true, surDeplier });
    const ligne = id('deplier-3d');
    expect(ligne).not.toBeNull();
    expect(ligne?.tagName).toBe('BUTTON');
    expect(ligne?.textContent).toContain('S51');
    expect(ligne?.getAttribute('aria-expanded')).toBe('false');
    expect(ligne?.getAttribute('aria-label')).toContain('Déplier');
    expect(id('barre-3d')?.getAttribute('data-replie')).toBe('oui');
    expect(id('replier-3d')).toBeNull();
    act(() => { ligne?.click(); });
    expect(surDeplier).toHaveBeenCalledTimes(1);
  });

  it('dépliée, la poignée replie la barre ; les commandes d’avant y sont toutes (rien n’est perdu)', () => {
    const surReplier = vi.fn();
    const { id } = monter({ replie: false, surReplier });
    act(() => { id('replier-3d')?.click(); });
    expect(surReplier).toHaveBeenCalledTimes(1);
    for (const t of [...DANS_BARRE, ...DANS_TIROIR]) expect(document.querySelector(`[data-testid="${t}"]`), t).not.toBeNull();
  });

  it('la ligne repliée suit le libellé de la semaine', () => {
    const { id } = monter({ replie: true, libelleSemaine: 'S12' });
    expect(id('deplier-3d')?.textContent).toContain('S12');
  });
});
