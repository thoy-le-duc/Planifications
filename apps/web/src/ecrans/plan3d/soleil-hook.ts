/**
 * T100 — le soleil de la vue 3D côté React : lieu de la ferme (lu une fois dans la base locale), mode « Maintenant » (mis à
 * jour chaque minute, sans rendu si la lumière ne change pas) ou curseur d'heure, et la lumière qui en découle.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { heureParis, type LieuSoleil } from '@planif/core/soleil';
import type { PorteDonnees } from '@planif/sync';
import { lumiereDe, type Lumiere } from './lumiere.ts';
import { cleLumiere, instantAffiche, lieuDeLaFerme, quartsDe, soleilA } from './soleil-3d.ts';

const MINUTE_MS = 60_000;

/** Un lieu lu dans une colonne JSON de la ferme (`{ latitude, longitude }` en texte) ; null si absent ou illisible. */
function lieuLu(v: unknown): LieuSoleil | null {
  try {
    const j: unknown = typeof v === 'string' ? JSON.parse(v) : v;
    if (typeof j !== 'object' || j === null) return null;
    const { latitude, longitude } = j as { latitude?: unknown; longitude?: unknown };
    return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
  } catch {
    return null;
  }
}

export interface EtatSoleil {
  readonly mode: 'maintenant' | 'curseur';
  /** Position du curseur d'heure, en quarts d'heure (0 à 96) ; en « Maintenant », l'heure réelle. */
  readonly quarts: number;
  readonly hauteurDeg: number;
  readonly lumiere: Lumiere;
  readonly choisirHeure: (quarts: number) => void;
  readonly maintenant: () => void;
}

export function useSoleil(porte: PorteDonnees | undefined, fermeId: string | undefined, lundi: string | undefined): EtatSoleil {
  const [lieu, setLieu] = useState<LieuSoleil>(() => lieuDeLaFerme(null));
  const [curseur, setCurseur] = useState<number | null>(null);
  const [maintenantMs, setMaintenantMs] = useState(() => Date.now());

  useEffect(() => {
    if (porte === undefined || fermeId === undefined) return undefined;
    let actif = true;
    Promise.resolve()
      .then(() => porte.lire<Readonly<Record<string, unknown>>>('SELECT position, origine_plan FROM ferme WHERE id = ?', [fermeId]))
      .then((lignes) => {
        const l = lignes[0];
        if (actif && l !== undefined) setLieu(lieuDeLaFerme({ origine: lieuLu(l.origine_plan), position: lieuLu(l.position) }));
      })
      .catch(() => {
        /* Lieu par défaut : la lumière reste plausible. */
      });
    return () => {
      actif = false;
    };
  }, [porte, fermeId]);

  const enMaintenant = curseur === null;
  useEffect(() => {
    if (!enMaintenant) return undefined;
    const id = setInterval(() => {
      const n = Date.now();
      // Même lumière : l'état ne change pas, la vue n'est pas rendue de nouveau.
      setMaintenantMs((avant) => (cleLumiere(lieu, n) === cleLumiere(lieu, avant) ? avant : n));
    }, MINUTE_MS);
    return () => {
      clearInterval(id);
    };
  }, [enMaintenant, lieu]);

  const lundiAffiche = lundi ?? heureParis(maintenantMs).jour;
  const instant = curseur === null ? instantAffiche({ mode: 'maintenant', maintenantMs }) : instantAffiche({ mode: 'curseur', lundi: lundiAffiche, quarts: curseur });
  // `instant` ne change en « Maintenant » que si la lumière change (voir plus haut) : la lumière n'est recalculée que dans ce cas.
  const { hauteurDeg, lumiere } = useMemo(() => {
    const position = soleilA(lieu, instant);
    return { hauteurDeg: position.hauteurDeg, lumiere: lumiereDe(position) };
  }, [lieu, instant]);

  const choisirHeure = useCallback((quarts: number) => {
    setCurseur(quarts);
  }, []);
  const maintenant = useCallback(() => {
    setMaintenantMs(Date.now());
    setCurseur(null);
  }, []);

  return { mode: enMaintenant ? 'maintenant' : 'curseur', quarts: curseur ?? quartsDe(maintenantMs), hauteurDeg, lumiere, choisirHeure, maintenant };
}
