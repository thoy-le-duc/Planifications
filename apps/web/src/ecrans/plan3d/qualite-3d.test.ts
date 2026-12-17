/**
 * T101 — qualités « Champ » et « Belle » : choix automatique au premier lancement (50 images par seconde sur les 60 premières),
 * repli sous 30 images par seconde pendant 3 s, choix manuel prioritaire et mémorisé sur l'appareil.
 */
import { describe, expect, it } from 'vitest';
import {
  CLE_QUALITE_AUTO,
  CLE_REGLAGE_QUALITE,
  IMAGES_MESURE,
  ecrireQualiteAuto,
  ecrireReglage,
  lireQualiteAuto,
  lireReglage,
  parametresDe,
  qualiteEffective,
  qualiteMesuree,
  repliNecessaire,
  type Memoire,
} from './qualite-3d.ts';

/** `n` horodatages (ms) espacés de `pas` ms. */
const images = (n: number, pas: number, debut = 1000): number[] => Array.from({ length: n }, (_, i) => debut + i * pas);

function memoire(initial: Record<string, string> = {}): Memoire & { lire: () => Record<string, string> } {
  const m = { ...initial };
  return {
    getItem: (k) => m[k] ?? null,
    setItem: (k, v) => {
      m[k] = v;
    },
    lire: () => m,
  };
}

describe('choix automatique au premier lancement', () => {
  it('60 images à 60 par seconde : Belle', () => {
    expect(IMAGES_MESURE).toBe(60);
    expect(qualiteMesuree(images(60, 1000 / 60))).toBe('belle');
  });

  it('exactement 50 images par seconde : Belle ; juste en dessous (49) : Champ', () => {
    expect(qualiteMesuree(images(60, 20))).toBe('belle');
    expect(qualiteMesuree(images(60, 1000 / 49))).toBe('champ');
  });

  it('un téléphone moyen (30 images par seconde) : Champ', () => {
    expect(qualiteMesuree(images(60, 1000 / 30))).toBe('champ');
  });

  it('moins de 60 images : pas encore de verdict', () => {
    expect(qualiteMesuree(images(59, 10))).toBeNull();
    expect(qualiteMesuree([])).toBeNull();
  });

  it('seules les 60 premières images comptent : la suite lente ne change rien', () => {
    expect(qualiteMesuree([...images(60, 16), ...images(40, 80, 5000)])).toBe('belle');
  });
});

describe('repli sur « Champ » sous 30 images par seconde pendant 3 s', () => {
  it('4 s à 20 images par seconde : repli', () => {
    expect(repliNecessaire(images(81, 50))).toBe(true);
  });

  it('4 s à 45 images par seconde : pas de repli', () => {
    expect(repliNecessaire(images(181, 1000 / 45))).toBe(false);
  });

  it('seulement 2 s lentes : pas de repli (il faut 3 s)', () => {
    expect(repliNecessaire(images(41, 50))).toBe(false);
  });

  it('3 s lentes précédées d’une pause (la vue ne bougeait pas) : la pause ne compte pas, 3 s suffisent', () => {
    expect(repliNecessaire([...images(5, 16, 0), ...images(62, 50, 10_000)])).toBe(true);
  });

  it('une pause au milieu de la fenêtre (vue immobile) interrompt le compte : pas de repli', () => {
    expect(repliNecessaire([...images(31, 50, 0), ...images(31, 50, 4000)])).toBe(false);
  });

  it('une rafale rapide après un long moment lent : pas de repli', () => {
    expect(repliNecessaire([...images(60, 50, 0), ...images(60, 10, 3000)])).toBe(false);
  });
});

describe('qualité effective et choix manuel', () => {
  it('manuel : le choix prime sur la mesure', () => {
    expect(qualiteEffective('belle', 'champ')).toBe('belle');
    expect(qualiteEffective('champ', 'belle')).toBe('champ');
  });

  it('auto : la qualité mesurée ; sans mesure, Champ (le plus sûr)', () => {
    expect(qualiteEffective('auto', 'belle')).toBe('belle');
    expect(qualiteEffective('auto', 'champ')).toBe('champ');
    expect(qualiteEffective('auto', null)).toBe('champ');
  });
});

describe('mémorisation sur l’appareil', () => {
  it('rien de mémorisé : réglage « auto », aucune qualité mesurée', () => {
    const m = memoire();
    expect(lireReglage(m)).toBe('auto');
    expect(lireQualiteAuto(m)).toBeNull();
  });

  it('le choix manuel et la qualité mesurée se relisent', () => {
    const m = memoire();
    ecrireReglage(m, 'belle');
    ecrireQualiteAuto(m, 'champ');
    expect(m.lire()[CLE_REGLAGE_QUALITE]).toBe('belle');
    expect(m.lire()[CLE_QUALITE_AUTO]).toBe('champ');
    expect(lireReglage(m)).toBe('belle');
    expect(lireQualiteAuto(m)).toBe('champ');
  });

  it('une valeur inconnue est ignorée', () => {
    const m = memoire({ [CLE_REGLAGE_QUALITE]: 'ultra', [CLE_QUALITE_AUTO]: '12' });
    expect(lireReglage(m)).toBe('auto');
    expect(lireQualiteAuto(m)).toBeNull();
  });

  it('un stockage indisponible (mode privé) ne casse rien', () => {
    const casse: Memoire = {
      getItem: () => {
        throw new Error('bloqué');
      },
      setItem: () => {
        throw new Error('bloqué');
      },
    };
    expect(lireReglage(casse)).toBe('auto');
    expect(lireQualiteAuto(casse)).toBeNull();
    expect(() => {
      ecrireReglage(casse, 'belle');
    }).not.toThrow();
    expect(lireReglage(null)).toBe('auto');
  });
});

describe('ce que chaque qualité active', () => {
  it('Belle : ombres du soleil, occlusion au pied des volumes, antialiasing', () => {
    expect(parametresDe('belle')).toMatchObject({ ombres: true, occlusion: true, antialias: true });
  });

  it('Champ : la même palette, mais ni ombre portée, ni occlusion, ni antialiasing', () => {
    expect(parametresDe('champ')).toMatchObject({ ombres: false, occlusion: false, antialias: false });
  });

  it('Belle dessine plus fin que Champ', () => {
    expect(parametresDe('belle').definitionOmbres).toBeGreaterThan(0);
    expect(parametresDe('belle').ratioMax).toBeGreaterThanOrEqual(parametresDe('champ').ratioMax);
  });
});
