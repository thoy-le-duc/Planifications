/** T196 — volume de bouillie à l'hectare et contenance de la cuve, retenus sur le téléphone, par ferme. */
import { useState } from 'react';
import { cleBouillie } from '../../../donnees/cles-par-ferme.ts';
import { lireNombre } from './regles.ts';

interface Textes {
  readonly volume: string;
  readonly cuve: string;
}

/** `ambigu` : les deux lectures possibles de « 1.000 » ; rien n'est alors calculé. */
export interface Reglage {
  readonly valeur: number | null;
  readonly ambigu: readonly [string, string] | null;
}

export interface ReglagesBouillie {
  readonly textes: Textes;
  readonly changer: (textes: Textes) => void;
  readonly volume: Reglage;
  readonly cuve: Reglage;
}

/** « 1 000 » (espaces, insécables compris) vaut mille ; « 1.000 » n'est pas lu « 1 ». */
function lireReglage(texte: string): Reglage {
  const t = texte.trim().replace(/(?<=\d)\s+(?=\d{3}(?!\d))/g, '');
  const m = /^([1-9]\d{0,2})\.(\d{3})$/.exec(t);
  if (m !== null) return { valeur: null, ambigu: [`${m[1] ?? ''}${m[2] ?? ''}`, String(Number(t)).replace('.', ',')] };
  return { valeur: lireNombre(t), ambigu: null };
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
  return { textes, changer, volume: lireReglage(textes.volume), cuve: lireReglage(textes.cuve) };
}
