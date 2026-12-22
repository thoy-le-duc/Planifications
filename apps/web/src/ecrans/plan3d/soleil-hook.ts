/**
 * T100 — le soleil de la vue 3D côté React : lieu de la ferme (lu une fois dans la base locale), mode « Maintenant » (mis à
 * jour chaque minute, sans rendu si la lumière ne change pas) ou curseur d'heure, et la lumière qui en découle. T122b : la vue s'ouvre en
 * mode « jour », une belle lumière qui ne dépend pas de l'heure ; ce qui se passe à la ferme (`instantMs`) reste alors à l'heure réelle.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { heureParis, type LieuSoleil } from '@planif/core/soleil';
import type { PorteDonnees } from '@planif/sync';
import { lumiereDe, type Lumiere } from './lumiere.ts';
import { instantAffiche, lieuDeLaFerme, positionQuantifiee, quartsDe, QUARTS_DU_JOUR, SOLEIL_DU_JOUR, soleilA } from './soleil-3d.ts';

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

export type ModeSoleil = 'jour' | 'maintenant' | 'curseur';

export interface EtatSoleil {
  readonly mode: ModeSoleil;
  /** Position du curseur d'heure, en quarts d'heure (0 à 96) ; en « Maintenant », l'heure réelle ; de jour, un milieu de journée. */
  readonly quarts: number;
  readonly hauteurDeg: number;
  /** T103 : l'instant (ms) dont on montre la lumière : l'heure de la 3D, que les vannes lisent pour savoir si elles arrosent. */
  readonly instantMs: number;
  readonly lumiere: Lumiere;
  readonly choisirHeure: (quarts: number) => void;
  readonly maintenant: () => void;
  /** Revient à la lumière du jour. */
  readonly jour: () => void;
}

export function useSoleil(porte: PorteDonnees | undefined, fermeId: string | undefined, lundi: string | undefined): EtatSoleil {
  const [lieu, setLieu] = useState<LieuSoleil>(() => lieuDeLaFerme(null));
  /** Les quarts d'heure du curseur, ou le mode sans curseur. */
  const [choix, setChoix] = useState<number | 'jour' | 'maintenant'>('jour');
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

  const curseur = typeof choix === 'number' ? choix : null;
  // De jour aussi l'heure réelle avance : les vannes la lisent.
  const enMaintenant = curseur === null;
  useEffect(() => {
    if (!enMaintenant) return undefined;
    const id = setInterval(() => {
      // L'heure affichée avance chaque minute, même la nuit ; seule la lumière est économisée (voir `useMemo` plus bas).
      setMaintenantMs(Date.now());
    }, MINUTE_MS);
    return () => {
      clearInterval(id);
    };
  }, [enMaintenant, lieu]);

  const lundiAffiche = lundi ?? heureParis(maintenantMs).jour;
  const instant = curseur === null ? instantAffiche({ mode: 'maintenant', maintenantMs }) : instantAffiche({ mode: 'curseur', lundi: lundiAffiche, quarts: curseur });
  // Position quantifiée : la lumière n'est recalculée (et la scène redessinée) que si elle change à l'œil.
  const position = choix === 'jour' ? SOLEIL_DU_JOUR : soleilA(lieu, instant);
  const quantifiee = positionQuantifiee(position);
  const lumiere = useMemo(() => lumiereDe({ hauteurDeg: quantifiee.hauteurDeg, azimutDeg: quantifiee.azimutDeg }), [quantifiee.hauteurDeg, quantifiee.azimutDeg]);

  const choisirHeure = useCallback((quarts: number) => {
    setChoix(quarts);
  }, []);
  const maintenant = useCallback(() => {
    setMaintenantMs(Date.now());
    setChoix('maintenant');
  }, []);
  const jour = useCallback(() => {
    setMaintenantMs(Date.now());
    setChoix('jour');
  }, []);

  return { mode: typeof choix === 'number' ? 'curseur' : choix, quarts: choix === 'jour' ? QUARTS_DU_JOUR : (curseur ?? quartsDe(maintenantMs)), hauteurDeg: position.hauteurDeg, instantMs: instant, lumiere, choisirHeure, maintenant, jour };
}
