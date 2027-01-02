/** T196 — volume de bouillie à l'hectare et contenance de la cuve, retenus sur le téléphone, par ferme. */
import { useState } from 'react';
import { cleBouillie } from '../../../donnees/cles-par-ferme.ts';
import { lireNombreSansDoute, type NombreLu } from './nombres.ts';

interface Textes {
  readonly volume: string;
  readonly cuve: string;
}

export interface ReglagesBouillie {
  readonly textes: Textes;
  readonly changer: (textes: Textes) => void;
  readonly volume: NombreLu;
  readonly cuve: NombreLu;
}

function lire(fermeId: string): Textes {
  try {
    const lu = JSON.parse(localStorage.getItem(cleBouillie(fermeId)) ?? '{}') as Partial<Record<keyof Textes, unknown>> | null;
    return { volume: typeof lu?.volume === 'string' ? lu.volume : '', cuve: typeof lu?.cuve === 'string' ? lu.cuve : '' };
  } catch {
    return { volume: '', cuve: '' };
  }
}

export function useReglagesBouillie(fermeId: string): ReglagesBouillie {
  const [textes, setTextes] = useState(() => lire(fermeId));
  const changer = (nouveaux: Textes) => {
    setTextes(nouveaux);
    try {
      localStorage.setItem(cleBouillie(fermeId), JSON.stringify(nouveaux));
    } catch {
      // Stockage refusé : à ressaisir la prochaine fois.
    }
  };
  return { textes, changer, volume: lireNombreSansDoute(textes.volume), cuve: lireNombreSansDoute(textes.cuve) };
}
