import { expect, test } from '@playwright/test';

/** T172 — les dessins des cultures sont en cache dès la première ouverture : lisibles sans réseau. */
test('un dessin se lit hors ligne après la première visite', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  const dessins = await page.evaluate(async () => {
    const lus: string[] = [];
    for (const nom of ['tomate', 'famille-solanacees', 'pousse']) {
      const image = new Image();
      image.src = `/cultures/${nom}.svg`;
      await image.decode();
      lus.push(`${nom} ${String(image.naturalWidth > 0)}`);
    }
    return lus;
  });
  expect(dessins).toEqual(['tomate true', 'famille-solanacees true', 'pousse true']);
});
