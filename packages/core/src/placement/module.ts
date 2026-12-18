/**
 * T112 : regrouper des serres en un module (docs/backlog/T112-serre-module.md, règles 1 à 3). Plusieurs serres alignées (même
 * orientation, même largeur de chapelle) deviennent un seul bâtiment qui les englobe, avec sa grille : chapelles, tronçons, et une
 * largeur d'allée déduite des écarts réels. Les zones à planches gardent leur id (donc leurs planches et leur historique) et passent
 * sous la zone du module, chacune sur sa case ou sur un groupe de chapelles. Pur : des lignes de la ferme, jamais de mutation, ni
 * base, ni réseau, ni horloge.
 *
 * Deux façons d'être alignées, sans mélange :
 * - bout à bout le long de la longueur (des tronçons) : même nombre de chapelles, centres sur le même axe, tronçons de même longueur,
 *   écarts égaux entre eux (la largeur d'allée) et égaux aux allées internes, sans chevauchement ;
 * - côte à côte dans la largeur (des chapelles) : même longueur et mêmes tronçons, accolées.
 * Tolérance : 1 cm sur les positions et longueurs, 1 mm sur la largeur de chapelle, 0,01° sur l'orientation (au demi-tour près : une
 * serre posée tête-bêche a le même axe ; ses cases sont replacées par leur position réelle).
 *
 * Repère du module (celui des bandes et des cases, ./cases.ts) : origine au centre, x dans la largeur, y dans la longueur ; chapelle 1
 * côté x négatif, tronçon 1 côté y négatif.
 */
import { comparerNoms, type SousZoneDeSerre } from './bandes.ts';
import { GRILLE_SERRE, casesDeSerre, dimensionsGrille } from './cases.ts';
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
  readonly zoneId: string | null;
}

export interface ZonePourModule {
  readonly id: string;
  readonly nom: string;
  readonly parentId: string | null;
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
  /** Pour l'aperçu : « 3 serres regroupées : 6 chapelles × 3 tronçons, allées de 4,70 m, 18 zones ». */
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
  readonly allee: number;
  readonly largeurChapelle: number;
  readonly longueurTroncon: number;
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
      allee: (b.nbTroncons ?? 1) > 1 ? (b.largeurAlleeM ?? 0) : 0,
      largeurChapelle: d.largeurChapelleM,
      longueurTroncon: d.longueurTronconM,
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

  // ── Bout à bout (même axe dans la largeur) ou côte à côte (même axe dans la longueur), sans mélange ──
  const memeU = serres.every((s) => proches(s.u, reference.u));
  const memeV = serres.every((s) => proches(s.v, reference.v));
  if (memeU && memeV) return refuser('Ces serres se chevauchent : elles sont au même endroit.');
  if (!memeU && !memeV) {
    return refuser('Ces serres ne sont pas alignées : un module se fait de serres bout à bout sur un même axe, ou côte à côte, sans mélanger les deux.');
  }
  const grille = memeU ? boutABout(serres) : coteACote(serres);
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
  const dims = dimensionsGrille(batiment);
  if (dims === null) return refuser('La grille du module ne tient pas : vérifiez les dimensions des serres.');
  const repereModule: RepereZone = { centre, orientationDeg: batiment.orientationDeg };
  const pas = dims.longueurTronconM + grille.allee;
  const chapelleEn = (x: number): number => Math.round((x + batiment.largeurM / 2) / dims.largeurChapelleM - 0.5) + 1;
  const tronconEn = (y: number): number => Math.round((y + batiment.longueurM / 2 - dims.longueurTronconM / 2) / pas) + 1;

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
      const p = versRepereZone(repereModule, s.b.centre);
      const debut = chapelleEn(p.x - s.b.largeurM / 2 + dims.largeurChapelleM / 2);
      zones.push({ id: abritee.id, parentId: module.zoneId, chapelleDebut: debut, chapelleFin: debut + s.chapelles - 1, troncon: tronconEn(p.y) });
      deplacees.push(abritee);
      continue;
    }
    // Une case par sous-zone, dans l'ordre naturel des noms (casesDeSerre), replacée par sa position réelle.
    const { cases, sansCase } = casesDeSerre(s.b, filles);
    if (sansCase.length > 0) {
      const noms = [...sansCase].sort(comparerNoms).map((z) => `« ${z.nom} »`);
      return refuser(`« ${s.b.nom} » a plus de zones que de cases (${noms.join(', ')} sans case) : agrandissez sa grille avant de regrouper.`);
    }
    const repereSerre: RepereZone = { centre: s.b.centre, orientationDeg: s.b.orientationDeg };
    for (const c of cases) {
      if (c.id === null) continue;
      const fille = parZone.get(c.id);
      if (fille === undefined) continue;
      const p = versRepereZone(repereModule, depuisRepereZone(repereSerre, c.centre));
      const chapelle = chapelleEn(p.x);
      zones.push({ id: c.id, parentId: module.zoneId, chapelleDebut: chapelle, chapelleFin: chapelle, troncon: tronconEn(p.y) });
      deplacees.push(fille);
    }
    zonesRetirees.push(abritee.id);
  }
  for (const z of zones) {
    if (z.chapelleDebut < 1 || z.chapelleFin > grille.chapelles || z.troncon < 1 || z.troncon > grille.troncons) {
      return refuser('Une zone tomberait hors du module : vérifiez la position des serres.');
    }
  }
  zones.sort((a, b) => a.troncon - b.troncon || a.chapelleDebut - b.chapelleDebut || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const allee = grille.troncons > 1 && grille.allee > 0 ? `, allées de ${metres(grille.allee)} m` : '';
  const resume = `${String(serres.length)} serres regroupées : ${pluriel(grille.chapelles, 'chapelle')} × ${pluriel(grille.troncons, 'tronçon')}${allee}, ${pluriel(zones.length, 'zone')}`;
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

interface GrilleModule {
  readonly chapelles: number;
  readonly troncons: number;
  readonly allee: number;
  readonly longueurM: number;
  readonly largeurM: number;
  /** Centre du module dans le repère de la première serre choisie. */
  readonly centre: PointModule;
}

/** Serres l'une derrière l'autre dans la longueur : les tronçons s'ajoutent, les écarts deviennent les allées. */
function boutABout(serres: readonly Serre[]): GrilleModule | { readonly refus: string } {
  const triees = [...serres].sort((a, b) => a.v - b.v);
  const [a] = triees;
  if (a === undefined) return { refus: 'Choisissez au moins deux serres à regrouper.' };
  for (const s of triees) {
    if (s.chapelles !== a.chapelles || !proches(s.b.largeurM, a.b.largeurM)) {
      return { refus: `${nomme(s)} n’a pas le même nombre de chapelles que ${nomme(a)} (${String(s.chapelles)} contre ${String(a.chapelles)}) : des serres bout à bout ont la même largeur.` };
    }
    if (!proches(s.longueurTroncon, a.longueurTroncon)) {
      return { refus: `Les tronçons de ${nomme(s)} (${fr(s.longueurTroncon)} m) et de ${nomme(a)} (${fr(a.longueurTroncon)} m) n’ont pas la même longueur.` };
    }
  }
  const ecarts: number[] = [];
  for (let i = 1; i < triees.length; i++) {
    const avant = triees[i - 1];
    const apres = triees[i];
    if (avant === undefined || apres === undefined) continue;
    const ecart = apres.v - apres.b.longueurM / 2 - (avant.v + avant.b.longueurM / 2);
    if (ecart < -TOLERANCE_M) return { refus: `${nomme(avant)} et ${nomme(apres)} se chevauchent de ${fr(mm(-ecart))} m.` };
    ecarts.push(Math.max(0, ecart));
  }
  // Les allées internes des serres à plusieurs tronçons comptent comme des écarts : toutes égales.
  const allees = [...ecarts, ...triees.filter((s) => s.troncons > 1).map((s) => s.allee)];
  const min = Math.min(...allees);
  const max = Math.max(...allees);
  if (max - min > TOLERANCE_M) {
    return { refus: `Les écarts entre les serres ne sont pas égaux (de ${fr(mm(min))} m à ${fr(mm(max))} m) : l’allée d’un module a une seule largeur.` };
  }
  const allee = mm(allees.reduce((t, x) => t + x, 0) / allees.length);
  const derniere = triees[triees.length - 1] ?? a;
  const bas = a.v - a.b.longueurM / 2;
  const haut = derniere.v + derniere.b.longueurM / 2;
  return {
    chapelles: a.chapelles,
    troncons: triees.reduce((t, s) => t + s.troncons, 0),
    allee,
    longueurM: mm(haut - bas),
    largeurM: mm(a.b.largeurM),
    centre: { x: triees.reduce((t, s) => t + s.u, 0) / triees.length, y: (bas + haut) / 2 },
  };
}

/** Serres côte à côte dans la largeur : les chapelles s'ajoutent, elles doivent être accolées. */
function coteACote(serres: readonly Serre[]): GrilleModule | { readonly refus: string } {
  const triees = [...serres].sort((a, b) => a.u - b.u);
  const [a] = triees;
  if (a === undefined) return { refus: 'Choisissez au moins deux serres à regrouper.' };
  for (const s of triees) {
    if (!proches(s.b.longueurM, a.b.longueurM)) {
      return { refus: `${nomme(s)} n’a pas la même longueur que ${nomme(a)} (${fr(mm(s.b.longueurM))} m contre ${fr(mm(a.b.longueurM))} m) : des serres côte à côte ont la même longueur.` };
    }
    if (s.troncons !== a.troncons || !proches(s.allee, a.allee)) {
      return { refus: `${nomme(s)} n’a pas les mêmes tronçons que ${nomme(a)} : des serres côte à côte ont les mêmes tronçons et les mêmes allées.` };
    }
  }
  for (let i = 1; i < triees.length; i++) {
    const avant = triees[i - 1];
    const apres = triees[i];
    if (avant === undefined || apres === undefined) continue;
    const ecart = apres.u - apres.b.largeurM / 2 - (avant.u + avant.b.largeurM / 2);
    if (ecart < -TOLERANCE_M) return { refus: `${nomme(avant)} et ${nomme(apres)} se chevauchent de ${fr(mm(-ecart))} m.` };
    if (ecart > TOLERANCE_M) {
      return { refus: `${nomme(avant)} et ${nomme(apres)} ne sont pas accolées (vide de ${fr(mm(ecart))} m) : les chapelles d’un module se touchent.` };
    }
  }
  const derniere = triees[triees.length - 1] ?? a;
  const gauche = a.u - a.b.largeurM / 2;
  const droite = derniere.u + derniere.b.largeurM / 2;
  return {
    chapelles: triees.reduce((t, s) => t + s.chapelles, 0),
    troncons: a.troncons,
    allee: a.allee,
    longueurM: mm(a.b.longueurM),
    largeurM: mm(droite - gauche),
    centre: { x: (gauche + droite) / 2, y: triees.reduce((t, s) => t + s.v, 0) / triees.length },
  };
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
  const b = module.batiment;
  const d = dimensionsGrille(b);
  if (d === null) return [];
  const allee = (b.nbTroncons ?? 1) > 1 ? (b.largeurAlleeM ?? 0) : 0;
  return module.zones.map((z) => {
    const largeurM = (z.chapelleFin - z.chapelleDebut + 1) * d.largeurChapelleM;
    return {
      id: z.id,
      centre: {
        x: mm(-b.largeurM / 2 + (z.chapelleDebut - 1) * d.largeurChapelleM + largeurM / 2),
        y: mm(-b.longueurM / 2 + (z.troncon - 1) * (d.longueurTronconM + allee) + d.longueurTronconM / 2),
      },
      longueurM: mm(d.longueurTronconM),
      largeurM: mm(largeurM),
    };
  });
}
