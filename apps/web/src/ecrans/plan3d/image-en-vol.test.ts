import { describe, expect, it } from 'vitest';
import { ATTENTE_MAX_MS, creerImageEnVol, type CarteGraphique } from './image-en-vol.ts';

/** T180 — une seule image en vol : tant que la carte graphique n'a pas fini la précédente, les animations n'en demandent pas d'autre. */

/** Une carte dont on décide quand elle a fini. */
function carte() {
  const barrieres: { finie: boolean; rendue: boolean }[] = [];
  const gl: CarteGraphique = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    UNSIGNALED: 3,
    fenceSync: () => {
      const b = { finie: false, rendue: false };
      barrieres.push(b);
      return b;
    },
    getSyncParameter: (b) => ((b as { finie: boolean }).finie ? 4 : 3),
    deleteSync: (b) => {
      (b as { rendue: boolean }).rendue = true;
    },
  };
  return { gl, barrieres };
}

describe('T180 : une seule image en vol', () => {
  it('aucune image envoyée : rien en vol', () => {
    expect(creerImageEnVol().enVol(0)).toBe(false);
  });

  it('en vol tant que la carte n’a pas fini, libre ensuite, et la barrière est rendue', () => {
    const { gl, barrieres } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 0);
    expect(image.enVol(10)).toBe(true);
    expect(image.enVol(300)).toBe(true);
    const [premiere] = barrieres;
    if (premiere === undefined) throw new Error('aucune barrière');
    premiere.finie = true;
    expect(image.enVol(310)).toBe(false);
    expect(premiere.rendue).toBe(true);
    expect(image.enVol(320)).toBe(false);
  });

  it('une image de plus (un geste) : c’est elle qu’on attend, la barrière d’avant est rendue', () => {
    const { gl, barrieres } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 0);
    image.poser(gl, 20);
    expect(barrieres.map((b) => b.rendue)).toEqual([true, false]);
    expect(image.enVol(30)).toBe(true);
  });

  it('une barrière qui ne répond jamais (contexte perdu, navigateur muet) ne fige pas l’animation', () => {
    const { gl, barrieres } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 100);
    expect(image.enVol(100 + ATTENTE_MAX_MS - 1)).toBe(true);
    expect(image.enVol(100 + ATTENTE_MAX_MS)).toBe(false);
    expect(barrieres[0]?.rendue).toBe(true);
  });

  it('sans barrière possible (refusée par la carte) : rien n’est retenu', () => {
    const { gl } = carte();
    const image = creerImageEnVol();
    image.poser({ ...gl, fenceSync: () => null }, 0);
    expect(image.enVol(1)).toBe(false);
  });
});

describe('T180 : contexte perdu, onglet caché, démontage, WebGL 1', () => {
  it('contexte perdu : la carte répond null, rien n’est retenu', () => {
    const { gl } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 0);
    expect(image.enVol(1)).toBe(true);
    const perdu = creerImageEnVol();
    perdu.poser({ ...gl, getSyncParameter: () => null }, 0);
    expect(perdu.enVol(1)).toBe(false);
  });

  it('onglet caché (minuteurs espacés) : une seule lecture très tardive libère', () => {
    const { gl, barrieres } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 0);
    expect(image.enVol(60_000)).toBe(false);
    expect(barrieres[0]?.rendue).toBe(true);
  });

  it('oublier (démontage) : la barrière est rendue', () => {
    const { gl, barrieres } = carte();
    const image = creerImageEnVol();
    image.poser(gl, 0);
    image.oublier();
    expect(barrieres[0]?.rendue).toBe(true);
    expect(image.enVol(1)).toBe(false);
  });
});
