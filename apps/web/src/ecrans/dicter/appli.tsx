/**
 * T105 — l'onglet « Dicter » dans l'appli (App.tsx, par ../../aiguillage.ts) : la ferme ouverte et la
 * route de l'API avec le jeton de la session. Dans la démo (build à part), un exemple fictif sans réseau.
 */
import { lazy, Suspense, useMemo } from 'react';
import { urlApi } from '../../connexion/client.ts';
import { stockageNavigateur, type SessionConnexion } from '../../connexion/session.ts';
import type { FermeOuverte } from '../../donnees/etat-appli.ts';
import { gererJetons } from '../../donnees/jeton.ts';
import { creerClientDictee } from './client.ts';
import { EcranDicter, type PlancheAVoir } from './EcranDicter.tsx';

export interface ProprietesDicterAppli {
  readonly session: SessionConnexion;
  readonly ferme: FermeOuverte | null;
  readonly ici: { readonly id: string; readonly nom: string } | null;
  readonly surVoir3d: (p: PlancheAVoir) => void;
}

/** Constante du build : le morceau de la démo n'existe pas en production. */
const Demo = import.meta.env.MODE === 'demo' ? lazy(() => import('./demo.tsx')) : null;

export default function DicterAppli({ session, ferme, ici, surVoir3d }: ProprietesDicterAppli) {
  const client = useMemo(() => {
    const url = urlApi();
    const envoyer: typeof fetch = (...a) => fetch(...a);
    const jetons = gererJetons(session, { urlApi: url, fetch: envoyer, stockage: stockageNavigateur() });
    return creerClientDictee({ baseUrl: url, fetch: envoyer, jeton: () => jetons.jetonValide() });
  }, [session]);
  if (ferme === null) return <p className="attente">Dictez un geste au champ : l’appli propose, vous validez. Il faut d’abord une ferme ouverte sur ce téléphone.</p>;
  if (Demo !== null) {
    return (
      <Suspense>
        <Demo key={ici?.id ?? ''} ferme={ferme} ici={ici} utilisateurId={session.utilisateurId} surVoir3d={surVoir3d} />
      </Suspense>
    );
  }
  return <EcranDicter key={`${ferme.fermeId} ${ici?.id ?? ''}`} porte={ferme.porte} fermeId={ferme.fermeId} utilisateurId={session.utilisateurId} envoyer={client.envoyer} ici={ici} surVoir3d={surVoir3d} synchro={ferme.fraicheur} />;
}
