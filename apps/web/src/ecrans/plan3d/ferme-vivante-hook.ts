/** T135 — les trajets et les éclairages de la ferme montrée, préparés aux temps libres (./preparation-ferme.ts). Contrat : ./ferme-vivante-hook.test.tsx. */
import { useEffect, useMemo, useState } from 'react';
import type { cleCirculation } from './circulation.ts';
import type { AuRepos, FermeVivante, preparerFerme } from './preparation-ferme.ts';
import type { Scene } from './scene.ts';

export interface MoteurFerme {
  readonly cleCirculation: typeof cleCirculation;
  readonly preparerFerme: typeof preparerFerme;
}

const FERME_VIDE: FermeVivante = { ferme: '', circulation: { trajets: [], vehicules: [], route: null }, eclairages: { lampadaires: [], fenetres: [] } };

/** La dernière préparation de cette ferme : elle reste pendant qu'un plan modifié se recalcule ; celle d'une autre ferme ne se montre jamais. */
export function useFermeVivante(animee: MoteurFerme | null, geometrie: Scene | null, ferme: string, auRepos: AuRepos): FermeVivante {
  const cle = useMemo(() => (geometrie === null || animee === null ? '' : animee.cleCirculation(geometrie, ferme)), [geometrie, animee, ferme]);
  const [preparee, setPreparee] = useState(FERME_VIDE);
  useEffect(
    () => (geometrie === null || animee === null ? undefined : animee.preparerFerme(geometrie, ferme, auRepos, setPreparee)),
    // La clé résume ce qui détermine la circulation : le moteur ne repart que si elle change, pas à chaque recalcul du plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cle, animee],
  );
  return preparee.ferme === ferme ? preparee : FERME_VIDE;
}
