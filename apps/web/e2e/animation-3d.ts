import { expect, type Page } from '@playwright/test';

/**
 * T118 (règle 6) — l'animation des véhicules tourne tant qu'on regarde et se fige 10 s après le dernier geste ; une fois figée, la
 * vue ne redessine plus rien. Les e2e qui vérifient « aucune image au repos » attendent d'abord cette pause : la toile porte
 * `data-animation` = 'figee'.
 */
export const PAUSE_ANIMATION_MS = 10_000;

/** Attend que l'animation soit figée (au plus la pause de 10 s, plus une marge). */
export async function attendreFigee(page: Page): Promise<void> {
  await expect(page.getByTestId('toile-3d')).toHaveAttribute('data-animation', 'figee', { timeout: PAUSE_ANIMATION_MS + 15_000 });
}
