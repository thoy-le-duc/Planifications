import { expect, test } from '@playwright/test';
import { TESTID_3D } from '../src/ecrans/plan3d/test/contrat.ts';
import { CLE_REGLAGE_QUALITE } from '../src/ecrans/plan3d/qualite-3d.ts';
import { arreterImages, BORNES_DEMO, demarrerImages, instrumenter3d, verifierGardeFous } from './fluidite-3d.ts';
import { suivreTemoin } from './temoin.ts';

// T153 : témoin de machine avant et après chaque essai, écrit dans le résumé du job.
suivreTemoin();

/**
 * T111 — la 3D de la démo montre des arbres, au téléphone (`pnpm e2e:demo`). La toile `toile-3d` porte `data-arbres` (instances
 * d'arbres dessinées) et `data-surfaces` (bassins et cours dessinés). Fluidité : garde-fous de BORNES_DEMO, dont les appels de
 * dessin ne montent que de 2 au plus avec les arbres et les surfaces.
 */
const DELAI_MS = 60_000;
test.skip(process.env.E2E_DEMO !== '1', 'ne tourne que sur la démo (pnpm e2e:demo)');
test.use({ launchOptions: { ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

test('T111 : arbres, bassin et cour visibles dans la 3D de la démo, sans régression de fluidité', async ({ page }) => {
  await instrumenter3d(page);
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await demarrerImages(page);
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
  const toile = page.getByTestId('toile-3d');
  await expect.poll(async () => Number(await toile.getAttribute('data-arbres')), { timeout: DELAI_MS }).toBeGreaterThanOrEqual(20);
  expect(Number(await toile.getAttribute('data-surfaces'))).toBeGreaterThanOrEqual(2);
  // Un glissé sur la toile pour mesurer des images dessinées.
  await demarrerImages(page);
  const boite = await toile.boundingBox();
  if (boite === null) throw new Error('toile sans boîte');
  await page.mouse.move(boite.x + boite.width / 3, boite.y + boite.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(boite.x + boite.width / 3 + i * 4, boite.y + boite.height / 2);
  await page.mouse.up();
  verifierGardeFous('démo 3D avec arbres, au téléphone', await arreterImages(page), BORNES_DEMO, 10);
});

/**
 * T137 — les images chères : à la première image qui se sert d'un programme graphique, three relit par défaut ses journaux de compilation
 * (`checkShaderErrors`). Chaque relecture attend la carte graphique au milieu de l'image (mesuré : 10 à 75 ms), et défait la préparation
 * sans blocage de T135. En ligne, rien ne les lit : aucune relecture, de l'ouverture jusqu'à l'animation en marche (`data-animation`), dernière pièce à se poser.
 */
test('T137 : aucune image n’attend les journaux de compilation des programmes graphiques', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __relectures: number; __programmes: number };
    w.__relectures = 0;
    w.__programmes = 0;
    const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const nom of ['getProgramInfoLog', 'getShaderInfoLog', 'linkProgram']) {
      const original = proto[nom];
      if (original === undefined) continue;
      proto[nom] = function (this: unknown, ...args: unknown[]): unknown {
        if (nom === 'linkProgram') w.__programmes += 1;
        else w.__relectures += 1;
        return original.apply(this, args);
      };
    }
  });
  await page.goto('/');
  await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
  await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
  await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
  await page.getByTestId(TESTID_3D.bouton).click();
  await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-animation', /active|figee/, { timeout: DELAI_MS });
  const releve = await page.evaluate(() => {
    const w = window as unknown as { __relectures: number; __programmes: number };
    return { programmes: w.__programmes, relectures: w.__relectures };
  });
  expect(releve.programmes, 'des programmes ont bien été compilés').toBeGreaterThan(0);
  expect(releve.relectures, 'journaux de compilation relus').toBe(0);
});

/**
 * T137 — le garde-fou de la relecture coupée : un shader cassé ne sort plus en erreur console en ligne. Chaque programme lié doit avoir
 * réussi son édition de liens, toutes les pièces posées, dans les deux qualités. Aucune mesure de temps ici.
 */
for (const qualite of ['champ', 'belle'] as const) {
  test(`T137 : en « ${qualite} », chaque programme graphique est bien lié`, async ({ page }) => {
    await page.addInitScript(
      ([cle, valeur]) => {
        localStorage.setItem(cle, valeur);
        type Lie = readonly [WebGL2RenderingContext, WebGLProgram];
        const w = window as unknown as { __lies: Lie[]; __casses: number; __verifier: () => { lies: number; casses: number; lisse: boolean } };
        w.__lies = [];
        w.__casses = 0;
        const casse = ([gl, p]: Lie): boolean => !gl.isContextLost() && gl.getProgramParameter(p, gl.LINK_STATUS) !== true;
        const proto = WebGL2RenderingContext.prototype;
        // Les méthodes d'origine, rappelées sur leur contexte.
        const lier = Reflect.get(proto, 'linkProgram');
        const jeter = Reflect.get(proto, 'deleteProgram');
        proto.linkProgram = function (p: WebGLProgram): void {
          w.__lies.push([this, p]);
          lier.call(this, p);
        };
        // Un programme libéré en route (matériau remplacé) est jugé avant de partir.
        proto.deleteProgram = function (p: WebGLProgram): void {
          const i = w.__lies.findIndex(([, q]) => q === p);
          const lie = w.__lies[i];
          if (lie !== undefined && casse(lie)) w.__casses += 1;
          if (i >= 0) w.__lies.splice(i, 1);
          jeter.call(this, p);
        };
        w.__verifier = () => ({ lies: w.__lies.length, casses: w.__casses + w.__lies.filter(casse).length, lisse: w.__lies.at(-1)?.[0].getContextAttributes()?.antialias === true });
      },
      [CLE_REGLAGE_QUALITE, qualite] as const,
    );
    await page.goto('/');
    await expect(page.getByTestId('app')).toHaveAttribute('data-base', 'prete', { timeout: DELAI_MS });
    await page.getByRole('navigation', { name: 'Navigation principale' }).locator('button').filter({ hasText: 'Planches' }).click();
    await expect(page.getByTestId('barre').first()).toBeVisible({ timeout: DELAI_MS });
    await page.getByTestId(TESTID_3D.bouton).click();
    await expect(page.getByTestId(TESTID_3D.vue)).toHaveAttribute('data-etat', 'pret', { timeout: DELAI_MS });
    await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-animation', /active|figee/, { timeout: DELAI_MS });
    const releve = await page.evaluate(() => (window as unknown as { __verifier: () => { lies: number; casses: number; lisse: boolean } }).__verifier());
    expect(releve.lisse, 'la qualité demandée est bien celle de la toile').toBe(qualite === 'belle');
    expect(releve.lies, 'des programmes ont été liés').toBeGreaterThan(0);
    expect(releve.casses, 'programmes dont l’édition de liens a échoué').toBe(0);
  });
}
