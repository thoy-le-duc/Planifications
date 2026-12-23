/**
 * T127 : l'emprise réelle d'une serre. La seule règle « dans la serre » (`dansLaSerre`) est ici : les bandes continues
 * (`bandesContinues`), une chapelle d'un bout à l'autre de ce qu'elle couvre d'un tenant. Une allée est dedans, chapelle par chapelle, si
 * les deux cases qui la bordent la touchent. Tout ce qui dessine, touche ou contrôle l'emprise d'une serre part de ces bandes.
 */
import { casesDeSerre, formeDetaillee, reunirCases, type Etendue, type FormeDetaillee, type GrilleSerre } from './cases.ts';

/** Une chapelle couverte d'un tenant, allées comprises : `debut` et `fin` en mètres dans le repère du bâtiment. */
export interface BandeContinue extends Etendue {
  readonly chapelle: number;
}

/** Tolérance des bords (m) : l'imprécision des flottants. */
const EPSILON_M = 1e-6;

/**
 * Jusqu'à 20 cm du bout de son tronçon, une case touche l'allée (en millimètres) : un relevé ne tombe pas au centimètre, et quelques
 * centimètres de moins ne font pas un trou dans le toit. Au-delà, la chapelle est vraiment raccourcie.
 */
export const TOUCHE_ALLEE_MM = 200;

/** Les bandes d'une forme, en millimètres : deux cases qui touchent toutes deux une allée ne font qu'une bande, allée comprise. */
export function bandesDeForme({ troncons, cases }: FormeDetaillee): BandeContinue[] {
  const bandes: BandeContinue[] = [];
  (cases[0] ?? []).forEach((_, c) => {
    troncons.forEach((t, i) => {
      const k = cases[i]?.[c];
      if (k == null) return;
      const derniere = bandes.at(-1);
      const precedent = troncons[i - 1];
      const suit = derniere?.chapelle === c + 1 && precedent !== undefined && cases[i - 1]?.[c] != null && k.debut - t.debut <= TOUCHE_ALLEE_MM && precedent.fin - derniere.fin <= TOUCHE_ALLEE_MM;
      if (suit) bandes.pop();
      bandes.push({ chapelle: c + 1, debut: suit ? derniere.debut : k.debut, fin: k.fin });
    });
  });
  return bandes;
}

/** Les bandes de la serre, chapelle par chapelle (mètres, repère du bâtiment). Sans détail : toute la longueur. */
export function bandesContinues(serre: GrilleSerre): BandeContinue[] {
  const f = formeDetaillee(serre);
  const demi = serre.longueurM / 2;
  if (f === null) return Array.from({ length: serre.nbChapelles ?? 1 }, (_, c) => ({ chapelle: c + 1, debut: -demi, fin: demi }));
  return bandesDeForme(f).map((b) => ({ chapelle: b.chapelle, debut: b.debut / 1000 - demi, fin: b.fin / 1000 - demi }));
}

/** Ce point (repère du bâtiment) est-il dans la serre ? Bords compris ; la découpe et une allée bordée d'un seul côté sont dehors. */
export function dansLaSerre(serre: GrilleSerre, point: { readonly x: number; readonly y: number }): boolean {
  const largeur = serre.largeurM / (serre.nbChapelles ?? 1);
  return bandesContinues(serre).some(
    (b) => Math.abs(point.x + serre.largeurM / 2 - (b.chapelle - 0.5) * largeur) <= largeur / 2 + EPSILON_M && point.y >= b.debut - EPSILON_M && point.y <= b.fin + EPSILON_M,
  );
}

/**
 * Le tour de l'emprise, en sens antihoraire, et les bandes qu'il n'atteint pas (la serre est alors en morceaux : un coin ne fait pas un
 * contact). x compte des chapelles depuis l'ouest, y est dans l'unité des bandes. Le tour part de la bande la plus à l'ouest et entre
 * dans chaque voisine par le bord commun ; une cour intérieure est rejointe par une fente d'épaisseur nulle.
 */
export function tourDesBandes(bandes: readonly BandeContinue[]): { readonly points: readonly (readonly [number, number])[]; readonly isolees: readonly BandeContinue[] } {
  const [premiere] = bandes;
  if (premiere === undefined) return { points: [], isolees: [] };
  const vues = new Set([premiere]);
  const points: (readonly [number, number])[] = [];
  const ajouter = (x: number, y: number): void => {
    const [a, b] = [points.at(-2), points.at(-1)];
    if (b?.[0] === x && b[1] === y) return;
    // Un point au milieu d'un côté ne sert à rien.
    if (a !== undefined && b !== undefined && ((a[0] === x && b[0] === x) || (a[1] === y && b[1] === y))) points.pop();
    points.push([x, y]);
  };
  /** Un bord de la bande, de `de` à `a` : l'est (sens 1, vers le nord) ou l'ouest (sens −1, vers le sud). */
  const longer = (b: BandeContinue, sens: 1 | -1, de: number, a: number): void => {
    const x = sens > 0 ? b.chapelle : b.chapelle - 1;
    ajouter(x, de);
    const voisines = bandes.filter((n) => n.chapelle === b.chapelle + sens).sort((n, m) => sens * (n.debut - m.debut));
    for (const n of voisines) {
      const bas = Math.max(n.debut, b.debut);
      const haut = Math.min(n.fin, b.fin);
      const [entree, sortie, loin, bout] = sens > 0 ? [bas, haut, n.debut, n.fin] : [haut, bas, n.fin, n.debut];
      if (haut <= bas || vues.has(n) || sens * (entree - de) < 0 || sens * (a - sortie) < 0) continue;
      vues.add(n);
      ajouter(x, entree);
      const retour = sens > 0 ? -1 : 1;
      longer(n, retour, entree, loin);
      longer(n, sens, loin, bout);
      longer(n, retour, bout, sortie);
    }
    ajouter(x, a);
  };
  ajouter(premiere.chapelle - 1, premiere.debut);
  longer(premiere, 1, premiere.debut, premiere.fin);
  longer(premiere, -1, premiere.fin, premiere.debut);
  points.pop();
  return { points, isolees: bandes.filter((b) => !vues.has(b)) };
}

/** L'emprise réelle d'une serre en grille détaillée (mètres, repère du bâtiment, sens antihoraire) ; null : c'est son rectangle. */
export function contourDeSerre(serre: GrilleSerre): { x: number; y: number }[] | null {
  if (formeDetaillee(serre) === null) return null;
  const largeur = serre.largeurM / (serre.nbChapelles ?? 1);
  return tourDesBandes(bandesContinues(serre)).points.map(([x, y]) => ({ x: x * largeur - serre.largeurM / 2, y }));
}

/** Ce qu'un dessin a besoin de savoir d'une grande serre découpée ; null : son rectangle suffit. */
export interface EmpriseDeSerre {
  readonly bandes: readonly BandeContinue[];
  readonly contour: readonly { readonly x: number; readonly y: number }[];
  /** Les bandes voisines de même étendue réunies : le moins de rectangles qui couvrent l'emprise. */
  readonly parties: readonly (Etendue & { readonly chapelleDebut: number; readonly chapelleFin: number })[];
}
export function empriseDeSerre(serre: GrilleSerre): EmpriseDeSerre | null {
  const contour = contourDeSerre(serre);
  if (contour === null) return null;
  const bandes = bandesContinues(serre);
  const parties: { chapelleDebut: number; chapelleFin: number; debut: number; fin: number }[] = [];
  for (const { chapelle, debut, fin } of bandes) {
    const voisine = parties.find((q) => q.chapelleFin === chapelle - 1 && q.debut === debut && q.fin === fin);
    if (voisine === undefined) parties.push({ chapelleDebut: chapelle, chapelleFin: chapelle, debut, fin });
    else voisine.chapelleFin = chapelle;
  }
  return { bandes, contour, parties };
}

/** Le rectangle d'une zone dans la serre (mètres, repère du bâtiment). */
export interface PlaceDeZone {
  readonly centre: { readonly x: number; readonly y: number };
  readonly longueurM: number;
  readonly largeurM: number;
}

/**
 * La place d'une zone posée sur ces chapelles d'un tronçon (comptées de 1) d'une serre à grille : la longueur que toutes ses cases ont en
 * commun. null : une case manque ou est hors de la grille, ou les cases ne se font pas face.
 */
export function placeDansLaGrille(serre: GrilleSerre, debut: number, fin: number, troncon: number): PlaceDeZone | null {
  const siennes = casesDeSerre(serre, []).cases.filter((c) => c.troncon === troncon && c.chapelle >= debut && c.chapelle <= fin);
  const place = siennes.length === fin - debut + 1 ? reunirCases(siennes) : null;
  return place === null ? null : { centre: place.centre, longueurM: place.longueurM, largeurM: place.largeurM };
}
