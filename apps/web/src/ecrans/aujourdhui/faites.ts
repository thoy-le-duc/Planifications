/**
 * T148 — la ligne qu'on vient de marquer faite garde sa place, cochée, un court instant : sans cela
 * la suivante glisse sous le doigt et un double appui (gants) la note aussi. Partagé par
 * « Aujourd'hui » et le travail d'une planche dans la 3D.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Plus long qu'un double appui, assez court pour enchaîner. */
export const DELAI_FAITE_MS = 700;

export interface LigneFaite<T> {
  readonly cle: string;
  readonly ligne: T;
  /** Les clés dessinées sous elle au moment du tap : elle reste devant la première encore là. */
  readonly suivantes: readonly string[];
}

/** La liste à dessiner : les lignes à faire, les faites remises à leur place (revenue à faire, elle l'est). */
export function avecFaites<T extends { readonly cle: string }>(aFaire: readonly T[], faites: readonly LigneFaite<T>[]): { readonly ligne: T; readonly faite: boolean }[] {
  const liste = aFaire.map((ligne) => ({ ligne, faite: false }));
  for (const f of faites) {
    const deja = liste.findIndex((x) => x.ligne.cle === f.cle);
    if (deja >= 0) continue;
    const devant = liste.findIndex((x) => f.suivantes.includes(x.ligne.cle));
    liste.splice(devant < 0 ? liste.length : devant, 0, { ligne: f.ligne, faite: true });
  }
  return liste;
}

export interface LignesFaites<T> {
  readonly faites: readonly LigneFaite<T>[];
  readonly garder: (faite: LigneFaite<T>) => void;
  /** Rend la ligne tout de suite (« Annuler », écriture refusée). */
  readonly lacher: (cle: string) => void;
  /** Une ligne est-elle encore gardée ? Lu au tap, sans attendre le rendu. */
  readonly enCours: () => boolean;
}

export function useLignesFaites<T>(): LignesFaites<T> {
  const [faites, setFaites] = useState<readonly LigneFaite<T>[]>([]);
  const minuteries = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const lacher = useCallback((cle: string) => {
    const m = minuteries.current.get(cle);
    if (m === undefined) return;
    clearTimeout(m);
    minuteries.current.delete(cle);
    setFaites((l) => l.filter((f) => f.cle !== cle));
  }, []);
  const garder = useCallback(
    (faite: LigneFaite<T>) => {
      lacher(faite.cle);
      minuteries.current.set(
        faite.cle,
        setTimeout(() => {
          lacher(faite.cle);
        }, DELAI_FAITE_MS),
      );
      setFaites((l) => [...l, faite]);
    },
    [lacher],
  );
  const enCours = useCallback(() => minuteries.current.size > 0, []);
  useEffect(() => {
    const posees = minuteries.current;
    return () => {
      for (const m of posees.values()) clearTimeout(m);
      posees.clear();
    };
  }, []);
  return { faites, garder, lacher, enCours };
}
