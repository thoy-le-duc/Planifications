/**
 * T111 (règle 4) : poser un arbre d'un tap, tracer un bassin ou une cour point par point. Chargé à la demande, au toucher de « Arbre » ou
 * de « Bassin ou cour » (menu « Ajouter »). Contrat du DOM : ./test/contrat-arbres.ts.
 *
 * L'éditeur sait déjà router les touchers de la photo vers un module du tracé (celui des chemins, T61), afficher son panneau et bloquer
 * « Enregistrer » pendant ce temps : ces deux outils en ont la forme, comme le calage de l'import (T99). Le tracé se ferme quand l'élément
 * va au brouillon ; rien n'est écrit avant « Enregistrer ».
 */
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { ARBRES_MAX_PAR_FERME, NOM_SURFACE_MAX, validerArbre, validerSurfacePlan, type GenreSurface, type SorteArbre } from '@planif/core/placement';
import { ChoixSorte, estSurface, type Decor, type Surface } from './zone-ecran.tsx';
import type * as ModuleChemins from './chemins.tsx';
import type { ProprietesChamp } from './composants.tsx';
import type { Point } from './tuiles.ts';

type Trace = ModuleChemins.BrouillonChemin;
interface TraceArbre extends Trace {
  readonly sorte: SorteArbre;
  readonly rayonM: number;
  readonly hauteurM: number;
  readonly erreur: string | null;
}
interface TraceSurface extends Trace {
  readonly genre: GenreSurface;
  readonly erreur: string | null;
}

/** Ce que les outils reçoivent de l'éditeur. */
export interface ContextePose {
  /** Le décor affiché (brouillon compris). */
  readonly decor: readonly Decor[];
  readonly ajouter: (d: Decor) => void;
  readonly Champ: (p: ProprietesChamp) => ReactElement;
}
export interface OutilDePose {
  readonly module: typeof ModuleChemins;
  readonly trace: Trace;
}

/** Couronne et hauteur proposées pour chaque sorte (m), à régler avant de poser. */
const MESURES: Readonly<Record<SorteArbre, { readonly rayonM: number; readonly hauteurM: number }>> = {
  feuillu: { rayonM: 3, hauteurM: 8 },
  conifere: { rayonM: 2.5, hauteurM: 10 },
  fruitier: { rayonM: 2, hauteurM: 4 },
  noyer: { rayonM: 5, hauteurM: 10 },
  arbuste: { rayonM: 1, hauteurM: 2 },
};

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const auMm = (p: Point): Point => ({ x: mm(p.x), y: mm(p.y) });
const VIDE = { points: [], largeurM: 1, nom: '', termine: false } as const;

function Panneau({ titre, testid, erreur, renoncer, renoncerDit, children }: { readonly titre: string; readonly testid: string; readonly erreur: string | null; readonly renoncer: () => void; readonly renoncerDit: string; readonly children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  // Le focus va au panneau quand l'outil s'ouvre : Échap y renonce.
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="pl-contour-edition" data-testid={testid}>
      <h3>{titre}</h3>
      {children}
      {erreur !== null && (
        <p role="alert" className="pl-message pl-erreur">
          {erreur}
        </p>
      )}
      <button type="button" className="pl-bouton" onClick={renoncer}>
        {renoncerDit}
      </button>
    </div>
  );
}

const echap = (cle: string): null | undefined => (cle === 'Escape' ? null : undefined);

/** « Arbre » : un tap sur la photo le met au brouillon. */
export function outilArbre({ decor, ajouter, Champ }: ContextePose, id: string): OutilDePose {
  const plein = decor.filter((d) => !estSurface(d)).length >= ARBRES_MAX_PAR_FERME;
  const depart: TraceArbre = { ...VIDE, id, sorte: 'feuillu', ...MESURES.feuillu, erreur: null };
  const module = {
    nouveau: (): Trace => depart,
    poser: (t: Trace, local: Point): Trace | null => {
      const b = t as TraceArbre;
      const refuser = (erreur: string): Trace => {
        const refuse: TraceArbre = { ...b, erreur };
        return refuse;
      };
      if (plein) return refuser('Cette ferme a déjà 2\u00a0000 arbres, le maximum : retirez-en avant d’en ajouter.');
      const centre = auMm(local);
      const v = validerArbre({ x_m: centre.x, y_m: centre.y, rayon_m: b.rayonM, hauteur_m: b.hauteurM, sorte: b.sorte });
      if (!v.ok) return refuser(v.erreur.message);
      ajouter({ id, centre, rayonM: b.rayonM, hauteurM: b.hauteurM, sorte: b.sorte, groupe: null });
      return null;
    },
    terminer: (b: Trace): Trace => b,
    touche: (_b: Trace, cle: string): null | undefined => echap(cle),
    changements: () => [],
    raison: (): string => 'Touchez d’abord la photo pour poser l’arbre, ou renoncez',
    TraceSurPlan: (): ReactElement => <></>,
    PanneauChemin: ({ b: t, surChange }: ModuleChemins.ProprietesPanneauChemin): ReactElement => {
      const b = t as TraceArbre;
      const changer = (patch: Partial<TraceArbre>): void => {
        const suivant: TraceArbre = { ...b, erreur: null, ...patch };
        surChange(suivant);
      };
      return (
        <Panneau titre="Arbre" testid="arbre-pose" erreur={b.erreur} renoncerDit="Renoncer" renoncer={() => { surChange(null); }}>
          <p className="pl-aide">Réglez l’arbre, puis touchez la photo à l’endroit de son tronc.</p>
          <ChoixSorte valeur={b.sorte} desactive={false} surChange={(sorte) => { changer({ sorte, ...MESURES[sorte] }); }} />
          <Champ etiquette="Rayon de couronne (m)" valeur={b.rayonM} desactive={false} surChange={(rayonM) => { changer({ rayonM }); }} />
          <Champ etiquette="Hauteur (m)" valeur={b.hauteurM} desactive={false} surChange={(hauteurM) => { changer({ hauteurM }); }} />
        </Panneau>
      );
    },
  };
  return { module: module as typeof ModuleChemins, trace: depart };
}

/** « Bassin 2 » : le premier nom libre du genre, quand rien n'est saisi. */
function nomLibre(genre: GenreSurface, decor: readonly Decor[]): string {
  const base = genre === 'bassin' ? 'Bassin' : 'Cour';
  const pris = new Set(decor.flatMap((d) => (estSurface(d) ? [d.nom.trim().toLowerCase()] : [])));
  let n = 1;
  while (pris.has(`${base} ${String(n)}`.toLowerCase())) n += 1;
  return `${base} ${String(n)}`;
}

/** « Bassin ou cour » : chaque tap pose un point ; « Terminer le contour » met la surface au brouillon. */
export function outilSurface({ decor, ajouter }: ContextePose, id: string): OutilDePose {
  const depart: TraceSurface = { ...VIDE, id, genre: 'bassin', erreur: null };
  /** Au brouillon (null : le tracé se ferme), ou le tracé avec ce que le cœur lui reproche. */
  const terminer = (b: TraceSurface): TraceSurface | null => {
    if (b.points.length < 3) return b;
    const surface: Surface = { id, genre: b.genre, nom: b.nom.trim() === '' ? nomLibre(b.genre, decor) : b.nom.trim(), contour: b.points };
    const v = validerSurfacePlan(surface);
    if (!v.ok) return { ...b, erreur: v.erreur.message };
    ajouter({ ...surface, contour: v.valeur.contour });
    return null;
  };
  const module = {
    nouveau: (): Trace => depart,
    poser: (t: Trace, local: Point): Trace => {
      const suivant: TraceSurface = { ...(t as TraceSurface), erreur: null, points: [...t.points, auMm(local)] };
      return suivant;
    },
    terminer: (b: Trace): Trace => b,
    touche: (b: Trace, cle: string): Trace | null | undefined => (cle === 'Enter' ? terminer(b as TraceSurface) : echap(cle)),
    changements: () => [],
    raison: (): string => 'Finissez d’abord le contour du bassin ou de la cour, ou renoncez au tracé',
    TraceSurPlan: ({ b, versEcran, taille }: { readonly b: Trace; readonly versEcran: (p: Point) => Point; readonly taille: { readonly w: number; readonly h: number } }): ReactElement => {
      const e = b.points.map(versEcran);
      return (
        <svg className="pl-svg pl-svg-edition" width={taille.w} height={taille.h} aria-hidden="true">
          <polygon className="pl-trace-ligne" points={e.map((p) => `${String(p.x)},${String(p.y)}`).join(' ')} />
          {e.map((p, i) => (
            <circle key={i} className="pl-depart" cx={p.x} cy={p.y} r={7} />
          ))}
        </svg>
      );
    },
    PanneauChemin: ({ b: t, surChange }: ModuleChemins.ProprietesPanneauChemin): ReactElement => {
      const b = t as TraceSurface;
      const changer = (patch: Partial<TraceSurface>): void => {
        const suivant: TraceSurface = { ...b, erreur: null, ...patch };
        surChange(suivant);
      };
      const n = b.points.length;
      return (
        <Panneau titre="Bassin ou cour" testid="surface-edition" erreur={b.erreur} renoncerDit="Renoncer au tracé" renoncer={() => { surChange(null); }}>
          <label className="pl-champ">
            <span>Genre</span>
            <select aria-label="Genre" value={b.genre} onChange={(e) => { changer({ genre: e.target.value as GenreSurface }); }}>
              <option value="bassin">Bassin</option>
              <option value="cour">Cour</option>
            </select>
          </label>
          <label className="pl-champ">
            <span>Nom</span>
            <input aria-label="Nom" type="text" autoComplete="off" maxLength={NOM_SURFACE_MAX} placeholder={nomLibre(b.genre, decor)} value={b.nom} onChange={(e) => { changer({ nom: e.target.value }); }} />
          </label>
          <p className="pl-aide">{`Touchez la photo pour poser chaque coin (${String(n)} posé${n > 1 ? 's' : ''}, 3 au moins).`}</p>
          <button type="button" className="pl-bouton pl-principal" disabled={n < 3} onClick={() => { surChange(terminer(b)); }}>
            Terminer le contour
          </button>
          {n > 0 && (
            <button type="button" className="pl-bouton" onClick={() => { changer({ points: b.points.slice(0, -1) }); }}>
              Retirer le dernier point
            </button>
          )}
        </Panneau>
      );
    },
  };
  return { module: module, trace: depart };
}
