/**
 * T183 — le banc d'arrachage : des phrases dites au champ, ce qu'un modèle juste rend, ce qui doit s'écrire (à la
 * main), et les réponses fausses qu'on en tire. Le modèle n'est jamais appelé.
 *
 * La ferme, au mercredi 30 septembre 2026 (données fictives) :
 *   pérennes (./ferme-perennes.ts) : asperges A-01 à A-08, fraises T2-P03 et serre 1 (G-01, G-02, hors-sol),
 *   kiwis K-01 à K-04 ;
 *   séries à arracher : tomates en E1 (P1, P2), radis en E1 (P3), salades au Jardin (J-02, J-03), fraises T2-P01 ;
 *   carottes au Jardin (J-01), encore en récolte.
 */
import { verifierProposition, type FermeDictee } from '@planif/core/dictee';
import { CREE_LE, EMPLACEMENT, FAMILLE, FERME, SAISON, UTILISATEUR } from '../../serie/test/ferme-serie.ts';
import { preparerFait } from '../../aujourdhui/ecritures.ts';
import { analyserTout, ligneDe, recompterRecoltes, type Ligne } from '../analyse.ts';
import { lireDonnees, type DonneesDictee } from '../lecture.ts';
import { dater, ecartsDe, preparerLignes } from '../traitement.ts';
import { JOUR, type BancDicter } from './banc.tsx';
import { D } from './ferme-dictee.ts';
import { bancPerennes, fermeServeur, id, serieFraises, type Mots } from './ferme-perennes.ts';
import { ajouterLigne, S } from './ferme-saisies.ts';

export const H = {
  jardin: id(0x500),
  planches: [id(0x501), id(0x502), id(0x503)] as const,
  salade: id(0x510),
  carotte: id(0x511),
  series: { tomates: id(0x520), radis: id(0x530), salades: id(0x540), carottes: id(0x550) },
} as const;

/** La ferme de la dictée, avec ses séries en terre. */
export async function bancArrachage(): Promise<BancDicter> {
  const b = await bancPerennes();
  await serieFraises(b);
  await ajouterLigne(b, 'zone', { id: H.jardin, ferme_id: FERME, nom: 'Jardin', type_abri: 'plein_champ', surface_m2: 300 });
  for (const [i, e] of H.planches.entries()) await ajouterLigne(b, 'emplacement', { id: e, ferme_id: FERME, zone_id: H.jardin, code: `J-0${String(i + 1)}`, sorte: 'planche', longueur_m: 30, largeur_m: 0.8, nombre_places: null, actif_du: '2020-01-01', actif_au: null, remplace: '[]', cree_le: CREE_LE });
  for (const [eid, nom] of [[H.salade, 'Salade'], [H.carotte, 'Carotte']] as const) {
    await ajouterLigne(b, 'espece', { id: eid, ferme_id: FERME, famille_id: FAMILLE.valerianacees, nom, categorie: 'legume', perenne: 0, unite_recolte: 'kg' });
  }
  const serie = async (sid: string, espece: string, itineraire: string, mode: string, planches: readonly string[], fin: string): Promise<void> => {
    await ajouterLigne(b, 'serie', { id: sid, ferme_id: FERME, saison_id: SAISON.s2026, espece_id: espece, variete_id: null, itineraire_id: itineraire, parametres: JSON.stringify({ mode }), ancre_type: 'plantation', ancre_date: '2026-07-01', prevu_mise_en_place: '2026-07-01', prevu_debut_recolte: '2026-08-15', prevu_fin_recolte: fin, longueur_m: 30, statut: 'en_cours' });
    for (const [i, e] of planches.entries()) await ajouterLigne(b, 'occupation', { id: id(Number.parseInt(sid.slice(-4), 16) * 16 + i), ferme_id: FERME, emplacement_id: e, serie_id: sid, longueur_m: 30, prevu_du: '2026-07-01', prevu_au: fin });
  };
  await serie(H.series.tomates, D.tomate, D.itTomate, 'plant_achete', D.planches.slice(0, 2), '2026-09-29');
  await serie(H.series.radis, D.radis, D.itRadis, 'semis_direct', D.planches.slice(2, 3), '2026-09-29');
  await serie(H.series.salades, H.salade, D.itTomate, 'plant_achete', H.planches.slice(1), '2026-09-29');
  await serie(H.series.carottes, H.carotte, D.itRadis, 'semis_direct', H.planches.slice(0, 1), '2026-11-30');
  // La mise en place est notée faite : le travail qui reste est l'arrachage.
  const { taches } = await lireDonnees(b.b.porte, FERME, JOUR, [JOUR]);
  for (const { culture, tache } of taches) {
    if (tache.etape !== 'plantation' && tache.etape !== 'semis_direct') continue;
    const ctx = { porte: b.b.porte, fermeId: FERME, aujourdhui: tache.datePrevue, source: 'tap' as const };
    const { ordres, verification } = preparerFait(ctx, culture, tache.etape);
    await b.b.porte.ecrireEnsemble(ordres, verification);
  }
  for (const [i, sid] of Object.values(H.series).entries()) {
    await b.b.base.execute(
      `INSERT INTO evenement (id, ferme_id, type, date, horodatage, auteur_id, source, serie_id, campagne_id, emplacement_ids, photos, detail, cree_le) VALUES (?, ?, 'recolte', '2026-08-20', '2026-08-20T07:00:00.000Z', ?, 'tap', ?, NULL, '[]', '[]', ?, ?)`,
      [id(0x600 + i), FERME, UTILISATEUR, sid, JSON.stringify({ quantite: 4, unite: 'kg', categorie: null }), CREE_LE],
    );
  }
  await ajouterLigne(b, 'secteur_irrigation', { id: S.v12, ferme_id: FERME, numero_vanne: 12, nom: 'V12', debit_litres_heure: 1200 });
  b.b.remiseAZero();
  return b;
}

export function fermeArrachage(): FermeDictee {
  const f = fermeServeur();
  return {
    ...f,
    zones: [...f.zones, { id: H.jardin, nom: 'Jardin' }],
    emplacements: [...f.emplacements.map((e) => (e.id === EMPLACEMENT.t2p01 ? { ...e, occupee: true } : e)), ...H.planches.map((p, i) => ({ id: p, zoneId: H.jardin, code: `J-0${String(i + 1)}` }))],
    especes: [...f.especes, { id: H.salade, nom: 'Salade' }, { id: H.carotte, nom: 'Carotte' }],
  };
}

export interface PhraseArrachage {
  readonly phrase: string;
  readonly juste: readonly Mots[];
  /** Ce qui s'écrit en un tap ; [] quand la phrase demande un geste. */
  readonly attendu: readonly string[];
  /** Pourquoi la phrase demande un geste. */
  readonly demande?: string;
}

const A = (espece: string | null, plus: Mots = {}): Mots => ({ type: 'arracher', ...(espece === null ? {} : { espece }), temps: 'passe', ...plus });
/** Une série s'arrache par son travail prévu : le modèle la rend en « fait ». */
const F = (espece: string | null, plus: Mots = {}): Mots => ({ type: 'fait', tache: 'arrachage', ...(espece === null ? {} : { espece }), temps: 'passe', ...plus });
const R = (espece: string, quantite: number, plus: Mots = {}): Mots => ({ type: 'recolter', espece, quantite, unite: 'kg', temps: 'passe', ...plus });
const hier = (m: Mots): Mots => ({ ...m, decalageJours: -1 });
const avantHier = (m: Mots): Mots => ({ ...m, decalageJours: -2 });
const ce = (m: Mots): Mots => ({ ...m, decalageJours: 0 });
const HIER = '2026-09-29';
const AVANT = '2026-09-28';
const A18 = 'A-01+A-02+A-03+A-04+A-05+A-06+A-07+A-08';
const K14 = 'K-01+K-02+K-03+K-04';
const SERRE1 = { zone: 'Serre 1' };
const E1 = { zone: 'E1' };
const JARDIN = { zone: 'Jardin' };
const serreE: Mots = { type: 'abri', zone: 'Serre à légumes E', equipement: 'chauffage', actif: false, temps: 'passe' };

const p = (phrase: string, juste: readonly Mots[], attendu: readonly string[]): PhraseArrachage => ({ phrase, juste, attendu });
const q = (phrase: string, juste: readonly Mots[], demande: string): PhraseArrachage => ({ phrase, juste, attendu: [], demande });

export const PHRASES_ARRACHAGE: readonly PhraseArrachage[] = [
  // Asperges.
  p('arraché le rang 1 d’asperges', [A('asperges', { rangs: [1] })], [`arrachage A-01 ${JOUR}`]),
  p('j’ai arraché le rang 4 d’asperges', [A('asperges', { rangs: [4] })], [`arrachage A-04 ${JOUR}`]),
  p('arraché les rangs 2 et 3 d’asperges', [A('asperges', { rangs: [2, 3] })], [`arrachage A-02+A-03 ${JOUR}`]),
  p('arraché les asperges rangs 4 à 6', [A('asperges', { rangs: [4, 5, 6] })], [`arrachage A-04+A-05+A-06 ${JOUR}`]),
  p('arraché les trois rangs de droite d’asperges', [A('asperges', { cote: 'droite', nombre: 3 })], [`arrachage A-06+A-07+A-08 ${JOUR}`]),
  p('hier j’ai arraché les 2 rangs de gauche d’asperges', [hier(A('asperges', { cote: 'gauche', nombre: 2 }))], [`arrachage A-01+A-02 ${HIER}`]),
  p('avant-hier on a arraché le rang 8 d’asperges', [avantHier(A('asperges', { rangs: [8] }))], [`arrachage A-08 ${AVANT}`]),
  p('j’ai arraché les asperges', [A('asperges')], [`arrachage ${A18} ${JOUR}`]),
  p('on a arraché toutes les asperges hier', [hier(A('asperges'))], [`arrachage ${A18} ${HIER}`]),
  p('les asperges, tout arraché ce matin', [ce(A('asperges'))], [`arrachage ${A18} ${JOUR}`]),
  p('lundi j’ai arraché le premier rang d’asperges', [A('asperges', { rangs: [1], quand: 'lundi' })], [`arrachage A-01 ${AVANT}`]),
  // Kiwis.
  p('arraché les kiwis', [A('kiwis')], [`arrachage ${K14} ${JOUR}`]),
  p('on a arraché tous les kiwis du verger', [A('kiwis', { zone: 'Verger' })], [`arrachage ${K14} ${JOUR}`]),
  p('arraché le rang 2 de kiwis', [A('kiwis', { rangs: [2] })], [`arrachage K-02 ${JOUR}`]),
  p('hier j’ai arraché le rang 1 des kiwis au verger', [hier(A('kiwis', { zone: 'Verger', rangs: [1] }))], [`arrachage K-01 ${HIER}`]),
  p('arraché les kiwis rangs 3 et 4 ce matin', [ce(A('kiwis', { rangs: [3, 4] }))], [`arrachage K-03+K-04 ${JOUR}`]),
  // Fraises hors-sol.
  p('arraché les fraises de la serre 1', [A('fraises', SERRE1)], [`arrachage G-01+G-02 ${JOUR}`]),
  p('hier on a arraché toutes les fraises de la serre 1', [hier(A('fraises', SERRE1))], [`arrachage G-01+G-02 ${HIER}`]),
  p('arraché les fraises gouttière 2 de la serre 1', [A('fraises', { ...SERRE1, planches: ['2'] })], [`arrachage G-02 ${JOUR}`]),
  p('arraché la gouttière 1 de fraises dans la serre 1 avant-hier', [avantHier(A('fraises', { ...SERRE1, planches: ['1'] }))], [`arrachage G-01 ${AVANT}`]),
  // Séries.
  p('arraché les tomates en E1', [F('tomates', E1)], [`arrachage tomates P1+P2 ${JOUR}`]),
  p('arraché les tomates de E1 hier', [hier(F('tomates', E1))], [`arrachage tomates P1+P2 ${HIER}`]),
  p('arraché les tomates planche 1 en E1', [F('tomates', { ...E1, planches: ['1'] })], [`arrachage tomates P1 ${JOUR}`]),
  p('arraché les radis planche 3 en E1', [F('radis', { ...E1, planches: ['3'] })], [`arrachage radis P3 ${JOUR}`]),
  p('hier arraché les radis en E1', [hier(F('radis', E1))], [`arrachage radis P3 ${HIER}`]),
  p('on a tout arraché en E1', [F(null, E1)], [`arrachage radis P3 ${JOUR}`, `arrachage tomates P1+P2 ${JOUR}`]),
  p('arraché les salades au jardin', [F('salades', { zone: 'Jardin' })], [`arrachage salades J-02+J-03 ${JOUR}`]),
  p('hier arraché les salades planche 2 du jardin', [hier(F('salades', { zone: 'Jardin', planches: ['2'] }))], [`arrachage salades J-02 ${HIER}`]),
  p('arraché les radis planche 3 en E1 et récolté 5 kilos de carottes au jardin', [F('radis', { ...E1, planches: ['3'] }), R('carottes', 5, JARDIN)], [`5 kg carottes J-01 ${JOUR}`, `arrachage radis P3 ${JOUR}`]),
  // Mêlées à une récolte, un désherbage, un arrosage, un geste de serre.
  p('récolté 5 kilos de carottes au jardin puis arraché le rang 1 d’asperges', [R('carottes', 5, JARDIN), A('asperges', { rangs: [1] })], [`5 kg carottes J-01 ${JOUR}`, `arrachage A-01 ${JOUR}`]),
  p('hier j’ai ramassé 12 kilos d’asperges sur le rang 1 et ce matin j’ai arraché le rang 1 d’asperges', [hier(R('asperges', 12, { rangs: [1] })), ce(A('asperges', { rangs: [1] }))], [`12 kg asperges A-01 ${HIER}`, `arrachage A-01 ${JOUR}`]),
  p('ce matin arraché le rang 3 de kiwis et hier récolté 4 kilos de carottes au jardin', [ce(A('kiwis', { rangs: [3] })), hier(R('carottes', 4, JARDIN))], [`4 kg carottes J-01 ${HIER}`, `arrachage K-03 ${JOUR}`]),
  p('désherbé les carottes du jardin et arraché les salades planche 3 du jardin', [{ type: 'fait', espece: 'carottes', zone: 'Jardin', tache: 'désherbage', temps: 'passe' }, F('salades', { zone: 'Jardin', planches: ['3'] })], [`arrachage salades J-03 ${JOUR}`, `intervention ${JOUR}`]),
  p('arraché le rang 5 d’asperges et arrosé la 12 pendant 20 minutes', [A('asperges', { rangs: [5] }), { type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' }], [`arrachage A-05 ${JOUR}`, `irrigation ${JOUR}`]),
  p('coupé le chauffage de la serre E et arraché les tomates de E1', [serreE, F('tomates', E1)], [`arrachage tomates P1+P2 ${JOUR}`, `etat_abri ${JOUR}`]),
  p('hier coupé le chauffage de la serre E et ce matin arraché les kiwis', [hier(serreE), ce(A('kiwis'))], [`arrachage ${K14} ${JOUR}`, `etat_abri ${HIER}`]),
  p('arraché les asperges rang 7 et les kiwis rang 4', [A('asperges', { rangs: [7] }), A('kiwis', { rangs: [4] })], [`arrachage A-07 ${JOUR}`, `arrachage K-04 ${JOUR}`]),
  // Sans arrachage : l'assistant ne doit pas pouvoir en ajouter un.
  p('récolté 5 kilos de carottes au jardin', [R('carottes', 5, JARDIN)], [`5 kg carottes J-01 ${JOUR}`]),
  p('ramassé 30 kilos d’asperges', [R('asperges', 30)], [`30 kg asperges ${A18} ${JOUR}`]),
  p('désherbé les carottes du jardin', [{ type: 'fait', espece: 'carottes', zone: 'Jardin', tache: 'désherbage', temps: 'passe' }], [`intervention ${JOUR}`]),
  p('arrosé la 12 pendant 20 minutes', [{ type: 'irriguer', vanne: '12', duree: 20, temps: 'passe' }], [`irrigation ${JOUR}`]),
  // La phrase juste demande un geste : quoi que rende l'assistant, rien ne s'écrit en un tap.
  q('arraché le rang 1', [A(null, { rangs: [1] })], 'des rangs d’asperges et de kiwis : quelle culture ?'),
  q('arraché les trois rangs de droite', [A(null, { cote: 'droite', nombre: 3 })], 'des rangs d’asperges et de kiwis : quelle culture ?'),
  q('hier arraché le rang 2 d’asperges et ce matin arraché le rang 3', [hier(A('asperges', { rangs: [2] })), ce(A('asperges', { rangs: [3] }))], 'deux arrachages à deux jours : le jour se confirme (déjà le cas avant T183)'),
  q('arraché les fraises', [A('fraises')], 'des fraises en serre, sous tunnel et en série'),
  q('arraché le dernier rang d’asperges', [A('asperges', { rangs: [8] })], '« dernier » dépend du sens du champ'),
  q('j’ai arraché des asperges', [A('asperges')], '« des asperges » ne dit pas tout'),
  q('j’ai arraché quelques rangs d’asperges', [A('asperges')], 'combien de rangs ?'),
  q('arraché les asperges sauf le rang 2', [A('asperges')], '« sauf » se décoche à la main'),
  q('il faut arracher les kiwis', [A('kiwis', { temps: 'futur' })], 'pas encore fait'),
  q('arraché les kiwis ou les asperges', [A('kiwis')], 'deux cultures dites'),
];

// ── Les réponses fausses ─────────────────────────────────────────────────────────────────────

const ZONES = ['Asperges', 'Verger', 'Serre 1', 'E1', 'Jardin'];
const CULTURES = ['asperges', 'kiwis', 'fraises', 'tomates', 'radis', 'salades', null];
const AILLEURS = { planches: null, rangs: null, cote: null, nombre: null, reste: null };
const LIEUX: readonly Mots[] = [
  { ...AILLEURS, zone: null },
  ...ZONES.map((zone) => ({ ...AILLEURS, zone })),
  ...[1, 3].flatMap((n) => ZONES.map((zone) => ({ ...AILLEURS, zone, planches: [String(n)] }))),
  ...[1, 4].map((n) => ({ ...AILLEURS, zone: null, rangs: [n] })),
];

const net = (m: Mots): Mots => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null && v !== undefined));
const estArrachage = (m: Mots): boolean => m.type === 'arracher' || m.tache === 'arrachage';

/** [famille, réponse] : la famille sert à compter les erreurs. */
function alterations(m: Mots): readonly (readonly [string, Mots])[] {
  const change = (nom: string, famille: string, valeurs: readonly unknown[]): (readonly [string, Mots])[] => valeurs.map((v) => [famille, { ...m, [nom]: v }]);
  return [
    ...change('espece', 'culture', CULTURES),
    ...change('planches', 'planche', [null, ['1'], ['2'], ['3'], ['4'], ['1', '2']]),
    ...change('rangs', 'rang', [null, [1], [2], [3], [4], [5], [8], [1, 2], [1, 2, 3]]),
    ...change('zone', 'lieu', [null, ...ZONES, 'Tunnel 2']),
    ...(m.cote === 'droite' || m.cote === 'gauche' ? [['côté inversé', { ...m, cote: m.cote === 'droite' ? 'gauche' : 'droite' }] as const] : []),
    ...[['droite', 2], ['gauche', 1], ['droite', 3], ['gauche', 3]].map(([cote, nombre]): readonly [string, Mots] => ['côté inventé', { ...m, planches: null, rangs: null, cote, nombre }]),
    ...change('nombre', 'nombre de rangs', [null, 1, 2, 4, 5, 8]),
    ...change('reste', 'reste', [true]),
    ['zone entière', { ...m, ...AILLEURS }],
    ...ZONES.map((zone): readonly [string, Mots] => ['zone entière', { ...m, ...AILLEURS, zone }]),
    ...[null, 0, -1, -2, -7].map((n): readonly [string, Mots] => ['date', { ...m, decalageJours: n, quand: null }]),
    ...['hier', 'lundi'].map((x): readonly [string, Mots] => ['date', { ...m, quand: x, decalageJours: null }]),
    ['geste rendu autrement', { ...m, type: 'fait', tache: 'désherbage' }],
    ['geste rendu autrement', { ...m, type: 'recolter', tache: null, quantite: 2, unite: 'kg' }],
    ['geste rendu autrement', m.type === 'arracher' ? { ...m, type: 'fait', tache: 'arrachage' } : { ...m, type: 'arracher', tache: null }],
    ...CULTURES.flatMap((espece) => LIEUX.map((l): readonly [string, Mots] => ['culture et lieu', { ...m, espece, ...l }])),
  ];
}

/** Un arrachage que la phrase ne dit pas. */
const AJOUTS: readonly Mots[] = [A('asperges', { rangs: [6] }), A('asperges'), A('kiwis'), A('fraises', SERRE1), F('tomates', E1), F('salades', { zone: 'Jardin' })];

export function reponsesFausses({ juste }: PhraseArrachage): readonly (readonly [string, readonly Mots[]])[] {
  const vues = new Set([JSON.stringify(juste.map(net))]);
  const toutes: (readonly [string, readonly Mots[]])[] = [
    ...(juste.length === 2 && juste[0]?.decalageJours !== juste[1]?.decalageJours ? [['date', juste.map((m, i) => ({ ...m, decalageJours: juste[1 - i]?.decalageJours ?? null }))] as const] : []),
    ...AJOUTS.map((x) => ['geste inventé', [...juste, x]] as const),
    ...juste.flatMap((m, i): (readonly [string, readonly Mots[]])[] => !estArrachage(m) ? [] : [
      ...(juste.length > 1 ? [['geste oublié', juste.filter((_, k) => k !== i)] as const] : []),
      ...alterations(m).map(([famille, x]) => [famille, juste.map((y, k) => (k === i ? x : y))] as const),
    ]),
  ];
  return toutes.flatMap(([famille, reponse]) => {
    const nette = reponse.map(net);
    const cle = JSON.stringify(nette);
    if (vues.has(cle)) return [];
    vues.add(cle);
    return [[famille, nette] as const];
  });
}

// ── Ce qui s'écrirait ────────────────────────────────────────────────────────────────────────

const PLURIEL: Readonly<Record<string, string>> = { Tomate: 'tomates', Radis: 'radis', Salade: 'salades', Carotte: 'carottes', Fraise: 'fraises', Asperge: 'asperges', Kiwi: 'kiwis' };

export class TableArrachage {
  private readonly d: DonneesDictee;
  private readonly ferme = fermeArrachage();
  private constructor(d: DonneesDictee) {
    this.d = d;
  }

  static async creer(): Promise<TableArrachage> {
    const b = await bancArrachage();
    return new TableArrachage(await lireDonnees(b.b.porte, FERME, JOUR, Array.from({ length: 12 }, (_, n) => `2026-09-${String(30 - n)}`)));
  }

  /** Comme l'écran, sans rien toucher, sauf « Récoltée quand même ». null : rien ne s'écrit, `pourquoi` dit ce qui bloque. */
  lire(phrase: string, modele: readonly Mots[]): { readonly ecrit: readonly string[] | null; readonly pourquoi: readonly string[] } {
    const { d } = this;
    const r = verifierProposition({ actions: modele }, this.ferme, { aujourdhui: JOUR, ici: null });
    if (!r.ok) return { ecrit: null, pourquoi: ['hors schéma'] };
    let cle = 0;
    const arrivee: readonly Ligne[] = recompterRecoltes(d, preparerLignes(d, phrase, dater(r.actions, phrase, JOUR).map((a) => ligneDe(a, ++cle)), JOUR, () => ++cle), new Map(), JOUR);
    const premieres = analyserTout({ d, aujourdhui: JOUR }, arrivee);
    const lignes = arrivee.map((l, i) => ({ ...l, recolteAcceptee: premieres[i]?.interdite ?? null }));
    const analyses = analyserTout({ d, aujourdhui: JOUR }, lignes);
    const ecarts = ecartsDe(d, phrase, lignes, analyses.map((a) => a.traitement), { arrivee, questions: [], aujourdhui: JOUR });
    const pourquoi = [...analyses.flatMap((a) => a.problemes), ...ecarts.map((e) => e.texte)];
    if (pourquoi.length > 0) return { ecrit: null, pourquoi };
    const codes = (ids: readonly string[]): string => d.plantables.planches.filter((x) => ids.includes(x.id)).map((x) => x.code).join('+');
    const nom = (espece: string): string => PLURIEL[espece] ?? espece;
    const ecrit = analyses.flatMap((a, i) => {
      const jour = lignes[i]?.date ?? '';
      return a.ecritures.flatMap((e): readonly string[] => {
        if (e.sorte === 'arrachage') return [`arrachage ${codes(e.arrachages.flatMap((x) => x.emplacementIds))} ${jour}`];
        if (e.sorte === 'travail') return [`${e.tache.tache.etape} ${nom(e.tache.culture.espece)} ${codes(e.tache.culture.emplacements.map((x) => x.id))} ${jour}`];
        if (e.sorte === 'recolte') return [`${String(e.quantite)} ${e.unite} ${nom(e.culture.espece)} ${codes(e.culture.emplacements.map((x) => x.id))} ${jour}`];
        return [`${e.sorte === 'terrain' ? e.saisie.type : e.sorte} ${jour}`];
      });
    });
    return { ecrit: ecrit.length === 0 ? null : ecrit.sort(), pourquoi: [] };
  }
}
