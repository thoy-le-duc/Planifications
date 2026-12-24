/**
 * T112 : regrouper des serres en un module (docs/backlog/T112-serre-module.md, règles 1 à 3). Plusieurs serres alignées (même
 * orientation, même largeur de chapelle) deviennent un seul bâtiment qui les englobe, avec sa grille : chapelles, tronçons, et une
 * largeur d'allée déduite des écarts réels. Les zones à planches gardent leur id (donc leurs planches et leur historique) et passent
 * sous la zone du module, chacune sur sa case ou sur un groupe de chapelles. Pur : des lignes de la ferme, jamais de mutation, ni
 * base, ni réseau, ni horloge.
 *
 * T127 : les serres se posent côte à côte ET bout à bout sur une même grille. Chaque case garde sa vraie longueur ; un tronçon va du début
 * de sa première case à la fin de sa dernière, une allée est l'espace entre deux tronçons. Si les tronçons et les allées sont égaux et
 * qu'aucune case ne manque, la grille est simple (les trois nombres) ; sinon le bâtiment porte son détail (./grille-detail.ts).
 * Conditions : les chapelles tombent les unes en face des autres sans vide entre elles, au moins une serre tient chaque tronçon d'un bout
 * à l'autre, et la serre est d'un seul tenant. Un refus nomme la serre qui gêne.
 * Une chapelle qui s'arrête à 20 cm au plus du bout de son tronçon garde sa vraie longueur mais touche l'allée (./grille-emprise.ts) : elle
 * n'est ni annoncée raccourcie, ni découverte au-dessus de l'allée.
 * Tolérance : 1 cm sur les positions et longueurs, 1 mm sur la largeur de chapelle, 0,01° sur l'orientation (au demi-tour près : une
 * serre posée tête-bêche a le même axe ; ses cases sont replacées par leur position réelle).
 *
 * Repère du module (celui des bandes et des cases, ./cases.ts) : origine au centre, x dans la largeur, y dans la longueur ; chapelle 1
 * côté x négatif, tronçon 1 côté y négatif.
 */
import type { SousZoneDeSerre } from './bandes.ts';
import { GRILLE_SERRE, casesDeSerre, comparerNoms, dimensionsGrille, enMm, formeDetaillee, type CaseSerre } from './cases.ts';
import type { ExceptionDeCase, GrilleDetail } from './grille-detail.ts';
import { TOUCHE_ALLEE_MM, bandesDeForme, placeDansLaGrille, tourDesBandes } from './grille-emprise.ts';
import { alleeMoyenne, validerGrilleDetail } from './grille-regles.ts';
import { depuisRepereZone, versRepereZone, type RepereZone } from './repere.ts';
import { PLAFONDS_BATIMENT } from './validation.ts';

export interface PointModule {
  readonly x: number;
  readonly y: number;
}

/** Un bâtiment de la ferme (repère de la ferme : x vers l'est, y vers le nord, cap de la longueur depuis le nord). */
export interface BatimentPourModule {
  readonly id: string;
  readonly nom: string;
  readonly centre: PointModule;
  readonly orientationDeg: number;
  readonly longueurM: number;
  readonly largeurM: number;
  readonly hauteurM: number;
  readonly nbChapelles: number | null;
  readonly nbTroncons: number | null;
  readonly largeurAlleeM: number | null;
  /** T127 : la forme détaillée ; omise ou nulle pour une grille simple. */
  readonly grilleDetail?: GrilleDetail | null;
  /** T128 : la couverture telle que lue, comparée sans être interprétée ; omise ou nulle : l'aspect d'avant. */
  readonly couverture?: string | null;
  readonly zoneId: string | null;
}

export interface ZonePourModule {
  readonly id: string;
  readonly nom: string;
  readonly parentId: string | null;
  /** T127 : la place de la zone dans la serre de sa parente, si elle en a une (une serre déjà regroupée se regroupe encore). */
  readonly chapelleDebut?: number | null;
  readonly chapelleFin?: number | null;
  readonly troncon?: number | null;
}

/** Lignes non supprimées de la ferme ouverte. */
export interface FermePourModule {
  readonly batiments: readonly BatimentPourModule[];
  readonly zones: readonly ZonePourModule[];
}

/** Une zone du module : sa case, ou un groupe de chapelles d'un tronçon (comptés de 1). */
export interface ZoneDuModule {
  readonly id: string;
  readonly parentId: string;
  readonly chapelleDebut: number;
  readonly chapelleFin: number;
  readonly troncon: number;
}

export interface ModuleCree {
  /** Le module : id et zoneId donnés, orientation des serres, dimensions englobantes, la plus grande hauteur, grille déduite. */
  readonly batiment: BatimentPourModule;
  /** La zone abritée par le module (nouvelle), sous la parente commune des zones des serres regroupées, ou sans parente. */
  readonly zoneModule: ZonePourModule;
  /** Les zones gardées (même id), sous la zone du module, tronçon par tronçon puis chapelle par chapelle. */
  readonly zones: readonly ZoneDuModule[];
  /** Les serres regroupées. */
  readonly batimentsRetires: readonly string[];
  /** Les zones abritantes vidées de leurs sous-zones (elles n'abritent plus rien). */
  readonly zonesRetirees: readonly string[];
  /**
   * Pour l'aperçu : « 3 serres regroupées : 6 chapelles × 3 tronçons, allées de 4,70 m, 18 zones », ou (T127) « 10 serres : 13 chapelles,
   * 2 tronçons de 118,1 et 177,9 m, allée de 4,80 m, découpe de 3 chapelles, 1 chapelle raccourcie, 10 zones ».
   */
  readonly resume: string;
  /** Les lignes d'avant, telles quelles : serres retirées, zones retirées et zones déplacées (pour annuler). */
  readonly avant: { readonly batiments: readonly BatimentPourModule[]; readonly zones: readonly ZonePourModule[] };
}

export type ResultatModule = ({ readonly ok: true } & ModuleCree) | { readonly ok: false; readonly refus: string };

/** Tolérance sur les positions et les longueurs (m). */
const TOLERANCE_M = 0.01;
/** Tolérance sur l'orientation (degrés). */
const TOLERANCE_DEG = 0.01;

/** Au millimètre ; `+ 0` efface le zéro négatif. */
const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const proches = (a: number, b: number, tol = TOLERANCE_M): boolean => Math.abs(a - b) <= tol;
/** Au centième, format français (virgule) ; `+ 0` efface le zéro négatif (jamais « -0 »). */
const fr = (v: number): string => String(Math.round(v * 100) / 100 + 0).replace('.', ',');
/** Des mètres pour le résumé : toujours deux décimales, virgule (« 4,70 »), jamais « -0,00 ». */
function metres(v: number): string {
  const c = Math.round(Math.abs(v) * 100);
  return `${v < 0 && c > 0 ? '-' : ''}${String(Math.floor(c / 100))},${String(c % 100).padStart(2, '0')}`;
}
const pluriel = (n: number, un: string, plusieurs = `${un}s`): string => `${String(n)} ${n > 1 ? plusieurs : un}`;
const refuser = (refus: string): ResultatModule => ({ ok: false, refus });

/** Écart d'orientation ramené au demi-tour : 0 pour deux caps opposés. */
function ecartAngulaire(a: number, b: number): number {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
}

const nomme = (s: Serre): string => `« ${s.b.nom} »`;

interface Serre {
  readonly b: BatimentPourModule;
  readonly chapelles: number;
  readonly troncons: number;
  readonly largeurChapelle: number;
  /** Centre dans le repère de la première serre choisie. */
  readonly u: number;
  readonly v: number;
}

/**
 * Regroupe les serres `batimentIds` en un module `module` (identifiants neufs du bâtiment et de sa zone). Rend ce qui sera écrit, ou un
 * refus en une phrase claire (rien n'est écrit).
 */
export function regrouperEnModule(
  ferme: FermePourModule,
  batimentIds: readonly string[],
  module: { readonly nom: string; readonly batimentId: string; readonly zoneId: string },
): ResultatModule {
  const ids = [...new Set(batimentIds)];
  if (ids.length < 2) return refuser('Choisissez au moins deux serres à regrouper.');
  const parId = new Map(ferme.batiments.map((b) => [b.id, b]));
  const choisis: BatimentPourModule[] = [];
  for (const id of ids) {
    const b = parId.get(id);
    if (b === undefined) return refuser('Une des serres choisies est introuvable dans cette ferme : rechargez le plan.');
    choisis.push(b);
  }
  if (parId.has(module.batimentId) || ferme.zones.some((z) => z.id === module.zoneId)) {
    return refuser('L’identifiant du module est déjà pris : réessayez.');
  }
  if (module.nom.trim() === '') return refuser('Donnez un nom au module.');

  // ── Chaque serre a une grille, la même orientation et la même largeur de chapelle ──
  const premiere = choisis[0];
  if (premiere === undefined) return refuser('Choisissez au moins deux serres à regrouper.');
  const repere: RepereZone = { centre: premiere.centre, orientationDeg: premiere.orientationDeg };
  const serres: Serre[] = [];
  for (const b of choisis) {
    const d = b.nbChapelles === null ? null : dimensionsGrille(b);
    if (b.nbChapelles === null || d === null) {
      return refuser(`« ${b.nom} » n’a pas de grille (nombre de chapelles) : renseignez-la dans sa fiche avant de la regrouper.`);
    }
    if (ecartAngulaire(b.orientationDeg, premiere.orientationDeg) > TOLERANCE_DEG) {
      return refuser(`« ${b.nom} » n’a pas la même orientation que « ${premiere.nom} » (${fr(b.orientationDeg)}° contre ${fr(premiere.orientationDeg)}°) : les serres d’un module sont parallèles.`);
    }
    const p = versRepereZone(repere, b.centre);
    serres.push({
      b,
      chapelles: b.nbChapelles,
      troncons: b.nbTroncons ?? 1,
      largeurChapelle: d.largeurChapelleM,
      u: p.x,
      v: p.y,
    });
  }
  const reference = serres[0];
  if (reference === undefined) return refuser('Choisissez au moins deux serres à regrouper.');
  for (const s of serres) {
    if (Math.abs(s.largeurChapelle - reference.largeurChapelle) > 0.0005) {
      return refuser(
        `La largeur de chapelle de « ${s.b.nom} » (${fr(s.largeurChapelle)} m) n’est pas celle de « ${reference.b.nom} » (${fr(reference.largeurChapelle)} m) : un module a des chapelles de même largeur.`,
      );
    }
  }

  // ── Toutes les cases sur une même grille ──
  const grille = assembler(serres, repere, reference.largeurChapelle);
  if ('refus' in grille) return refuser(grille.refus);

  // ── Le module ──
  const centre = depuisRepereZone(repere, grille.centre);
  const batiment: BatimentPourModule = {
    id: module.batimentId,
    nom: module.nom,
    centre,
    orientationDeg: premiere.orientationDeg,
    longueurM: grille.longueurM,
    largeurM: grille.largeurM,
    hauteurM: Math.max(...serres.map((s) => s.b.hauteurM)),
    nbChapelles: grille.chapelles,
    nbTroncons: grille.troncons,
    largeurAlleeM: grille.troncons > 1 ? grille.allee : null,
    ...(grille.detail === null ? {} : { grilleDetail: grille.detail }),
    // T128 : gardée si elle est la même partout, sinon vide (rien n'est deviné).
    ...(premiere.couverture != null && serres.every((s) => s.b.couverture === premiere.couverture) ? { couverture: premiere.couverture } : {}),
    zoneId: module.zoneId,
  };
  if (grille.chapelles > GRILLE_SERRE.chapellesMax || grille.troncons > GRILLE_SERRE.tronconsMax) {
    return refuser(`Le module aurait ${pluriel(grille.chapelles, 'chapelle')} et ${pluriel(grille.troncons, 'tronçon')} : c’est plus que ${String(GRILLE_SERRE.chapellesMax)} chapelles ou ${String(GRILLE_SERRE.tronconsMax)} tronçons.`);
  }
  if (batiment.longueurM > PLAFONDS_BATIMENT.longueurM || batiment.largeurM > PLAFONDS_BATIMENT.largeurM) {
    return refuser(
      `Le module ferait ${fr(batiment.longueurM)} × ${fr(batiment.largeurM)} m : un bâtiment fait ${String(PLAFONDS_BATIMENT.longueurM)} m de long et ${String(PLAFONDS_BATIMENT.largeurM)} m de large au plus.`,
    );
  }
  if (dimensionsGrille(batiment) === null) return refuser('La grille du module ne tient pas : vérifiez les dimensions des serres.');
  // ── Les zones gardées ──
  const enfants = new Map<string, ZonePourModule[]>();
  for (const z of ferme.zones) {
    if (z.parentId === null) continue;
    const liste = enfants.get(z.parentId);
    if (liste === undefined) enfants.set(z.parentId, [z]);
    else liste.push(z);
  }
  const parZone = new Map(ferme.zones.map((z) => [z.id, z]));
  // Une zone n'est abritée que par un bâtiment : deux serres choisies sur la même zone, c'est un plan à corriger d'abord.
  const abriteePar = new Map<string, Serre>();
  for (const s of serres) {
    if (s.b.zoneId === null) continue;
    const autre = abriteePar.get(s.b.zoneId);
    if (autre !== undefined) {
      const nom = parZone.get(s.b.zoneId)?.nom ?? s.b.zoneId;
      return refuser(`${nomme(autre)} et ${nomme(s)} abritent la même zone « ${nom} » : corrigez le plan avant de les regrouper.`);
    }
    abriteePar.set(s.b.zoneId, s);
  }
  // La zone du module prend la parente commune des zones abritées (sinon aucune) ; des parentes différentes : refus.
  const parentes = new Set<string | null>();
  for (const id of abriteePar.keys()) {
    const z = parZone.get(id);
    if (z !== undefined) parentes.add(z.parentId);
  }
  if (parentes.size > 1) {
    const noms = [...parentes].map((p) => (p === null ? 'aucune' : `« ${parZone.get(p)?.nom ?? p} »`));
    return refuser(`Les zones de ces serres n’ont pas la même zone parente (${noms.join(', ')}) : rangez-les sous la même avant de les regrouper.`);
  }
  const [parenteModule = null] = [...parentes];
  const zones: ZoneDuModule[] = [];
  const zonesRetirees: string[] = [];
  const deplacees: ZonePourModule[] = [];
  for (const s of serres) {
    const abritee = s.b.zoneId === null ? undefined : parZone.get(s.b.zoneId);
    if (abritee === undefined) continue;
    const filles: readonly SousZoneDeSerre[] = enfants.get(abritee.id) ?? [];
    if (filles.length === 0) {
      // La zone abritée devient une zone du module, sur toutes les chapelles de sa serre.
      if (s.troncons > 1) {
        return refuser(`« ${abritee.nom} » couvre ${pluriel(s.troncons, 'tronçon')} de « ${s.b.nom} » : découpez-la en cases avant de regrouper.`);
      }
      const siennes = grille.cases.filter((c) => c.serre === s);
      const place = tenir(batiment, siennes);
      if (place === null || siennes.length < s.chapelles) return refuser(`« ${abritee.nom} » couvre des chapelles absentes de « ${s.b.nom} » : découpez-la en cases avant de regrouper.`);
      zones.push({ id: abritee.id, parentId: module.zoneId, ...place });
      deplacees.push(abritee);
      continue;
    }
    // Une case par sous-zone, dans l'ordre naturel des noms (casesDeSerre), replacée par sa position réelle.
    const { cases, sansCase } = casesDeSerre(s.b, filles);
    if (sansCase.length > 0) {
      const noms = [...sansCase].sort(comparerNoms).map((z) => `« ${z.nom} »`);
      return refuser(`« ${s.b.nom} » a plus de zones que de cases (${noms.join(', ')} sans case) : agrandissez sa grille avant de regrouper.`);
    }
    for (const id of new Set(cases.map((c) => c.id))) {
      const fille = id === null ? undefined : parZone.get(id);
      if (fille === undefined) continue;
      const siennes = grille.cases.filter((k) => k.serre === s && cases.some((c) => c.id === id && c.chapelle === k.locale.chapelle && c.troncon === k.locale.troncon));
      const place = tenir(batiment, siennes);
      if (place === null) return refuser(`La zone « ${fille.nom} » de « ${s.b.nom} » ne tiendrait pas dans la serre regroupée : replacez-la avant de regrouper.`);
      zones.push({ id: fille.id, parentId: module.zoneId, ...place });
      deplacees.push(fille);
    }
    zonesRetirees.push(abritee.id);
  }
  zones.sort((a, b) => a.troncon - b.troncon || a.chapelleDebut - b.chapelleDebut || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const allee = grille.troncons > 1 && grille.allee > 0 ? `, allées de ${metres(grille.allee)} m` : '';
  const resume = grille.detail !== null ? resumeDetaille(serres.length, grille.chapelles, grille.detail, zones.length) : `${String(serres.length)} serres regroupées : ${pluriel(grille.chapelles, 'chapelle')} × ${pluriel(grille.troncons, 'tronçon')}${allee}, ${pluriel(zones.length, 'zone')}`;
  const retirees = new Set(zonesRetirees);
  return {
    ok: true,
    batiment,
    zoneModule: { id: module.zoneId, nom: module.nom, parentId: parenteModule },
    zones,
    batimentsRetires: serres.map((s) => s.b.id),
    zonesRetirees,
    resume,
    avant: {
      batiments: serres.map((s) => s.b),
      zones: [...ferme.zones.filter((z) => retirees.has(z.id)), ...deplacees],
    },
  };
}

/** « 118,1 et 177,9 », « 4,70, 5,00 et 8,00 » : les valeurs dans l'ordre, une seule fois si elles sont toutes égales. */
function valeurs(l: readonly number[], ecrire: (v: number) => string): string {
  const dites = new Set(l).size === 1 ? l.slice(0, 1).map(ecrire) : l.map(ecrire);
  return dites.length <= 1 ? dites.join('') : `${dites.slice(0, -1).join(', ')} et ${dites.at(-1) ?? ''}`;
}

/** L'aperçu d'une grille détaillée, en clair. */
function resumeDetaille(nbSerres: number, chapelles: number, d: GrilleDetail, nbZones: number): string {
  // À 20 cm près, une chapelle va d'un bout à l'autre : rien à en dire.
  const raccourcie = (e: ExceptionDeCase): boolean =>
    e.longueur_m > 0 && Math.max(enMm(e.debut_m), enMm(d.troncons_m[e.troncon - 1] ?? 0) - enMm(e.debut_m) - enMm(e.longueur_m)) > TOUCHE_ALLEE_MM;
  const compter = (absentes: boolean): number => {
    const vues = new Set<number>();
    for (const e of d.exceptions) if (absentes ? e.longueur_m === 0 : raccourcie(e)) for (let c = e.chapelle_debut; c <= e.chapelle_fin; c++) vues.add(c);
    return vues.size;
  };
  const [absentes, courtes] = [compter(true), compter(false)];
  const allees = d.allees_m.filter((a) => a > 0);
  const parties = [
    pluriel(chapelles, 'chapelle'),
    `${pluriel(d.troncons_m.length, 'tronçon')} de ${valeurs(d.troncons_m, fr)} m`,
    ...(allees.length === 0 ? [] : [`${allees.length > 1 ? 'allées' : 'allée'} de ${valeurs(allees, metres)} m`]),
    ...(absentes === 0 ? [] : [`découpe de ${pluriel(absentes, 'chapelle')}`]),
    ...(courtes === 0 ? [] : [pluriel(courtes, 'chapelle raccourcie', 'chapelles raccourcies')]),
    pluriel(nbZones, 'zone'),
  ];
  return `${pluriel(nbSerres, 'serre')} : ${parties.join(', ')}`;
}

/** Une case d'une serre choisie, dans le repère de la première serre, puis sa place dans la grille du module. */
interface CasePosee {
  readonly serre: Serre;
  /** La case dans la grille de sa serre. */
  readonly locale: CaseSerre;
  readonly u: number;
  readonly bas: number;
  readonly haut: number;
}
interface CaseDuModule extends CasePosee {
  readonly chapelle: number;
  readonly troncon: number;
}

/** Les chapelles et le tronçon d'une zone qui tient ces cases ; null si elles ne se suivent pas d'un tenant dans le module. */
function tenir(module: BatimentPourModule, cases: readonly CaseDuModule[]): Pick<ZoneDuModule, 'chapelleDebut' | 'chapelleFin' | 'troncon'> | null {
  const [premiere] = cases;
  if (premiere === undefined) return null;
  const chapelles = cases.map((c) => c.chapelle);
  const [chapelleDebut, chapelleFin, troncon] = [Math.min(...chapelles), Math.max(...chapelles), premiere.troncon];
  if (chapelleFin - chapelleDebut + 1 !== cases.length || cases.some((c) => c.troncon !== troncon)) return null;
  return placeDansLaGrille(module, chapelleDebut, chapelleFin, troncon) === null ? null : { chapelleDebut, chapelleFin, troncon };
}

interface GrilleModule {
  readonly chapelles: number;
  readonly troncons: number;
  readonly allee: number;
  /** Nul : grille simple. */
  readonly detail: GrilleDetail | null;
  readonly longueurM: number;
  readonly largeurM: number;
  /** Centre du module dans le repère de la première serre choisie. */
  readonly centre: PointModule;
  readonly cases: readonly CaseDuModule[];
}

/** Longueur commune de deux étendues ; négative : l'écart entre elles. */
const commun = (a0: number, a1: number, b0: number, b1: number): number => Math.min(a1, b1) - Math.max(a0, b0);

/** Pose les cases de toutes les serres sur une seule grille : chapelles par la largeur, tronçons par la longueur. */
function assembler(serres: readonly Serre[], repere: RepereZone, largeurChapelle: number): GrilleModule | { readonly refus: string } {
  const posees = serres.flatMap((serre) =>
    casesDeSerre(serre.b, []).cases.map((locale): CasePosee => {
      const p = versRepereZone(repere, depuisRepereZone({ centre: serre.b.centre, orientationDeg: serre.b.orientationDeg }, locale.centre));
      return { serre, locale, u: p.x, bas: p.y - locale.longueurM / 2, haut: p.y + locale.longueurM / 2 };
    }),
  );
  // Aucune serre sur une autre.
  for (const [i, a] of posees.entries()) {
    for (const b of posees.slice(i + 1)) {
      if (a.serre === b.serre) continue;
      const dx = largeurChapelle - Math.abs(a.u - b.u);
      const dy = commun(a.bas, a.haut, b.bas, b.haut);
      if (dx > TOLERANCE_M && dy > TOLERANCE_M) return { refus: `${nomme(a.serre)} et ${nomme(b.serre)} se chevauchent de ${fr(mm(Math.min(dx, dy)))} m.` };
    }
  }

  // ── Les chapelles : toutes en face les unes des autres ; la serre qui gêne est celle qui ne suit pas le plus grand nombre ──
  const bord = (s: Serre): number => s.u - s.b.largeurM / 2;
  const decalage = (a: Serre, b: Serre): number => {
    const d = bord(b) - bord(a);
    const n = Math.round(d / largeurChapelle);
    // Les largeurs de chapelle diffèrent d'un demi-millimètre au plus : de quoi dériver un peu sur toute la largeur.
    return Math.abs(d - n * largeurChapelle) <= TOLERANCE_M + 0.0005 * Math.abs(n) ? 0 : d - n * largeurChapelle;
  };
  const suivies = (a: Serre): number => serres.filter((b) => decalage(a, b) === 0).length;
  const guide = serres.reduce((m, s) => (suivies(s) > suivies(m) ? s : m));
  const detraque = serres.find((s) => decalage(guide, s) !== 0);
  if (detraque !== undefined) {
    return {
      refus: `${nomme(detraque)} n’est pas alignée avec ${nomme(guide)} : elle est décalée de ${fr(mm(Math.abs(decalage(guide, detraque))))} m dans la largeur. Les chapelles d’un module se suivent et se touchent, sans vide entre elles.`,
    };
  }
  const gauche = Math.min(...serres.map(bord));
  const droite = Math.max(...serres.map((s) => bord(s) + s.b.largeurM));
  const chapelles = Math.round((droite - gauche) / largeurChapelle);

  // ── Les tronçons : les cases qui se font face, de proche en proche ──
  const groupes: CasePosee[][] = [];
  let fin = -Infinity;
  for (const c of [...posees].sort((a, b) => a.bas - b.bas)) {
    const groupe = groupes.at(-1);
    if (groupe === undefined || c.bas >= fin - TOLERANCE_M) groupes.push([c]);
    else groupe.push(c);
    fin = Math.max(fin, c.haut);
  }
  const chapelleDe = (c: CasePosee): number => Math.round((c.u - gauche) / ((droite - gauche) / chapelles) - 0.5) + 1;
  const cases = groupes.flatMap((g, t) => g.map((c): CaseDuModule => ({ ...c, chapelle: chapelleDe(c), troncon: t + 1 })));
  const bornes: { readonly bas: number; readonly haut: number }[] = [];
  for (const [t, g] of groupes.entries()) {
    const siennes = cases.filter((c) => c.troncon === t + 1);
    for (const [i, a] of siennes.entries()) {
      const b = siennes.find((x, j) => j > i && x.chapelle === a.chapelle);
      if (b === undefined) continue;
      // Deux cases d'une même chapelle dans un seul tronçon : une autre serre leur fait face à toutes deux.
      const gene = g.find((x) => commun(x.bas, x.haut, a.bas, a.haut) > TOLERANCE_M && commun(x.bas, x.haut, b.bas, b.haut) > TOLERANCE_M);
      const deux = a.serre === b.serre ? `deux tronçons de ${nomme(a.serre)}` : `${nomme(a.serre)} et à ${nomme(b.serre)}, qui sont dans des tronçons différents`;
      return {
        refus: gene === undefined ? `${nomme(a.serre)} et ${nomme(b.serre)} se suivent, mais les serres voisines ne sont pas alignées sur les mêmes tronçons.` : `${nomme(gene.serre)} fait face à la fois à ${deux} : l’allée doit être au même endroit pour toutes les serres.`,
      };
    }
    const bas = Math.min(...g.map((c) => c.bas));
    const haut = Math.max(...g.map((c) => c.haut));
    if (!g.some((c) => proches(c.bas, bas, TOUCHE_ALLEE_MM / 1000 + 0.0005) && proches(c.haut, haut, TOUCHE_ALLEE_MM / 1000 + 0.0005))) {
      const [a, b] = [g.find((c) => c.bas === bas), g.find((c) => c.haut === haut)];
      const noms = [a, b].flatMap((c) => (c === undefined ? [] : [nomme(c.serre)]));
      return { refus: `${noms.join(' et ')} sont côte à côte mais ne sont pas alignées : l’une commence avant, l’autre finit après. Au moins une serre doit tenir le tronçon d’un bout à l’autre.` };
    }
    bornes.push({ bas, haut });
  }
  const bas = bornes[0]?.bas ?? 0;
  const haut = bornes.at(-1)?.haut ?? 0;
  const troncons = bornes.length;
  const commune = { chapelles, troncons, largeurM: mm(droite - gauche), centre: { x: (gauche + droite) / 2, y: (bas + haut) / 2 }, cases };

  // ── Grille simple : tout est égal (au centimètre) et aucune case ne manque ──
  const ecarts = bornes.slice(1).map((b, i) => Math.max(0, b.bas - (bornes[i]?.haut ?? b.bas)));
  const etalees = (l: readonly number[]): boolean => l.length > 0 && Math.max(...l) - Math.min(...l) > TOLERANCE_M;
  const entiere = (c: CaseDuModule): boolean => proches(c.bas, bornes[c.troncon - 1]?.bas ?? NaN) && proches(c.haut, bornes[c.troncon - 1]?.haut ?? NaN);
  if (cases.length === chapelles * troncons && cases.every(entiere) && !etalees(bornes.map((b) => b.haut - b.bas)) && !etalees(ecarts)) {
    const allee = ecarts.length === 0 ? 0 : mm(ecarts.reduce((t, x) => t + x, 0) / ecarts.length);
    return { ...commune, allee, detail: null, longueurM: mm(haut - bas) };
  }

  // ── Grille détaillée, en millimètres entiers depuis le bout sud ──
  const bords: { readonly debut: number; readonly fin: number }[] = [];
  for (const b of bornes) bords.push({ debut: Math.max(enMm(b.bas - bas), bords.at(-1)?.fin ?? 0), fin: enMm(b.haut - bas) });
  const exceptions: ExceptionDeCase[] = [];
  bords.forEach((b, t) => {
    for (let c = 1; c <= chapelles; c++) {
      const k = cases.find((x) => x.troncon === t + 1 && x.chapelle === c);
      if (k !== undefined && entiere(k)) continue;
      const borne = bornes[t];
      const debut = k === undefined || borne === undefined || proches(k.bas, borne.bas) ? 0 : enMm(k.bas - bas) - b.debut;
      const bout = k === undefined || borne === undefined ? 0 : proches(k.haut, borne.haut) ? b.fin - b.debut : enMm(k.haut - bas) - b.debut;
      exceptions.push({ troncon: t + 1, chapelle_debut: c, chapelle_fin: c, debut_m: debut / 1000, longueur_m: (bout - debut) / 1000 });
    }
  });
  const alleesMm = bords.slice(1).map((b, i) => b.debut - (bords[i]?.fin ?? 0));
  const allee = alleeMoyenne(alleesMm) / 1000;
  const longueurM = (bords.at(-1)?.fin ?? 0) / 1000;
  const serre = { longueurM, largeurM: commune.largeurM, nbChapelles: chapelles, nbTroncons: troncons, largeurAlleeM: troncons > 1 ? allee : null };
  const detail: GrilleDetail = { troncons_m: bords.map((b) => (b.fin - b.debut) / 1000), allees_m: alleesMm.map((a) => a / 1000), exceptions };
  if (chapelles <= GRILLE_SERRE.chapellesMax && troncons <= GRILLE_SERRE.tronconsMax) {
    // D'un seul tenant : sinon, nommer une serre du plus petit morceau.
    const forme = formeDetaillee({ ...serre, grilleDetail: detail });
    const bandes = forme === null ? [] : bandesDeForme(forme);
    const { isolees } = tourDesBandes(bandes);
    if (isolees.length > 0) {
      const petit = isolees.length * 2 <= bandes.length ? isolees : bandes.filter((b) => !isolees.includes(b));
      const seule = cases.find((c) => petit.some((b) => b.chapelle === c.chapelle && commun(c.bas - bas, c.haut - bas, b.debut / 1000, b.fin / 1000) > TOLERANCE_M));
      return { refus: `${seule === undefined ? 'Une des serres' : nomme(seule.serre)} ne touche pas les autres : il y a un vide entre elles. Les serres d’un module sont accolées, ou bout à bout avec une allée entre elles.` };
    }
    const v = validerGrilleDetail(detail, serre);
    if (!v.ok) return { refus: v.message };
    return { ...commune, allee, detail: v.valeur, longueurM };
  }
  return { ...commune, allee, detail, longueurM };
}

/** La ferme d'après : les serres et les zones abritantes retirées, le module et sa zone ajoutés, les zones gardées sous le module. */
export function appliquerModule(ferme: FermePourModule, r: ModuleCree): FermePourModule {
  const batimentsRetires = new Set(r.batimentsRetires);
  const zonesRetirees = new Set(r.zonesRetirees);
  const deplacees = new Set(r.zones.map((z) => z.id));
  return {
    batiments: [...ferme.batiments.filter((b) => !batimentsRetires.has(b.id)), r.batiment],
    zones: [
      ...ferme.zones.filter((z) => !zonesRetirees.has(z.id)).map((z) => (deplacees.has(z.id) ? { ...z, parentId: r.zoneModule.id } : z)),
      r.zoneModule,
    ],
  };
}

/** Annuler : la ferme d'avant, identique (les serres, les zones retirées et les parentes d'origine). */
export function defaireModule(ferme: FermePourModule, r: ModuleCree): FermePourModule {
  const remises = new Set(r.avant.zones.map((z) => z.id));
  return {
    batiments: [...ferme.batiments.filter((b) => b.id !== r.batiment.id), ...r.avant.batiments],
    zones: [...ferme.zones.filter((z) => z.id !== r.zoneModule.id && !remises.has(z.id)), ...r.avant.zones],
  };
}

/** Le rectangle de chaque zone du module, dans le repère du module (mètres, au millimètre). */
export function rectanglesDeZones(module: Pick<ModuleCree, 'batiment' | 'zones'>): { id: string; centre: PointModule; longueurM: number; largeurM: number }[] {
  return module.zones.flatMap((z) => {
    const place = placeDansLaGrille(module.batiment, z.chapelleDebut, z.chapelleFin, z.troncon);
    return place === null ? [] : [{ id: z.id, ...place }];
  });
}
