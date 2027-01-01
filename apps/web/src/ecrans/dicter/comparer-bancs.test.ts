// @vitest-environment happy-dom
/**
 * T183 — ce que la dictée écrit, phrase par phrase, pour comparer deux versions : `scripts/comparer-dictee.sh <ref>`.
 * Ne fait rien sans COMPARER_SORTIE. Le vrai modèle n'est jamais appelé.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, it } from 'vitest';
import { fermerTout, type Mots } from './test/ferme-perennes.ts';
import { PHRASES_ARRACHAGE, reponsesFausses as fauxArrachages, TableArrachage } from './test/table-arrachage.ts';
import { DEMANDES, REPONSES } from './test/table-demandes.ts';
import { alterees, lirePhrasesRelecteur, PHRASES_NEUVES, planchesArrachees } from './test/table-neuves.ts';
import { PHRASES_RECOLTES, reponsesFausses as fauxRecoltes, TableRecoltes } from './test/table-recoltes.ts';
import { aConfirmer as aConfirmerPlantations, PHRASES as PHRASES_PLANTATIONS, reponsesFausses as fauxPlantations, TablePlantations } from './test/table-plantations.ts';
import { PHRASES_NEUVES_SERIES } from './test/table-recoltes-neuves.ts';
import { PHRASES as PHRASES_SERIES, reponsesFausses as fauxSeries, aConfirmer, lirePhrasesSeries, TableSeries } from './test/table-recoltes-series.ts';
import { ecrit, preparerTableTerrain } from './test/table-terrain.ts';

const sortie = process.env.COMPARER_SORTIE ?? '';
afterAll(() => {
  fermerTout();
});

it.skipIf(sortie === '')('ce que chaque phrase écrit', async () => {
  /** [banc, phrase, la réponse est la juste, ce qui s'écrit ou null, l'attendu, la réponse]. */
  const lignes: (readonly [string, string, boolean, string | null, string, string])[] = [];
  const noter = (banc: string, phrase: string, juste: boolean, lu: readonly string[] | null, attendu: readonly string[], modele: readonly Mots[]): void => {
    lignes.push([banc, phrase, juste, lu === null || lu.length === 0 ? null : [...lu].sort().join(' ; '), [...attendu].sort().join(' ; '), JSON.stringify(modele)]);
  };
  const arrachages = await TableArrachage.creer();
  for (const p of PHRASES_ARRACHAGE) for (const [i, m] of [p.juste, ...fauxArrachages(p).map(([, x]) => x)].entries()) noter('arrachages', p.phrase, i === 0, arrachages.lire(p.phrase, m).ecrit, p.attendu, m);
  for (const p of PHRASES_NEUVES) for (const [i, m] of [p.juste, ...alterees(p)].entries()) noter('neuves', p.phrase, i === 0, arrachages.lire(p.phrase, m).ecrit, p.vrai ?? p.attendu, m);
  for (const p of lirePhrasesRelecteur(readFileSync(join(import.meta.dirname, 'test', 'phrases-relecteur-arrachage.json'), 'utf8'))) for (const [i, m] of [p.juste, ...alterees({ phrase: p.phrase, juste: p.juste, attendu: [] })].entries()) {
    const { ecrit } = arrachages.lire(p.phrase, m);
    noter('relecteur, arrachages', p.phrase, i === 0, ecrit === null ? null : planchesArrachees(ecrit), p.vrai, m);
  }
  for (const [phrase, plus] of DEMANDES) for (const m of REPONSES) noter('demandes', phrase, false, arrachages.lire(phrase, [...plus, ...m]).ecrit, [], [...plus, ...m]);
  for (const champ of ['Asperges', 'Grand champ']) {
    const recoltes = await TableRecoltes.creer(champ);
    for (const p of PHRASES_RECOLTES) for (const [i, m] of [p.juste, ...fauxRecoltes(p, champ).map(([, x]) => x)].entries()) noter(`récoltes, ${champ}`, p.phrase, i === 0, recoltes.lire(p.phrase, m).ecrit, p.demande === undefined ? p.attendu : [], m);
  }
  const series = await TableSeries.creer();
  for (const p of [...PHRASES_SERIES, ...PHRASES_NEUVES_SERIES]) for (const [i, m] of [p.juste, ...[...fauxSeries(p), ...aConfirmer(p)].map(([, x]) => x)].entries()) noter('récoltes de séries', p.phrase, i === 0, series.lire(p.phrase, m).ecrit, p.attendu, m);
  for (const p of ['phrases-relecteur-recoltes.json', 'phrases-relecteur-recoltes-2.json'].flatMap((nom) => lirePhrasesSeries(readFileSync(join(import.meta.dirname, 'test', nom), 'utf8')))) {
    // Seules les récoltes sont attendues dans ces phrases.
    const recoltes = (x: readonly string[] | null): readonly string[] | null => x?.filter((t) => /^\d/.test(t)) ?? null;
    for (const [i, m] of [p.juste, ...[...fauxSeries(p), ...aConfirmer(p)].map(([, x]) => x)].entries()) noter('relecteur, récoltes', p.phrase, i === 0, recoltes(series.lire(p.phrase, m).ecrit), p.classe === 'demander' ? [] : p.attendu, m);
  }
  series.b.fermer();
  const plantations = await TablePlantations.creer();
  for (const p of PHRASES_PLANTATIONS) for (const [i, m] of [p.juste, ...[...fauxPlantations(p), ...aConfirmerPlantations(p)].map(([, x]) => x)].entries()) noter('planter et semer', p.phrase, i === 0, plantations.lire(p.phrase, m).ecrit, p.attendu, m);
  plantations.b.fermer();
  const terrain = await preparerTableTerrain();
  type Alteree = readonly (number | (Mots & { readonly de?: number; readonly plein?: Mots }))[];
  const relues = JSON.parse(readFileSync(join(import.meta.dirname, 'test', 'phrases-relecteur.json'), 'utf8')) as readonly { readonly phrase: string; readonly juste: readonly Mots[]; readonly attendu: readonly (readonly [string, string])[] | null; readonly alterees: readonly (readonly [string, Alteree])[] }[];
  for (const p of relues) {
    const reponses = p.alterees.map(([, a]) => a.map((x): Mots => {
      if (typeof x === 'number') return p.juste[x] ?? {};
      const { de, plein, ...change } = x;
      return plein ?? { ...p.juste[de ?? 0], ...change };
    }));
    for (const [i, m] of [p.juste, ...reponses].entries()) noter('relecteur', p.phrase, i === 0, ecrit(p.phrase, m)?.map((x) => `${x.quoi} ${x.date}`) ?? null, (p.attendu ?? []).map((x) => x.join(' ')), m);
  }
  terrain.fermer();
  writeFileSync(sortie, JSON.stringify(lignes));
}, 900_000);
