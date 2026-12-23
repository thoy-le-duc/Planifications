/**
 * T122a — les trois matériaux des cultures, tous éclairés par la lumière de la scène (Lambert) : aucune couleur n'est pré-éclairée.
 *   plants   une instance par plant ; il s'efface vers la limite de portée, se balance au vent en « Belle » ;
 *   couvert  une instance par tronçon de rang : la forme (touffes, haie, plafond) et le motif (feuilles, plants, fruits, terre
 *            entre eux) se calculent dans les nuanceurs : un seul appel de dessin pour toutes les cultures de la ferme ;
 *   terre    la butte des planches : mottes et sillons.
 * Le motif s'estompe quand il devient plus fin qu'un pixel : rien ne scintille de loin. Aucun pixel n'est rejeté : la terre entre les
 * plants est peinte, ce qui laisse les puces graphiques des téléphones écarter d'avance tout ce qui est caché.
 */
import { DoubleSide, MeshDepthMaterial, MeshLambertMaterial, Vector3, type Material } from 'three';
import { OUVERTURE } from './geometries-silhouettes.ts';
import { COUVERT_DEBUT, PLANTS_ENTIERS } from './peuplement.ts';

/** Partagés par tous les matériaux : place de l'œil, portée des plants (m), temps du vent (s). */
export interface Uniformes {
  readonly uOeil: { value: Vector3 };
  readonly uPortee: { value: number };
  /** Distance (m) à laquelle un plant d'un mètre cesse de se dessiner un à un. */
  readonly uLisible: { value: number };
  readonly uTemps: { value: number };
}
export const uniformes = (): Uniformes => ({ uOeil: { value: new Vector3() }, uPortee: { value: 0 }, uLisible: { value: 0 }, uTemps: { value: 0 } });

/** Part de `uLisible` où le couvert commence à s'élargir et à s'aviver, et celle où c'est fini. */
const LOIN_DEBUT = 0.1;
const LOIN_FIN = 0.32;

const n1 = (x: number): string => x.toFixed(3);

const BRUIT = `
float hacher(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bruit(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hacher(i), hacher(i+vec2(1.,0.)), f.x), mix(hacher(i+vec2(0.,1.)), hacher(i+vec2(1.,1.)), f.x), f.y); }
`;

/** Normale lissée telle que calculée au sommet : une feuille vue de dos garde la lumière du plant, sans se retourner. */
const NORMALE = 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;';

type Nuanceur = Parameters<Material['onBeforeCompile']>[0];
function brancher(m: Material, cle: string, u: Uniformes, transformer: (s: Nuanceur) => void): void {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    transformer(s);
  };
  m.customProgramCacheKey = () => cle;
}

// ── Plants ──────────────────────────────────────────────────────────────────────────────────

const PLANT_ENTETE = `
attribute vec3 teinte; attribute vec3 ancre; attribute vec4 partie;
attribute vec4 iA, iB, iC, iF, iE;
uniform vec3 uOeil; uniform float uPortee; uniform float uLisible; uniform float uTemps;
varying vec3 vCouleur;
`;
const plantCorps = (vent: boolean): string => `
float sorte = partie.x;
float montre = 1. - smoothstep(${n1(PLANTS_ENTIERS)}, 1., distance(iA.xyz, uOeil) / max(min(uPortee, uLisible * iE.w), 1e-3));
// Même règle que ouverture (geometries-silhouettes.ts) : au repos, aucune feuille.
float organe = smoothstep(${n1(OUVERTURE[0])}, ${n1(OUVERTURE[1])}, iB.w - partie.y) * step(1e-4, iB.w);
if (sorte > 1.5 && sorte < 2.5 && partie.y <= 0.) organe = 1.;
if (sorte > .5 && sorte < 1.5) organe *= iF.w * (1. - .35 * partie.z * (1. - iE.x));
if (sorte > 2.5) organe *= iE.y;
vec3 ech = vec3(iB.x, iB.y, iB.x);
vec3 lieu = (ancre * ech + position * mix(ech, vec3(sorte > .5 ? 1. : iB.z), partie.w) * organe) * montre;
${vent ? 'float pli = lieu.y * lieu.y / (.4 + iB.y); lieu.x += sin(uTemps * 1.4 + iC.w + iA.x * .7) * .05 * pli; lieu.z += cos(uTemps * 1.1 + iC.w + iA.z * .7) * .04 * pli;' : ''}
float ca = cos(iA.w); float sa = sin(iA.w);
vec3 transformed = iA.xyz + vec3(lieu.x * ca + lieu.z * sa, lieu.y, lieu.z * ca - lieu.x * sa);
`;
const PLANT_NORMALE = `
vec3 objectNormal = vec3(normal.x * cos(iA.w) + normal.z * sin(iA.w), normal.y, normal.z * cos(iA.w) - normal.x * sin(iA.w));
`;
const PLANT_COULEUR = `
if (sorte < .5) vCouleur = teinte * iC.rgb;
else if (sorte < 1.5) vCouleur = teinte * mix(mix(vec3(.36, .56, .12), iF.rgb, iE.z), iF.rgb, smoothstep(partie.z * .72, partie.z * .72 + .3, iE.x));
else vCouleur = mix(teinte, iC.rgb, iE.z);
`;

/** Les plants ne portent pas ombre : leur couvert le fait pour eux (voir `materiauCouvert`). */
export function materiauPlants(u: Uniformes, vent: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ side: DoubleSide });
  brancher(m, `plants${vent ? '-vent' : ''}`, u, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${PLANT_ENTETE}`)
      .replace('#include <beginnormal_vertex>', PLANT_NORMALE)
      .replace('#include <begin_vertex>', plantCorps(vent) + PLANT_COULEUR);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCouleur;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vCouleur;')
      .replace('#include <normal_fragment_begin>', NORMALE);
  });
  return m;
}

// ── Couvert ─────────────────────────────────────────────────────────────────────────────────

/**
 * La géométrie est une bande de `position.x` (le long, −0,5 à 0,5) et `position.y` (en travers, −1 à 1). Touffes : un dos rond ; haie :
 * des flancs droits ; plafond : une nappe en l'air. Les creux entre les plants se dessinent au nuanceur de pixels.
 */
const COUVERT_CORPS = `
float le = position.x * iB.x; float t = position.y; float a = t * 1.5708;
float u = iC.w + le + iB.x * .5;
float graine = floor(iE.w);
vec3 axe = iA.xyz + vec3(le * cos(iA.w), 0., -le * sin(iA.w));
#ifdef OMBRE
float recul = 0.; float monte = 1.;
#else
float loin = distance(axe, uOeil);
float recul = smoothstep(${n1(LOIN_DEBUT)}, ${n1(LOIN_FIN)}, loin / uLisible);
float monte = smoothstep(${n1(COUVERT_DEBUT)}, ${n1(PLANTS_ENTIERS)}, loin / max(min(uPortee, uLisible * max(iB.z, iB.y * .25)), 1e-3));
#endif
float large = mix(iB.z, max(iB.z, fract(iE.w) * 10.), recul);
float haie = step(.5, iE.x) * step(iE.x, 1.5); float plafond = step(1.5, iE.x);
float forme = mix(.8, .32, haie);
float cy = pow(max(cos(a), 0.), forme); float cz = sign(t) * pow(abs(sin(a)), mix(1., .55, haie));
float vague = bruit(vec2(u * 1.7 + graine, t * 1.3 + 7.)) - .5;
vec3 lieu = vec3(le, iB.y * cy * (1. + .22 * vague), large * .5 * cz * (1. + .3 * vague));
lieu = mix(lieu, vec3(le, iB.y * (.9 + .1 * cos(a) + .06 * vague), iB.z * .5 * t), plafond);
float presence = step(.02, iE.y);
lieu.y *= presence * mix(monte, 1., plafond * step(.999, monte));
lieu.z *= presence * monte;
// De jeunes plants espacés : la terre peinte entre eux reste près du sol.
lieu.y *= mix(1., .45 + .55 * iE.y, (1. - haie) * (1. - plafond));
#ifdef OMBRE
// L'ombre d'une culture est celle de son couvert, un peu plus bas et plus étroit : les plants proches n'y sont pas noyés.
lieu.y *= mix(.62, 1., plafond); lieu.z *= .7;
#endif
float ca = cos(iA.w); float sa = sin(iA.w);
vec3 transformed = iA.xyz + vec3(lieu.x * ca + lieu.z * sa, lieu.y, lieu.z * ca - lieu.x * sa);
`;
const COUVERT_ENTETE = `
attribute vec4 iA, iB, iC, iF, iE;
uniform vec3 uOeil; uniform float uPortee; uniform float uLisible;
varying vec4 vC; varying vec4 vF; varying vec4 vE; varying vec4 vLieu; varying vec3 vRang; varying vec2 vFlanc;
${BRUIT}`;
const COUVERT_NORMALE = `
float an = position.y * 1.5708; float mur = step(.5, iE.x) * step(iE.x, 1.5);
vec3 nl = mix(normalize(vec3(0., cos(an) + .25, sin(an))), vec3(0., 1., 0.), step(1.5, iE.x));
nl = normalize(mix(nl, vec3(0., .35 + .65 * cos(an), sin(an)), mur));
vec3 objectNormal = vec3(nl.z * sin(iA.w), nl.y, nl.z * cos(iA.w));
`;
/**
 * Motif : `vLieu` = (long du rang, en travers développé, hauteur 0 à 1, pas), en mètres. Chaque plant est une touffe ronde au milieu de
 * son pas ; au-delà, la terre (le pixel est rejeté). `net` : 1 quand un plant fait plusieurs pixels, 0 quand il se fond dans le rang.
 */
const COUVERT_COULEUR = `
const vec3 TERRE = vec3(.165, .083, .037);
float pas = vLieu.w;
vec2 fin = vec2(fwidth(vLieu.x), fwidth(vLieu.y)) + 1e-5;
float net = 1. - smoothstep(.22, .55, max(fin.x, fin.y) / pas);
float netFin = 1. - smoothstep(.3, .9, max(fin.x, fin.y) / vE.z);
float graine = floor(vE.w); float recul = vFlanc.y;
float couvre = mix(vE.y, min(1., .3 + vE.y * 1.2), recul);
float c = floor(vLieu.x / pas + .5); float dl = vLieu.x / pas - c;
float propre = hacher(vec2(c, graine));
float touffes = 1. - step(.5, vE.x);
float r = length(vec2(dl * 2., vFlanc.x * .85));
#ifdef LEGER
// Une seule lecture de bruit : fine sur une touffe, large sur une haie.
float dentelle = bruit(vec2(vLieu.x, vLieu.y) * mix(vec2(2.6, 1.3), vec2(1.1 / vE.z), touffes) + graine) - .5;
#else
float dentelle = bruit(vec2(vLieu.x, vLieu.y) / vE.z * 1.1 + graine) - .5;
#endif
float bord = r - couvre * (1.08 + .12 * propre) - dentelle * .55;
float trou = touffes * net * smoothstep(-.04, .06, bord);
float jour = (1. - touffes) * netFin * smoothstep(.06, .3, dentelle) * (vE.x > 1.5 ? .8 : smoothstep(.5, 1., vLieu.z) * .7);
#ifdef LEGER
float feuillage = mix(.5, .5 + dentelle, netFin);
#else
float feuillage = bruit(vec2(vLieu.x, vLieu.y) / vE.z + graine * 1.7);
feuillage = mix(.5, .62 * feuillage + .38 * bruit(vec2(vLieu.x, vLieu.y) / vE.z * 2.3 + 11.), netFin);
#endif
// Une haie se creuse d'ombres entre les pieds et se tache de clair, du haut en bas : elle se lit de loin, là où la feuille a disparu.
#ifdef LEGER
feuillage = mix(feuillage, .5 + dentelle * (1. - smoothstep(.12, .4, fin.x)), 1. - touffes);
#else
float masse = mix(.5, bruit(vec2(vLieu.x * 2.6, vLieu.y * 1.3) + graine), 1. - smoothstep(.12, .4, fin.x));
feuillage = mix(feuillage, .25 * feuillage + .75 * masse, (1. - touffes) * .75);
#endif
float creux = mix(1., 1. - .42 * smoothstep(.45, 1.05, r), touffes * net);
float hautE = mix(.5, 1.12, smoothstep(0., .85, vLieu.z));
vec3 feuille = vC.rgb * (.3 + 1.05 * feuillage) * creux * hautE * (.92 + .16 * mix(.5, propre, net));
feuille = mix(feuille, feuille * vec3(1.18, 1.08, .8), smoothstep(.62, .9, feuillage) * .6);
if (vF.w > .001) {
  vec2 g = vec2(vLieu.x, vLieu.y) / .17; vec2 cg = floor(g); float sort = hacher(cg + graine);
  vec2 q = fract(g) - .5 - (vec2(hacher(cg + 3.1), hacher(cg + 7.7)) - .5) * .5;
  float rond = (1. - smoothstep(.22, .3, length(q))) * step(sort, vF.w * 2.2);
  float netFruit = 1. - smoothstep(.25, .8, max(fin.x, fin.y) / .17);
  feuille = mix(feuille, vF.rgb * (1.05 - .5 * q.y), mix(vF.w * .55, rond, netFruit));
}
// De trop loin pour séparer les plants : la terre se mêle au vert, en proportion ; et le vert s'avive, sans quoi l'ombre des feuilles et
// l'air le feraient passer pour de la terre : vide, jeune et couvrante doivent se distinguer d'un coup d'œil.
feuille *= 1. + .6 * recul;
feuille *= 1. - .6 * jour;
feuille = mix(feuille, TERRE * (.75 + .5 * dentelle), trou);
diffuseColor.rgb = mix(feuille, TERRE * 1.15, touffes * (1. - net) * (1. - couvre) * mix(.85, .5, recul));
`;
/** Chaque plant est une petite bosse : la normale s'incline de part et d'autre de son milieu ; le feuillage la fait trembler. */
const COUVERT_BOSSE = `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
normal = normalize(normal + vRang * (dl * 1.5 * net * touffes * (1. - trou) + (feuillage - .5) * .9 * netFin));
vec3 nonPerturbedNormal = normal;
`;

export function materiauCouvert(u: Uniformes, leger: boolean): { readonly dessin: MeshLambertMaterial; readonly ombre: MeshDepthMaterial } {
  const dessin = new MeshLambertMaterial({ side: DoubleSide });
  if (leger) dessin.defines = { LEGER: '' };
  brancher(dessin, leger ? 'couvert-leger' : 'couvert', u, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${COUVERT_ENTETE}`)
      .replace('#include <beginnormal_vertex>', COUVERT_NORMALE)
      .replace(
        '#include <begin_vertex>',
        `${COUVERT_CORPS}
vC = iC; vF = iF; vE = iE;
vLieu = vec4(u, sign(t) * (iB.y * (1. - cy) * (1. - plafond) + iB.z * .5 * abs(mix(cz, t, plafond))), mix(cy, 1., plafond), iB.w);
vRang = normalize((viewMatrix * vec4(ca, 0., -sa, 0.)).xyz);
vFlanc = vec2(cz, recul);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vC; varying vec4 vF; varying vec4 vE; varying vec4 vLieu; varying vec3 vRang; varying vec2 vFlanc;\n${BRUIT}`)
      .replace('#include <color_fragment>', COUVERT_COULEUR)
      .replace('#include <normal_fragment_begin>', COUVERT_BOSSE);
  });
  const ombre = new MeshDepthMaterial();
  ombre.defines = { OMBRE: '' };
  brancher(ombre, 'couvert-ombre', u, (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${COUVERT_ENTETE}`).replace('#include <begin_vertex>', `${COUVERT_CORPS}\nvC = iC; vF = iF; vE = iE; vLieu = vec4(0.); vRang = vec3(0.); vFlanc = vec2(0.);`);
  });
  return { dessin, ombre };
}

// ── Terre ───────────────────────────────────────────────────────────────────────────────────

/** La terre des buttes (InstancedMesh de ./Vue3d.tsx, une instance par planche) : mottes, et de fins sillons sur le dessus. */
export function materiauTerre(leger: boolean): MeshLambertMaterial {
  const m = new MeshLambertMaterial();
  brancher(m, leger ? 'terre-legere' : 'terre', uniformes(), (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSol = vec4(position.x * length(instanceMatrix[0].xyz), position.z * length(instanceMatrix[2].xyz), position.y + .5, instanceMatrix[3].x + instanceMatrix[3].z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSol;\n${BRUIT}`).replace(
      '#include <color_fragment>',
      leger
        ? `#include <color_fragment>
diffuseColor.rgb *= (.8 + .3 * bruit(vSol.xy * vec2(1.6, 7.) + vSol.w)) * mix(.72, 1., smoothstep(0., .8, vSol.z));`
        : `#include <color_fragment>
float finSol = max(fwidth(vSol.x), fwidth(vSol.y));
float mottes = mix(.5, .6 * bruit(vSol.xy * 9. + vSol.w) + .4 * bruit(vSol.xy * 24.), 1. - smoothstep(.03, .12, finSol));
float nappes = bruit(vSol.xy * vec2(.35, 1.4) + vSol.w);
float sillon = mix(.5, .5 + .5 * sin(vSol.y * 42. + (mottes - .5) * 2.), 1. - smoothstep(.02, .06, finSol));
diffuseColor.rgb *= (.74 + .34 * mottes + .16 * nappes) * mix(1., .84 + .26 * sillon, step(.9, vSol.z)) * mix(.72, 1., smoothstep(0., .8, vSol.z));`,
    );
  });
  return m;
}
