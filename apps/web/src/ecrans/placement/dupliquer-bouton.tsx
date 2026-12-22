/**
 * T90 : le bouton « Dupliquer » du panneau de l'élément (docs/backlog/T90-dupliquer.md), dans le morceau de la zone (chargé avec
 * l'éditeur). Il décide si l'élément choisi se duplique ; la fiche (./duplication.tsx, avec le calcul des copies) ne se charge qu'à
 * son toucher : le morceau de l'éditeur (budget.json) ne porte que `<Dupliquer />`. Contrat du DOM : ./test/contrat-dupliquer.ts.
 */
import { useState, type ReactElement } from 'react';
import type { Batiment, Planche } from './donnees.ts';
import type { BrouillonDecor, Decor } from './decor.tsx';
import type { ChangementPlacement, PorteDonnees } from '@planif/sync';
import type { EditeurDeLaDuplication, FicheDuplication, LigneEmplacement } from './duplication.tsx';
import type * as ModuleRetrait from './retrait.tsx';
import type * as ModuleChemins from './chemins.tsx';
import type { PorteeRetrait } from '@planif/core/placement';
import type { ZoneAffichee } from './EditeurPlacement.tsx';

const estSerre = (b: Batiment): boolean => (b.type === 'serre_tunnel' || b.type === 'serre_chapelle') && b.zoneId !== null;

/**
 * La zone que « Dupliquer » copie pour l'élément choisi, ou null : la zone abritée par la serre choisie, ou la zone choisie qui est
 * abritée par une serre (une bande de serre ne l'est pas : elle n'a pas de bâtiment à elle) ou de plein champ avec un contour.
 */
export function cibleDuplication(batiment: Batiment | undefined, zone: ZoneAffichee | undefined, batiments: readonly Batiment[]): string | null {
  if (batiment !== undefined) return estSerre(batiment) ? batiment.zoneId : null;
  if (zone === undefined) return null;
  return (zone.abritee ? batiments.some((b) => estSerre(b) && b.zoneId === zone.zone.id) : zone.affiche !== null) ? zone.zone.id : null;
}

/**
 * Ce que l'éditeur donne au bouton, dans cet ordre : charger le morceau de la serre (qui compte les créations au brouillon dans
 * l'enregistrement : `ouvrirFiche` sans zone), puis ce que la fiche reçoit (les brouillons où poser les copies, choisir la première,
 * le nombre de changements déjà au brouillon).
 */
export type EditeurDuBouton = readonly [charger: () => void, ...ResteDeLaDuplication, ...OutilsDuRetrait, ...OutilsDuCalage, ordinateur: boolean, decor: OutilsDuDecor];

/**
 * T99 : ce que l'import reçoit de l'éditeur pour attendre deux touchers sur la photo : installer un module du tracé (celui des chemins, ou celui du
 * calage) et ouvrir son tracé. L'éditeur route alors chaque toucher vers ce module, affiche son panneau et bloque « Enregistrer ». Puis le tracé
 * en cours (un chemin ou le calage), ou null : pendant un tracé, ni « Ajouter » ni un second tracé (relecture T99). Enfin (dans `EditeurDuBouton`),
 * si l'éditeur est sur ordinateur : « Tracer un chemin » n'y est proposé que là.
 */
export type OutilsDuCalage = readonly [
  installer: (m: typeof ModuleChemins | null) => void,
  trace: (b: ModuleChemins.BrouillonChemin | null) => void,
  enCours: ModuleChemins.BrouillonChemin | null,
];

/** T111 : le décor affiché (arbres, bassins, cours, brouillon compris), et de quoi le changer au brouillon. */
export type OutilsDuDecor = readonly [decor: readonly Decor[], maj: (f: (avant: BrouillonDecor) => BrouillonDecor) => void];
type ResteDeLaDuplication = EditeurDeLaDuplication extends readonly [unknown, ...infer Reste] ? Reste : never;

/**
 * T97 : ce que le retrait reçoit de l'éditeur, à la suite : écrire un lot hors du brouillon (l'éditeur en garde l'annulation), la porte pour
 * lire la base (le retrait, la duplication), la ferme ouverte, et si l’éditeur a un état non enregistré.
 */
export type OutilsDuRetrait = readonly [ecrire: (lot: readonly ChangementPlacement[]) => Promise<void>, porte: Pick<PorteDonnees, 'lire'>, fermeId: string, brouillonOuvert: boolean];

/** Ce que disent les deux gestes du retrait, au lieu d'ouvrir la confirmation, tant que l'éditeur a un état non enregistré (relecture T97). */
export const RAISON_BROUILLON = 'Enregistrez ou abandonnez d’abord les changements en cours (ou terminez le tracé), puis retirez.';

export interface ProprietesDupliquer {
  readonly batiment: Batiment | undefined;
  readonly zone: ZoneAffichee | undefined;
  readonly batiments: readonly Batiment[];
  readonly planches: readonly Planche[];
  readonly infos: ReadonlyMap<string, ZoneAffichee>;
  /** Un enregistrement est en cours : « Dupliquer » attend. */
  readonly occupe: boolean;
  readonly nouvelId: () => string;
  readonly editeur: EditeurDuBouton;
}

/** « Dupliquer » (si l'élément choisi se duplique) et, une fois touché, la fiche chargée à la demande. */
export function Dupliquer(p: ProprietesDupliquer): ReactElement | null {
  const [fiche, setFiche] = useState<{ readonly racineId: string; readonly emplacements: readonly LigneEmplacement[]; readonly m: { readonly FicheDuplication: typeof FicheDuplication } } | null>(null);
  const [echec, setEchec] = useState<string | null>(null);
  const [charger, batiments, planches, creation, choisir, deja, contours, ecrire, porte, fermeId, brouillonOuvert] = p.editeur;
  // T97 : « Retirer ce bâtiment » (un bâtiment de la ferme, pas du brouillon) et sa confirmation, chargée à la demande.
  // La portée est gardée telle quelle : la confirmation relit la ferme quand elle change.
  const [retrait, setRetrait] = useState<{ readonly m: typeof ModuleRetrait; readonly portee: PorteeRetrait } | null>(null);
  const aRetirer = p.batiment !== undefined && !p.batiment.nouveau ? p.batiment.id : null;
  const cible = cibleDuplication(p.batiment, p.zone, p.batiments);
  return (
    <>
      {cible !== null && (
        <button
          type="button"
          className="pl-bouton"
          data-testid="dupliquer"
          disabled={p.occupe}
          onClick={() => {
            setEchec(null);
            charger();
            import('./duplication.tsx')
              .then(
                async (m) => {
                  try {
                    setFiche({ racineId: cible, m, emplacements: await m.lireEmplacements(porte, cible) });
                  } catch {
                    setEchec('La base du téléphone n’a pas pu être lue : réessayez, puis rechargez la page si cela persiste.');
                  }
                },
                () => {
                  setEchec('Impossible de charger la duplication : vérifiez la connexion, puis réessayez.');
                },
              );
          }}
        >
          Dupliquer
        </button>
      )}
      {aRetirer !== null && (
        <button
          type="button"
          className="pl-bouton"
          disabled={p.occupe}
          onClick={() => {
            // Rien ne s'ouvre tant que l'éditeur a un état non enregistré : la confirmation compterait sur une base qui va changer.
            setEchec(brouillonOuvert ? RAISON_BROUILLON : null);
            if (brouillonOuvert) return;
            import('./retrait.tsx').then(
              (m) => {
                setRetrait({ m, portee: { sorte: 'batiment', batimentId: aRetirer } });
              },
              () => {
                setEchec('Impossible de charger le retrait : vérifiez la connexion, puis réessayez.');
              },
            );
          }}
        >
          Retirer ce bâtiment
        </button>
      )}
      {echec !== null && (
        <p role="alert" className="pl-message pl-erreur">
          {echec}
        </p>
      )}
      {retrait !== null && (
        <retrait.m.ConfirmationRetrait
          portee={retrait.portee}
          porte={porte}
          fermeId={fermeId}
          ecrire={ecrire}
          fermer={() => {
            setRetrait(null);
          }}
        />
      )}
      {fiche !== null && (
        <fiche.m.FicheDuplication
          racineId={fiche.racineId}
          batiments={p.batiments}
          planches={p.planches}
          emplacements={fiche.emplacements}
          infos={p.infos}
          nouvelId={p.nouvelId}
          editeur={[() => { setFiche(null); }, batiments, planches, creation, choisir, deja, contours]}
        />
      )}
    </>
  );
}
