/**
 * T164 — les dessins des cultures en petites images PNG (68 px), pour les barres du plan : un SVG se repeint trait par
 * trait à chaque image du défilement, un PNG se décode une fois. public/cultures/ reste la source.
 *
 * À relancer après chaque dessin ajouté ou changé : `node scripts/dessins-plan.ts` depuis apps/web, puis commiter les
 * PNG (src/ui/dessins-plan.test.ts échoue s'il en manque un). CHROMIUM_PATH comme pour les e2e.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { DESSINS } from '../src/ui/cultures.ts';

const TAILLE = 68;
const PUBLIC = new URL('../public/', import.meta.url);

mkdirSync(new URL('cultures-plan/', PUBLIC), { recursive: true });
const executablePath = process.env.CHROMIUM_PATH;
const navigateur = await chromium.launch(executablePath === undefined ? {} : { executablePath });
const page = await navigateur.newPage({ viewport: { width: TAILLE, height: TAILLE } });
for (const nom of DESSINS) {
  const source = `data:image/svg+xml;base64,${readFileSync(new URL(`cultures/${nom}.svg`, PUBLIC)).toString('base64')}`;
  await page.setContent(`<style>body{margin:0}img{display:block}</style><img width="${String(TAILLE)}" height="${String(TAILLE)}" src="${source}">`);
  writeFileSync(new URL(`cultures-plan/${nom}.png`, PUBLIC), await page.screenshot({ omitBackground: true }));
}
await navigateur.close();
