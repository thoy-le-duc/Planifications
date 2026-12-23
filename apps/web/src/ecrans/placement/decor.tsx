/**
 * T111 : le décor de la ferme dans l'éditeur (arbres, bassins, cours ; T133 : routes, chemins et passages), dans le morceau de la zone (chargé avec l'éditeur, hors de son
 * poids) : lecture, affichage, réglages de l'élément choisi et changements à écrire. La pose d'un arbre et le tracé d'une surface sont à
 * part (./decor-pose.tsx, chargé à la demande). Contrat du DOM : ./test/contrat-arbres.ts.
 *
 * L'éditeur garde deux données : ce qui est lu (`Decor[]`) et le brouillon (par identifiant ; null : à retirer). Rien n'est écrit avant
 * « Enregistrer », et chaque lecture ne prend que la ferme ouverte.
 *
 * N'importe pas le morceau de l'éditeur : des types, React et le cœur.
 */
import { memo, useMemo, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement, type SyntheticEvent } from 'react';
import { natureDeChemin, NATURES_CHEMIN, SORTES_ARBRE, type GenreSurface, type NatureChemin, type SorteArbre } from '@planif/core/placement';
import type { ChangementPlacement, PorteDonnees, RequeteSurveillee } from '@planif/sync';
import { COULEURS_CHEMIN, COULEURS_REPERE_VANNE } from '../../ui/jetons.ts';
import type { ProprietesChamp } from './composants.tsx';
import type { RectanglePlace } from './gestes.ts';
import type { Point } from './tuiles.ts';

export interface Arbre {
  readonly id: string;
  /** Pied de l'arbre, repère de la ferme. */
  readonly centre: Point;
  readonly rayonM: number;
  readonly hauteurM: number;
  readonly sorte: SorteArbre;
  readonly groupe: string | null;
}
export interface Surface {
  readonly id: string;
  readonly genre: GenreSurface;
  readonly nom: string;
  readonly contour: readonly Point[];
}
/** T61, T133 : une route, un chemin ou un passage (ligne ouverte). */
export interface CheminPose {
  readonly id: string;
  readonly nom: string | null;
  readonly points: readonly Point[];
  readonly largeurM: number;
  readonly nature: NatureChemin;
}
export type Decor = Arbre | Surface | CheminPose;
/** Le brouillon : l'élément tel qu'il sera écrit, ou null s'il est à retirer. */
export type BrouillonDecor = ReadonlyMap<string, Decor | null>;

export const estSurface = (d: Decor): d is Surface => 'contour' in d;
export const estArbre = (d: Decor): d is Arbre => 'centre' in d;
const estChemin = (d: Decor): d is CheminPose => 'nature' in d;
export const LIBELLES_NATURE: Readonly<Record<NatureChemin, string>> = { route: 'Route goudronnée', chemin: 'Chemin de la ferme', piste: 'Passage' };
const LIBELLES_SORTE: Readonly<Record<SorteArbre, string>> = { feuillu: 'Feuillu', conifere: 'Conifère', fruitier: 'Fruitier', noyer: 'Noyer', arbuste: 'Arbuste' };
const LIBELLES_GENRE: Readonly<Record<GenreSurface, string>> = { bassin: 'Bassin', cour: 'Cour' };

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const point = (p: Point): Point => ({ x: mm(p.x), y: mm(p.y) });

// ── Lecture ──────────────────────────────────────────────────────────────────────────────────────

type Ligne = Readonly<Record<string, unknown>>;

function contourDe(v: unknown, min = 3): Point[] | null {
  try {
    const l: unknown = typeof v === 'string' ? JSON.parse(v) : null;
    if (!Array.isArray(l) || l.length < min) return null;
    const points = (l as Partial<Point>[]).map((p) => ({ x: Number(p.x), y: Number(p.y) }));
    return points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? points : null;
  } catch {
    return null;
  }
}

type Requete = RequeteSurveillee<Decor | null> & { readonly convertir: (l: Ligne) => Decor | null };
const requetes = (fermeId: string): readonly [Requete, Requete, Requete] => [
  {
    sql: 'SELECT id, x_m, y_m, rayon_m, hauteur_m, sorte, groupe FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id',
    parametres: [fermeId],
    tables: ['arbre'],
    convertir: (l) => ({
      id: String(l.id),
      centre: { x: Number(l.x_m), y: Number(l.y_m) },
      rayonM: Number(l.rayon_m),
      hauteurM: Number(l.hauteur_m),
      sorte: l.sorte as SorteArbre,
      groupe: typeof l.groupe === 'string' ? l.groupe : null,
    }),
  },
  {
    sql: 'SELECT id, genre, nom, contour FROM surface_plan WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id',
    parametres: [fermeId],
    tables: ['surface_plan'],
    convertir: (l) => {
      const contour = contourDe(l.contour);
      return contour === null ? null : { id: String(l.id), genre: l.genre as GenreSurface, nom: typeof l.nom === 'string' ? l.nom : '', contour };
    },
  },
  {
    sql: 'SELECT id, nom, points, largeur_m, nature FROM chemin WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id',
    parametres: [fermeId],
    tables: ['chemin'],
    convertir: (l) => {
      const points = contourDe(l.points, 2);
      return points === null || typeof l.largeur_m !== 'number' ? null : { id: String(l.id), nom: typeof l.nom === 'string' ? l.nom : null, points, largeurM: l.largeur_m, nature: natureDeChemin(l.nature) ?? 'chemin' };
    },
  },
];
const lisibles = (l: readonly (Decor | null)[]): Decor[] => l.filter((d): d is Decor => d !== null);

/** Suit le décor de la ferme ; rend de quoi arrêter. */
export function surveillerDecor(porte: PorteDonnees, fermeId: string, rappel: (d: readonly Decor[]) => void): () => void {
  const lus: Decor[][] = [[], [], []];
  const arrets = requetes(fermeId).map((r, i) =>
    porte.surveiller(r, (l) => {
      lus[i] = lisibles(l);
      rappel(lus.flat());
    }),
  );
  return () => {
    for (const arret of arrets) arret();
  };
}

/** Relit le décor d'un coup, après une écriture. */
export async function lireDecor(porte: PorteDonnees, fermeId: string): Promise<Decor[]> {
  const lus = await Promise.all(requetes(fermeId).map(async (r) => (await porte.lire<Ligne>(r.sql, r.parametres)).map(r.convertir)));
  return lisibles(lus.flat());
}

// ── Brouillon ────────────────────────────────────────────────────────────────────────────────────

/** Ce qui s'affiche : le lu recouvert par le brouillon, puis ce qui est neuf. */
export function decorAffiche(lus: readonly Decor[], brouillon: BrouillonDecor): readonly Decor[] {
  if (brouillon.size === 0) return lus;
  const connus = new Set(lus.map((d) => d.id));
  return lisibles([...lus.map((d) => (brouillon.has(d.id) ? (brouillon.get(d.id) ?? null) : d)), ...[...brouillon].flatMap(([id, d]) => (connus.has(id) ? [] : [d]))]);
}

/** Ce que « Enregistrer » créera : arbres, surfaces et chemins du brouillon qui ne sont pas encore dans la ferme. */
export function decorNouveau(lus: readonly Decor[], brouillon: BrouillonDecor): { readonly arbres: number; readonly surfaces: number; readonly chemins: number } {
  const connus = new Set(lus.map((d) => d.id));
  const neufs = lisibles([...brouillon.values()]).filter((d) => !connus.has(d.id));
  return { arbres: neufs.filter(estArbre).length, surfaces: neufs.filter(estSurface).length, chemins: neufs.filter(estChemin).length };
}

/** L'arbre déplacé au brouillon (au millimètre). */
export function deplacerArbre(affiches: readonly Decor[], brouillon: BrouillonDecor, id: string, centre: Point): BrouillonDecor {
  const d = affiches.find((x) => x.id === id);
  return d === undefined || !estArbre(d) ? brouillon : new Map(brouillon).set(id, { ...d, centre: point(centre) });
}

const valeursArbre = (a: Arbre) => ({ x_m: mm(a.centre.x), y_m: mm(a.centre.y), rayon_m: mm(a.rayonM), hauteur_m: mm(a.hauteurM), sorte: a.sorte, groupe: a.groupe });
const valeursSurface = (s: Surface) => ({ genre: s.genre, nom: s.nom, contour: s.contour.map(point) });

const valeursChemin = (c: CheminPose) => ({ nom: c.nom, points: c.points.map(point), largeur_m: mm(c.largeurM), nature: c.nature });

/** Les seules colonnes qui changent ; toutes pour une création. */
function difference<T extends object>(avant: T | null, apres: T): Partial<T> {
  if (avant === null) return apres;
  const lues = new Map<string, unknown>(Object.entries(avant));
  return Object.fromEntries(Object.entries(apres).filter(([c, v]) => JSON.stringify(v) !== JSON.stringify(lues.get(c)))) as Partial<T>;
}

/** Les écritures du brouillon : créations, changements (colonnes modifiées seulement) et retraits (suppression douce). */
export function changementsDuDecor(lus: readonly Decor[], brouillon: BrouillonDecor): ChangementPlacement[] {
  if (brouillon.size === 0) return [];
  const parId = new Map(lus.map((d) => [d.id, d]));
  return [...brouillon].flatMap(([id, d]): ChangementPlacement[] => {
    const avant = parId.get(id) ?? null;
    if (d === null) return avant === null ? [] : [{ sorte: estSurface(avant) ? 'surface_plan' : estArbre(avant) ? 'arbre' : 'chemin', id, valeurs: { supprime_le: new Date().toISOString() } }];
    if (estSurface(d)) {
      const valeurs = difference(avant !== null && estSurface(avant) ? valeursSurface(avant) : null, valeursSurface(d));
      return Object.keys(valeurs).length === 0 ? [] : [{ sorte: 'surface_plan', id, valeurs }];
    }
    if (!estArbre(d)) {
      const valeurs = difference(avant !== null && estChemin(avant) ? valeursChemin(avant) : null, valeursChemin(d));
      return Object.keys(valeurs).length === 0 ? [] : [{ sorte: 'chemin', id, valeurs }];
    }
    const valeurs = difference(avant !== null && estArbre(avant) ? valeursArbre(avant) : null, valeursArbre(d));
    return Object.keys(valeurs).length === 0 ? [] : [{ sorte: 'arbre', id, valeurs }];
  });
}

// ── Affichage ────────────────────────────────────────────────────────────────────────────────────

/** Diamètre minimal dessiné (px) : un arbuste se touche encore de loin. */
const DIAMETRE_MIN_PX = 14;

const nomArbre = (a: Arbre): string => `${LIBELLES_SORTE[a.sorte]}${a.groupe === null ? '' : `, ${a.groupe}`}`;

/** Un arbre vu du ciel ; mémorisé : glisser l'un d'eux ne redessine pas les 2 000 autres. */
const FormeArbre = memo(function FormeArbre({ a, mpp, choisi, mobile }: { readonly a: Arbre; readonly mpp: number; readonly choisi: boolean; readonly mobile: boolean }): ReactElement {
  const d = Math.max(DIAMETRE_MIN_PX, (2 * a.rayonM) / mpp);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={choisi}
      aria-label={nomArbre(a)}
      data-testid="arbre"
      data-id={a.id}
      data-x={a.centre.x}
      data-y={a.centre.y}
      data-rayon={a.rayonM}
      data-hauteur={a.hauteurM}
      data-sorte={a.sorte}
      className={`pl-forme pl-arbre${choisi ? ' pl-choisi' : ''}${mobile ? ' pl-mobile' : ''}`}
      style={{ left: a.centre.x / mpp - d / 2, top: -a.centre.y / mpp - d / 2, width: d, height: d, touchAction: 'none' }}
    />
  );
});

/** Un arbre tel que les gestes de l'éditeur le déplacent : un point, jamais tourné ni redimensionné. */
interface ObjetArbre {
  readonly sorte: 'arbre';
  readonly id: string;
  readonly libelle: string;
  readonly rect: RectanglePlace;
  readonly repere: null;
}
const objetArbre = (a: Arbre): ObjetArbre => ({ sorte: 'arbre', id: a.id, libelle: '', rect: { centre: a.centre, orientationDeg: 0, longueurM: 1, largeurM: 1 }, repere: null });

export interface ProprietesCoucheDecor {
  readonly decor: readonly Decor[];
  /** L'origine du plan à l'écran, et l'échelle : le calque se déplace d'un bloc avec la carte. */
  readonly origine: Point;
  readonly mpp: number;
  readonly choisi: string | null;
  readonly edition: boolean;
  /** Une pose ou un tracé est en cours : les touchers vont à la carte. */
  readonly inerte: boolean;
  /** Un doigt ou la souris se pose sur un arbre (déplacé comme un bâtiment), ou sur une surface ou un chemin (un tap la choisit, un glissé déplace la carte). */
  readonly surArbre: (e: PointerEvent<HTMLElement>, a: ObjetArbre, geste: 'deplacer', cote: null) => void;
  readonly surSurface: (e: PointerEvent<HTMLElement>, id: string) => void;
  readonly surFocus: (id: string) => void;
  readonly surTouche: (e: KeyboardEvent<HTMLElement>, a: ObjetArbre) => void;
}

/** Les couleurs des jetons, données à la feuille de style (--chemin-route, --chemin-axe…). */
const VARIABLES_CHEMIN = Object.fromEntries(Object.entries(COULEURS_CHEMIN).map(([n, c]) => [`--chemin-${n}`, c])) as CSSProperties;
/** Pixels : au plus la largeur d'un passage (un trait fin), et la surface qui se touche autour d'un chemin étroit. */
const TRAIT_PISTE_PX = 3;

/** T133 : une route (avec son axe en pointillés), un chemin ou un passage, à sa largeur au sol. */
function TraceChemin({ c, mpp, choisi }: { readonly c: CheminPose; readonly mpp: number; readonly choisi: boolean }): ReactElement {
  const points = c.points.map((p) => `${String(p.x / mpp)},${String(-p.y / mpp)}`).join(' ');
  const largeur = Math.max(2, c.largeurM / mpp);
  return (
    <>
      <polyline
        role="button"
        tabIndex={0}
        aria-pressed={choisi}
        aria-label={c.nom ?? (c.nature === 'chemin' ? 'Chemin' : LIBELLES_NATURE[c.nature])}
        data-testid="chemin"
        data-id={c.id}
        data-points={c.points.length}
        data-largeur={c.largeurM}
        data-nature={c.nature}
        className={`pl-chemin pl-chemin-${c.nature}${choisi ? ' pl-chemin-choisi' : ''}`}
        strokeWidth={c.nature === 'piste' ? Math.min(TRAIT_PISTE_PX, largeur) : largeur}
        points={points}
      />
      {c.nature === 'route' && <polyline data-testid="axe-chemin" data-id={c.id} className="pl-chemin-axe" points={points} />}
    </>
  );
}
/** Le dessin des chemins : passages, puis chemins, puis routes (la route passe par-dessus aux jonctions). */
const ordreDessin = (l: readonly Decor[]): CheminPose[] => l.filter(estChemin).sort((a, b) => NATURES_CHEMIN.indexOf(b.nature) - NATURES_CHEMIN.indexOf(a.nature));

/** Bassins et cours, chemins, puis arbres, sous les planches et les bâtiments. */
export function CoucheDecor({ decor, origine, mpp, choisi, edition, inerte, surArbre, surSurface, surFocus, surTouche }: ProprietesCoucheDecor): ReactElement | null {
  const contenu = useMemo(
    () => (
      <>
        <svg className="pl-decor-surfaces" width={1} height={1} style={VARIABLES_CHEMIN}>
          {decor.filter(estSurface).map((s) => (
            <polygon
              key={s.id}
              role="button"
              tabIndex={0}
              aria-pressed={choisi === s.id}
              aria-label={`${LIBELLES_GENRE[s.genre]} : ${s.nom}`}
              data-testid="surface-plan"
              data-id={s.id}
              data-genre={s.genre}
              data-points={s.contour.length}
              className={`pl-surface pl-${s.genre}${choisi === s.id ? ' pl-contour-choisi' : ''}`}
              {...(s.genre === 'bassin' ? { fill: COULEURS_REPERE_VANNE.fond } : {})}
              points={s.contour.map((p) => `${String(p.x / mpp)},${String(-p.y / mpp)}`).join(' ')}
            />
          ))}
          {ordreDessin(decor).map((c) => (
            <TraceChemin key={c.id} c={c} mpp={mpp} choisi={choisi === c.id} />
          ))}
        </svg>
        {decor.map((a) => (!estArbre(a) ? null : <FormeArbre key={a.id} a={a} mpp={mpp} choisi={choisi === a.id} mobile={edition} />))}
      </>
    ),
    [decor, mpp, choisi, edition],
  );
  if (decor.length === 0) return null;
  /** L'élément du décor sous l'événement (un seul écouteur pour tout le calque). */
  const vise = (e: SyntheticEvent): Decor | undefined => {
    const id = e.target instanceof Element ? e.target.getAttribute('data-id') : null;
    return decor.find((d) => d.id === id);
  };
  return (
    <div
      className={`pl-decor${inerte ? ' pl-decor-inerte' : ''}`}
      style={{ left: origine.x, top: origine.y }}
      onPointerDown={(e) => {
        const d = inerte ? undefined : vise(e);
        if (d === undefined) return;
        if (estArbre(d)) {
          surArbre(e, objetArbre(d), 'deplacer', null);
          return;
        }
        e.stopPropagation();
        surSurface(e, d.id);
      }}
      onFocus={(e) => {
        const d = vise(e);
        if (d !== undefined && d.id !== choisi) surFocus(d.id);
      }}
      onKeyDown={(e) => {
        const d = vise(e);
        if (d !== undefined && estArbre(d)) surTouche(e, objetArbre(d));
      }}
    >
      {contenu}
    </div>
  );
}

// ── Réglages de l'élément choisi ─────────────────────────────────────────────────────────────────

export function ChoixSorte({ valeur, desactive, surChange }: { readonly valeur: SorteArbre; readonly desactive: boolean; readonly surChange: (s: SorteArbre) => void }): ReactElement {
  return (
    <label className="pl-champ">
      <span>Sorte</span>
      <select
        aria-label="Sorte"
        value={valeur}
        disabled={desactive}
        onChange={(e) => {
          surChange(e.target.value as SorteArbre);
        }}
      >
        {SORTES_ARBRE.map((s) => (
          <option key={s} value={s}>
            {LIBELLES_SORTE[s]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** T133 : la nature d'un chemin, au tracé (./chemins.tsx) comme sur un chemin posé. */
export function ChoixNature({ valeur, surChange }: { readonly valeur: NatureChemin; readonly surChange: (n: NatureChemin) => void }): ReactElement {
  return (
    <label className="pl-champ">
      <span>Nature du chemin</span>
      <select
        aria-label="Nature du chemin"
        value={valeur}
        onChange={(e) => {
          surChange(natureDeChemin(e.target.value) ?? 'chemin');
        }}
      >
        {NATURES_CHEMIN.map((n) => (
          <option key={n} value={n}>
            {LIBELLES_NATURE[n]}
          </option>
        ))}
      </select>
    </label>
  );
}

export interface ProprietesPanneauDecor {
  readonly d: Decor;
  readonly edition: boolean;
  /** T61 : les chemins se tracent, se règlent et se retirent sur ordinateur seulement. */
  readonly ordinateur: boolean;
  readonly outils: { readonly Champ: (p: ProprietesChamp) => ReactElement };
  readonly maj: (f: (avant: BrouillonDecor) => BrouillonDecor) => void;
}

/** L'arbre, la surface ou le chemin choisis : leurs mesures, et « Retirer » (au brouillon : « Enregistrer » l'écrit). */
export function PanneauDecor({ d, edition: enEdition, ordinateur, outils: { Champ }, maj }: ProprietesPanneauDecor): ReactElement {
  const edition = enEdition && (ordinateur || estSurface(d) || estArbre(d));
  const changer = (apres: Decor | null): void => {
    maj((avant) => new Map(avant).set(d.id, apres));
  };
  const retirer = edition && (
    <button
      type="button"
      className="pl-bouton"
      onClick={() => {
        changer(null);
      }}
    >
      {estSurface(d) ? 'Retirer cette surface' : estArbre(d) ? 'Retirer cet arbre' : d.nature === 'route' ? 'Retirer cette route' : d.nature === 'piste' ? 'Retirer ce passage' : 'Retirer ce chemin'}
    </button>
  );
  if (estSurface(d)) {
    return (
      <>
        <h3>{d.nom}</h3>
        <p className="pl-aide">{`${LIBELLES_GENRE[d.genre]}, ${String(d.contour.length)} points. Ce n’est pas une zone de culture.`}</p>
        {retirer}
      </>
    );
  }
  if (!estArbre(d)) {
    return (
      <div data-testid="chemin-fiche" data-id={d.id} className="pl-parcelle">
        <h3>{d.nom ?? 'Chemin'}</h3>
        <p className="pl-aide">{`${edition ? '' : `${LIBELLES_NATURE[d.nature]}, `}${String(d.largeurM).replace('.', ',')} m de large.`}</p>
        {edition && (
          <ChoixNature
            valeur={d.nature}
            surChange={(nature) => {
              changer({ ...d, nature });
            }}
          />
        )}
        {retirer}
      </div>
    );
  }
  return (
    <>
      <h3>{nomArbre(d)}</h3>
      <ChoixSorte
        valeur={d.sorte}
        desactive={!edition}
        surChange={(sorte) => {
          changer({ ...d, sorte });
        }}
      />
      <Champ etiquette="Rayon de couronne (m)" valeur={d.rayonM} desactive={!edition} surChange={(rayonM) => { changer({ ...d, rayonM }); }} />
      <Champ etiquette="Hauteur (m)" valeur={d.hauteurM} desactive={!edition} surChange={(hauteurM) => { changer({ ...d, hauteurM }); }} />
      {retirer}
    </>
  );
}
