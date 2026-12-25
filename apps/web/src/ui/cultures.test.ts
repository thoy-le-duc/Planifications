/**
 * Tests d'acceptation T172 — un dessin par culture (docs/backlog/T172-dessins-des-cultures.md,
 * règles 1, 2, 5 et 7).
 *
 * ── API attendue ────────────────────────────────────────────────────────────────────────────
 * ui/cultures.ts
 *   dessinDeCulture(espece: string, famille?: string | null): string   nom du fichier sans « .svg »
 *     espèce reconnue par son nom (règle de cleNom : accents, casse, pluriel, ponctuation), sinon
 *     « famille-<…> » (nom de la famille, ou clé de couleur du plan), sinon « pousse » ;
 *   DESSINS : tous les noms de fichiers de public/cultures/.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import depart from '../../../../packages/db/bibliotheque/depart.json' with { type: 'json' };
import { DESSINS, dessinDeCulture } from './cultures.ts';

const DOSSIER = join(import.meta.dirname, '..', '..', 'public', 'cultures');
const fichier = (nom: string) => join(DOSSIER, `${nom}.svg`);
const estDEspece = (d: string) => d !== 'pousse' && !d.startsWith('famille-');

describe('T172 — un dessin par espèce de la bibliothèque', () => {
  it('les 39 espèces ont chacune leur propre dessin', () => {
    expect(depart.especes).toHaveLength(39);
    const dessins = depart.especes.map((e) => dessinDeCulture(e.nom, e.famille));
    for (const [i, d] of dessins.entries()) {
      expect(estDEspece(d), depart.especes[i]?.nom).toBe(true);
      expect(existsSync(fichier(d)), d).toBe(true);
    }
    expect(new Set(dessins).size).toBe(39);
  });

  it('les noms sont rapprochés comme ailleurs : accents, casse, pluriel, trait d’union', () => {
    expect(dessinDeCulture('TOMATES')).toBe(dessinDeCulture('tomate'));
    expect(dessinDeCulture('Choux-fleurs')).toBe(dessinDeCulture('chou-fleur'));
    expect(dessinDeCulture('Pommes de terre')).toBe(dessinDeCulture('pomme de terre'));
    expect(dessinDeCulture('Cebette')).toBe(dessinDeCulture('cébette'));
  });

  it('les légumes proches ont des dessins différents', () => {
    for (const groupe of [
      ["courge d'hiver", 'courgette', 'concombre', 'melon'],
      ['carotte', 'panais'],
      ['chou pommé', 'chou pointu', 'laitue', 'batavia'],
      ['ail', 'oignon', 'échalote', 'cébette', 'poireau'],
    ]) {
      const dessins = groupe.map((n) => dessinDeCulture(n));
      expect(dessins.every(estDEspece), groupe.join(', ')).toBe(true);
      expect(new Set(dessins).size, groupe.join(', ')).toBe(groupe.length);
    }
  });

  it('la tomate de l’espèce est la rouge', () => {
    expect(dessinDeCulture('tomate')).toBe('tomate');
  });
});

describe('T172 — espèce inconnue : la famille, sinon une pousse, jamais un autre légume', () => {
  it('chaque famille de la bibliothèque a son dessin', () => {
    const dessins = depart.familles.map((f) => dessinDeCulture('culture inconnue', f.nom));
    for (const d of dessins) {
      expect(d.startsWith('famille-'), d).toBe(true);
      expect(existsSync(fichier(d)), d).toBe(true);
    }
    expect(new Set(dessins).size).toBe(depart.familles.length);
  });

  it('la clé de couleur du plan désigne la même famille que son nom', () => {
    expect(dessinDeCulture('x', 'salades')).toBe(dessinDeCulture('x', 'Astéracées'));
    expect(dessinDeCulture('x', 'racines')).toBe(dessinDeCulture('x', 'Apiacées'));
    expect(dessinDeCulture('x', 'cruciferes')).toBe(dessinDeCulture('x', 'Brassicacées'));
    expect(dessinDeCulture('x', 'alliacees')).toBe(dessinDeCulture('x', 'Amaryllidacées (Alliacées)'));
    expect(dessinDeCulture('x', 'solanacees')).toBe(dessinDeCulture('x', 'Solanacées'));
  });

  it('un nom seulement proche ne prend pas le dessin d’un autre légume', () => {
    for (const nom of ['chou', 'chou-rave', 'céleri-rave', 'patate douce', 'tomatillo', 'poire']) {
      expect(estDEspece(dessinDeCulture(nom)), nom).toBe(false);
    }
    expect(dessinDeCulture('tomatillo', 'Solanacées')).toBe('famille-solanacees');
  });

  it('sans famille connue : la pousse', () => {
    expect(dessinDeCulture('rhubarbe')).toBe('pousse');
    expect(dessinDeCulture('rhubarbe', 'Polygonacées')).toBe('pousse');
    expect(dessinDeCulture('', null)).toBe('pousse');
    expect(existsSync(fichier('pousse'))).toBe(true);
  });
});

describe('T172 — les fichiers', () => {
  const presents = readdirSync(DOSSIER).sort();

  it('DESSINS liste exactement les fichiers du dossier', () => {
    expect(DESSINS.map((d) => `${d}.svg`).sort()).toEqual(presents);
  });

  it('150 Kio au plus en tout, une fois compressés', () => {
    const total = presents.reduce((s, f) => s + gzipSync(readFileSync(join(DOSSIER, f))).length, 0);
    expect(total / 1024).toBeLessThanOrEqual(150);
  });

  it('des SVG carrés, autonomes : ni script, ni texte, ni ressource extérieure', () => {
    for (const f of presents) {
      const s = readFileSync(join(DOSSIER, f), 'utf8');
      expect(s, f).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 200 200"/);
      expect(s, f).not.toMatch(/<script|<text|<image|<foreignObject|\son[a-z]+=|href=|url\((?!#)/);
    }
  });
});
