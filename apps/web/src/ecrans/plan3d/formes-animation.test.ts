/**
 * T130 (suite) — les formes de l'animation (tracteur, voiture, cube, halo et sa texture) se fabriquaient toutes d'un bloc au montage de la
 * pièce, dans la tâche qui la pose (ferme-240, CPU ×4 : 50,5 ms pour 50). Elles se préparent une par temps libre, puis se gardent.
 */
import { expect, it, vi } from 'vitest';

const fabriquees = vi.hoisted(() => ({ liste: [] as string[] }));
vi.mock('./formes-vehicules.ts', async (vrai) => {
  const m = await vrai<typeof import('./formes-vehicules.ts')>();
  const noter = <T>(nom: string, f: () => T) => (): T => {
    fabriquees.liste.push(nom);
    return f();
  };
  return { ...m, geometrieTracteur: noter('tracteur', m.geometrieTracteur), geometrieVoiture: noter('voiture', m.geometrieVoiture), geometrieHalo: noter('halo', m.geometrieHalo) };
});

async function charger() {
  vi.resetModules();
  fabriquees.liste.length = 0;
  return import('./formes-animation.ts');
}

function file() {
  const attente: (() => void)[] = [];
  const auRepos = (t: () => void) => {
    attente.push(t);
    return () => {
      const i = attente.indexOf(t);
      if (i >= 0) attente.splice(i, 1);
    };
  };
  return { attente, auRepos };
}

it('une forme au plus par temps libre ; la suite vient quand tout est prêt, et le montage ne refabrique rien', async () => {
  const m = await charger();
  const { attente, auRepos } = file();
  const suite = vi.fn();
  m.preparerFormes(auRepos, suite);
  expect(fabriquees.liste, 'rien tout de suite').toEqual([]);
  let tours = 0;
  while (attente.length > 0) {
    const avant = fabriquees.liste.length;
    attente.shift()?.();
    expect(fabriquees.liste.length - avant).toBeLessThanOrEqual(1);
    tours += 1;
  }
  expect(tours, 'un temps libre par forme au moins').toBeGreaterThanOrEqual(5);
  expect(suite).toHaveBeenCalledTimes(1);
  expect(m.formesPretes()).toBe(true);
  const formes = m.formesAnimation();
  expect(m.formesAnimation().formes.tracteur).toBe(formes.formes.tracteur);
  expect(fabriquees.liste).toEqual(['tracteur', 'voiture', 'halo']);
});

it('vue fermée en cours de route : la préparation s’arrête, sans suite', async () => {
  const m = await charger();
  const { attente, auRepos } = file();
  const suite = vi.fn();
  const arreter = m.preparerFormes(auRepos, suite);
  attente.shift()?.();
  arreter();
  expect(attente).toEqual([]);
  expect(suite).not.toHaveBeenCalled();
  expect(m.formesPretes()).toBe(false);
});
