/**
 * Vue 3D (T32b) — ce que la 3D lit en plus du plan pour dessiner les plants, en LECTURE seule :
 * l'espèce et son profil de croissance, les dates de l'occupation (mise en place, récolte,
 * arrachage), l'écartement de l'itinéraire, les campagnes des pérennes, et ce qui est hors-sol
 * (zone `hors_sol` ou gouttière). Lu une fois à l'ouverture de la vue, hors du plan de la 2D : ni
 * l'écran Planches ni le démarrage n'en portent le coût. Aucune écriture, aucun champ nouveau.
 */
import { finOccupationSqlite, type DateCalendaire } from '@planif/core';
import { bornesCueillies, campagneEnCours, profilEffectif, saisonsCueillies, type DatesCroissance, type EntreePerenne, type ProfilCroissance, type SaisonCueillie } from '@planif/core/croissance';
import { cultureDesPlanches, parPlanche, perennesDesPlanches } from '@planif/core/perenne-de-recolte';
import { avecDensiteNotee } from '@planif/core/remplissage';
import type { PorteDonnees } from '@planif/sync';
import { enVigueur, listeTextes } from '../aujourdhui/calculs.ts';
import type { LigneLocale } from '../plan/calculs.ts';
import type { CultureDePlanche } from './plants.ts';

/** Écartement supposé (m) quand l'itinéraire n'en donne pas (semis à la volée, paramètres illisibles). */
export const ECARTEMENT_PAR_DEFAUT_M = 0.3;
/** Bornes de l'écartement lu : ni nul, ni plus large qu'une serre. */
const ECARTEMENT_MIN_M = 0.05;
const ECARTEMENT_MAX_M = 6;
/** Bornes de l'écart entre rangs saisi (cm), celles du cœur (ECART_ENTRE_RANGS_MIN_CM / MAX_CM, T43), recopiées pour ne pas tirer le cœur dans la vue 3D. */
const ECART_RANGS_MIN_CM = 5;
const ECART_RANGS_MAX_CM = 200;
/** Au-delà, une densité illisible plutôt que des rangs. */
const RANGS_SEMES_MAX = 24;

interface Campagne {
  readonly debut: DateCalendaire | null;
  readonly fin: DateCalendaire | null;
  /** T146 : dates des récoltes saisies, triées. */
  readonly cueillettes?: readonly DateCalendaire[];
}

/** T122a : place d'une occupation, en mètres sur une planche, en pains sur une gouttière ; position (m) depuis le début, si elle est saisie. */
export interface PlaceLue {
  readonly unite: 'longueur' | 'pains';
  readonly quantite: number;
  readonly positionM: number | null;
}

/** Une culture lue : de quoi fabriquer la `CultureDePlanche` de n'importe quelle semaine. */
export interface CultureLue {
  readonly espece: string;
  readonly profil: ProfilCroissance;
  readonly ecartementM: number;
  /** T35b : lue dans la densité de l'itinéraire de la série ; absente ou inconnue → alignés. */
  readonly disposition?: 'quinconce';
  /** T46 : écart entre rangs saisi (m) et rangs de la densité de la série ; absents → bandes égales. */
  readonly ecartEntreRangsM?: number;
  readonly rangsParPlanche?: number;
  /** T122a : rangs de la densité, avec ou sans écart saisi : la planche au naturel montre le vrai nombre de rangs. */
  readonly rangsSemes?: number;
  /** T122a : la part de l'emplacement que l'occupation prend ; absente : inconnue, donc toute la planche. */
  readonly place?: PlaceLue;
  /** T146 : dates des récoltes saisies d'une série, triées (celles d'une pérenne sont dans sa campagne). */
  readonly cueillettes?: readonly DateCalendaire[];
  readonly annuelle: DatesCroissance | null;
  readonly perenne: { readonly datePlantation: DateCalendaire; readonly dateArrachage: DateCalendaire | null; readonly campagnes: ReadonlyMap<number, Campagne>; /** T178 : ouvertes par les récoltes notées sans campagne. */ readonly saisons?: readonly SaisonCueillie[] } | null;
}

export interface CulturesLues {
  /** Par occupation. */
  readonly parOccupation: ReadonlyMap<string, CultureLue>;
  /** Emplacements hors-sol : dans une zone `hors_sol` (ou sous elle), gouttières, ou (T146) porteurs de pains. */
  readonly horsSol: ReadonlySet<string>;
  /** T146 : le jour de la lecture, pour les fruits de la semaine en cours. */
  readonly aujourdhui?: DateCalendaire;
  /** T122a : pains de chaque gouttière (T146 : et de chaque planche à pains). */
  readonly pains?: ReadonlyMap<string, number>;
}

export interface LignesPlants {
  readonly occupations: readonly LigneLocale[];
  readonly campagnes: readonly LigneLocale[];
  readonly zones: readonly LigneLocale[];
  readonly emplacements: readonly LigneLocale[];
  /** T146 : les saisies de récolte, toutes (le tri des corrections et annulations se fait ici). */
  readonly recoltes?: readonly LigneLocale[];
}

const texteOuNul = (v: string | number | null | undefined): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const dateOuNulle = (v: string | number | null | undefined): DateCalendaire | null => texteOuNul(v) as DateCalendaire | null;

interface DensiteLue {
  readonly facon?: unknown;
  readonly ecartementSurRangCm?: unknown;
  readonly grainesParMetre?: unknown;
  readonly disposition?: unknown;
  readonly ecartEntreRangsCm?: unknown;
  readonly rangsParPlanche?: unknown;
}

/** La densité des paramètres figés de la série, ou nulle si illisible. */
function densiteDe(parametres: string | number | null | undefined): DensiteLue | null {
  try {
    return typeof parametres === 'string' ? ((avecDensiteNotee((JSON.parse(parametres) ?? {}) as Readonly<Record<string, unknown>>) as { densite?: DensiteLue }).densite ?? null) : null;
  } catch {
    return null;
  }
}

/** Écartement (m) des plants d'après les paramètres figés de la série (texte JSON de l'itinéraire). */
export function ecartementDe(parametres: string | number | null | undefined): number {
  const densite = densiteDe(parametres);
  const m = densite?.facon === 'ecartement' && typeof densite.ecartementSurRangCm === 'number' ? densite.ecartementSurRangCm / 100 : densite?.facon === 'metre_lineaire' && typeof densite.grainesParMetre === 'number' && densite.grainesParMetre > 0 ? 1 / densite.grainesParMetre : ECARTEMENT_PAR_DEFAUT_M;
  return Number.isFinite(m) ? Math.min(ECARTEMENT_MAX_M, Math.max(ECARTEMENT_MIN_M, m)) : ECARTEMENT_PAR_DEFAUT_M;
}

/** L'écart entre rangs saisi (T43, m) et les rangs de la densité ; rien quand il est absent, hors bornes, à la volée ou illisible. */
function rangsDe(densite: DensiteLue | null): Pick<CultureLue, 'ecartEntreRangsM' | 'rangsParPlanche'> {
  const cm = densite?.facon === 'volee' ? null : densite?.ecartEntreRangsCm;
  const n = densite?.rangsParPlanche;
  return typeof cm === 'number' && cm >= ECART_RANGS_MIN_CM && cm <= ECART_RANGS_MAX_CM ? { ecartEntreRangsM: cm / 100, ...(typeof n === 'number' && Number.isInteger(n) && n >= 1 ? { rangsParPlanche: n } : {}) } : {};
}

/** T122a : les rangs de la densité, quand ce sont des rangs (pas à la volée). */
function rangsSemesDe(densite: DensiteLue | null): Pick<CultureLue, 'rangsSemes'> {
  const n = densite?.facon === 'volee' ? null : densite?.rangsParPlanche;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= RANGS_SEMES_MAX ? { rangsSemes: n } : {};
}

const nombreOuNul = (v: string | number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function placeDe(o: LigneLocale): Pick<CultureLue, 'place'> {
  const positionM = nombreOuNul(o.position_m);
  const metres = nombreOuNul(o.longueur_m);
  if (metres !== null && metres > 0) return { place: { unite: 'longueur', quantite: metres, positionM } };
  const pains = nombreOuNul(o.nombre_places);
  return pains !== null && pains > 0 ? { place: { unite: 'pains', quantite: pains, positionM } } : {};
}

interface Cueillette {
  readonly date: DateCalendaire;
  /** Emplacements saisis ; vide : toute la culture. */
  readonly emplacements: string;
}

/**
 * Les récoltes en vigueur (ni annulées ni remplacées), par série et par campagne ; sans l'une ni l'autre
 * (T178), par occupation de la pérenne qui était sur ses planches ce jour-là. Triées par date.
 */
function cueillettesPar(recoltes: readonly LigneLocale[], perennes: readonly LigneLocale[]): ReadonlyMap<string, readonly Cueillette[]> {
  const lues = recoltes.map((r) => {
    const sorte: 'correction' | 'annulation' | null = r.remplace_sorte === 'correction' || r.remplace_sorte === 'annulation' ? r.remplace_sorte : null;
    return { id: String(r.id), horodatage: String(r.horodatage), remplaceSorte: sorte, remplaceEvenementId: texteOuNul(r.remplace_evenement_id), ligne: r };
  });
  const par = new Map<string, Cueillette[]>();
  const surPlanches = parPlanche(perennes);
  for (const { ligne } of enVigueur(lues)) {
    const date = dateOuNulle(ligne.date);
    if (date === null) continue;
    const emplacements = texteOuNul(ligne.emplacement_ids) ?? '[]';
    const culture = texteOuNul(ligne.serie_id) ?? texteOuNul(ligne.campagne_id);
    const planches = culture === null ? listeTextes(emplacements) : [];
    const enPlace = perennesDesPlanches(date, planches, surPlanches(planches));
    const cles = culture !== null ? [culture] : cultureDesPlanches(date, planches, enPlace) === null ? [] : enPlace.map((o) => String(o.id));
    for (const cle of cles) {
      const liste = par.get(cle) ?? [];
      liste.push({ date, emplacements });
      par.set(cle, liste);
    }
  }
  for (const liste of par.values()) liste.sort((a, b) => (a.date < b.date ? -1 : 1));
  return par;
}

/** Les dates qui concernent cet emplacement : une récolte sans emplacement vaut pour toute la culture. */
function datesSur(liste: readonly Cueillette[] | undefined, emplacement: string | null): readonly DateCalendaire[] {
  return (liste ?? []).flatMap((c) => (emplacement === null || c.emplacements === '[]' || c.emplacements.includes(`"${emplacement}"`) ? [c.date] : []));
}

/** Les lignes lues → cultures par occupation et emplacements hors-sol. Pur. */
export function construireCultures(lignes: LignesPlants): CulturesLues {
  const campagnes = new Map<string, Map<number, Campagne>>();
  for (const c of lignes.campagnes) {
    const plantation = texteOuNul(c.plantation_id);
    if (plantation === null) continue;
    const parAnnee = campagnes.get(plantation) ?? new Map<number, Campagne>();
    parAnnee.set(Number(c.annee), { debut: dateOuNulle(c.debut_recolte_prevu), fin: dateOuNulle(c.fin_recolte_prevue) });
    campagnes.set(plantation, parAnnee);
  }
  const cueillies = cueillettesPar(
    lignes.recoltes ?? [],
    lignes.occupations.filter((o) => texteOuNul(o.plantation_id) !== null),
  );
  // Les identifiants des campagnes, pour y rattacher les récoltes.
  const idsDeCampagne = new Map(lignes.campagnes.map((c) => [`${String(c.plantation_id)} ${String(c.annee)}`, texteOuNul(c.id)] as const));
  const parOccupation = new Map<string, CultureLue>();
  for (const o of lignes.occupations) {
    const nom = texteOuNul(o.e_nom);
    if (nom === null) continue;
    const base = { espece: nom, profil: profilEffectif({ nom, profilCroissance: o.e_profil }), ...placeDe(o) };
    const plantation = texteOuNul(o.plantation_id);
    const emplacement = texteOuNul(o.emplacement_id);
    if (plantation !== null) {
      const datePlantation = dateOuNulle(o.p_plantation);
      if (datePlantation === null) continue;
      const connues = [...(campagnes.get(plantation) ?? new Map<number, Campagne>())];
      // T178 : une récolte sans campagne rejoint celle qui est en cours ce jour-là ; sinon elle ouvre la saison.
      const seules = (cueillies.get(String(o.id)) ?? []).map(({ date }) => ({ date, annee: connues.find(([annee, c]) => campagneEnCours({ annee, debutRecolte: c.debut, finRecolte: c.fin }, date))?.[0] }));
      const saisons = saisonsCueillies(seules.flatMap((s) => (s.annee === undefined ? [s.date] : [])));
      const siennes = new Map(
        connues.map(([annee, c]): [number, Campagne] => {
          const id = idsDeCampagne.get(`${plantation} ${String(annee)}`) ?? null;
          const dates = [...(id === null ? [] : datesSur(cueillies.get(id), emplacement)), ...seules.flatMap((s) => (s.annee === annee ? [s.date] : []))].sort();
          return [annee, dates.length === 0 ? c : { ...c, cueillettes: dates }];
        }),
      );
      parOccupation.set(String(o.id), { ...base, ecartementM: ECARTEMENT_PAR_DEFAUT_M, annuelle: null, perenne: { datePlantation, dateArrachage: dateOuNulle(o.p_arrachage), campagnes: siennes, ...(saisons.length === 0 ? {} : { saisons }) } });
      continue;
    }
    const serie = texteOuNul(o.serie_id);
    const dates = serie === null ? [] : datesSur(cueillies.get(serie), emplacement);
    const densite = densiteDe(o.s_parametres);
    parOccupation.set(String(o.id), {
      ...base,
      ecartementM: ecartementDe(o.s_parametres),
      ...(densite?.disposition === 'quinconce' ? { disposition: 'quinconce' as const } : {}),
      ...rangsDe(densite),
      ...rangsSemesDe(densite),
      ...(dates.length === 0 ? {} : { cueillettes: dates }),
      annuelle: {
        miseEnPlace: { prevue: dateOuNulle(o.s_mise_en_place) ?? dateOuNulle(o.prevu_du), reelle: dateOuNulle(o.reel_du) },
        debutRecolte: { prevue: dateOuNulle(o.s_debut_recolte), reelle: null },
        finRecolte: { prevue: dateOuNulle(o.s_fin_recolte), reelle: null },
        arrachage: { prevue: dateOuNulle(o.prevu_au), reelle: dateOuNulle(o.reel_au) },
      },
      perenne: null,
    });
  }

  const zonesHorsSol = new Set<string>();
  const parentes = new Map<string, string | null>();
  for (const z of lignes.zones) {
    parentes.set(String(z.id), texteOuNul(z.zone_parente_id));
    if (z.type_abri === 'hors_sol') zonesHorsSol.add(String(z.id));
  }
  const dansHorsSol = (zoneId: string): boolean => {
    for (let courante: string | null = zoneId, pas = 0; courante !== null && pas < 32; courante = parentes.get(courante) ?? null, pas += 1) {
      if (zonesHorsSol.has(courante)) return true;
    }
    return false;
  };
  const horsSol = new Set<string>();
  const aDesPains = (e: LigneLocale): boolean => (nombreOuNul(e.nombre_pains) ?? 0) > 0;
  for (const e of lignes.emplacements) if (e.sorte === 'gouttiere' || aDesPains(e) || dansHorsSol(String(e.zone_id))) horsSol.add(String(e.id));
  // Une gouttière se remplit par pains (T51), un par mètre quand le nombre n'est pas connu.
  const pains = new Map(lignes.emplacements.flatMap((e) => (e.sorte === 'gouttiere' || aDesPains(e) ? [[String(e.id), nombreOuNul(e.nombre_pains) ?? Math.max(1, Math.round(nombreOuNul(e.longueur_m) ?? 1))] as const] : [])));
  return { parOccupation, horsSol, pains };
}

/**
 * La campagne d'une pérenne au jour `jour` (T32f) : celle qui contient le jour, ou, à défaut, celle qui
 * commence dans les 28 jours, quelle que soit son année de rattachement. Aucune des deux : celle de
 * l'année du jour, ou une campagne vide (la plante suit son cycle annuel). T178 : hors campagne, la saison
 * ouverte par les récoltes.
 */
function campagneAu(campagnes: ReadonlyMap<number, Campagne>, saisons: readonly SaisonCueillie[], jour: DateCalendaire): { readonly campagne: EntreePerenne['campagne']; readonly cueillettes: readonly DateCalendaire[] | undefined; readonly saisonOuverte?: true } {
  const liste = [...campagnes].sort((x, y) => x[0] - y[0]).map(([annee, c]) => ({ annee, debutRecolte: c.debut, finRecolte: c.fin }));
  const enCours = liste.filter((c) => campagneEnCours(c, jour));
  const annee = Number(jour.slice(0, 4));
  const deCampagne = enCours.find((c) => c.debutRecolte !== null && c.debutRecolte <= jour) ?? enCours[0];
  if (deCampagne === undefined) {
    const ouvertes = saisons.map((s) => ({ campagne: { annee: Number(s.debut.slice(0, 4)), debutRecolte: s.debut, finRecolte: s.fin }, cueillettes: s.cueillettes })).filter((s) => campagneEnCours(s.campagne, jour));
    const saison = ouvertes.filter((s) => s.campagne.debutRecolte <= jour).at(-1) ?? ouvertes[0];
    if (saison !== undefined) return { ...saison, saisonOuverte: true };
  }
  const campagne = deCampagne ?? liste.find((c) => c.annee === annee) ?? { annee, debutRecolte: null, finRecolte: null };
  return { campagne, cueillettes: campagnes.get(campagne.annee)?.cueillettes };
}

/** La culture de la semaine dont le lundi est `jour`. Une pérenne sans campagne en cours suit son cycle annuel. */
export function cultureAu(c: CultureLue, jour: DateCalendaire): CultureDePlanche {
  if (c.perenne === null) {
    // L'espèce, le profil, l'écartement et les rangs (T46) passent tels quels.
    let dates = c.annuelle ?? { miseEnPlace: { prevue: null, reelle: null }, debutRecolte: { prevue: null, reelle: null }, finRecolte: { prevue: null, reelle: null }, arrachage: { prevue: null, reelle: null } };
    if (c.cueillettes !== undefined) {
      // T146 : les récoltes saisies bornent la période (cœur).
      const { debut, fin } = bornesCueillies(dates.debutRecolte.prevue, dates.finRecolte.prevue, c.cueillettes);
      dates = { ...dates, debutRecolte: { ...dates.debutRecolte, reelle: debut === dates.debutRecolte.prevue ? null : debut }, finRecolte: { ...dates.finRecolte, prevue: fin } };
    }
    return { ...c, disposition: c.disposition ?? 'alignee', croissance: { sorte: 'annuelle', dates } };
  }
  const campagnes = new Map(
    [...c.perenne.campagnes].map(([annee, x]): [number, Campagne] => {
      return [annee, x.cueillettes === undefined ? x : { ...x, ...bornesCueillies(x.debut, x.fin, x.cueillettes) }];
    }),
  );
  const { campagne, cueillettes, saisonOuverte } = campagneAu(campagnes, c.perenne.saisons ?? [], jour);
  return {
    espece: c.espece,
    profil: c.profil,
    ecartementM: c.ecartementM,
    ...(cueillettes === undefined ? {} : { cueillettes }),
    ...(saisonOuverte === true ? { saisonOuverte } : {}),
    croissance: {
      sorte: 'perenne',
      entree: { plantation: { datePlantation: c.perenne.datePlantation, dateArrachage: c.perenne.dateArrachage }, campagne },
    },
  };
}

/** La culture sans ses récoltes saisies (« Prévu seul »). */
export function sansCueillettes(c: CultureLue): CultureLue {
  const reste: { -readonly [K in keyof CultureLue]: CultureLue[K] } = { ...c };
  delete reste.cueillettes;
  if (reste.perenne === null) return reste;
  const campagnes = new Map([...reste.perenne.campagnes].map(([annee, x]): [number, Campagne] => [annee, { debut: x.debut, fin: x.fin }]));
  return { ...reste, perenne: { datePlantation: reste.perenne.datePlantation, dateArrachage: reste.perenne.dateArrachage, campagnes } };
}

/** Les récoltes de la période affichée, et toutes les corrections et annulations (elles visent parfois plus ancien). */
const SQL_RECOLTES = "SELECT id, serie_id, campagne_id, date, horodatage, remplace_sorte, remplace_evenement_id, emplacement_ids FROM evenement WHERE ferme_id = ? AND type = 'recolte' AND (date >= ? OR remplace_sorte IS NOT NULL) ORDER BY id";

/** Lit les lignes de la ferme par la porte (5 requêtes, colonnes utiles seulement, zones supprimées exclues (T11f)) et construit les cultures. */
async function lireLignes(porte: PorteDonnees, fermeId: string): Promise<LignesPlants> {
  const [occupations, campagnes, zones, emplacements] = await Promise.all([
    porte.lire<LigneLocale>(
      `SELECT o.id, o.plantation_id, o.serie_id, o.emplacement_id, o.prevu_du, ${finOccupationSqlite('o')} AS prevu_au, o.reel_du, o.reel_au, o.longueur_m, o.nombre_places, o.position_m,
         s.parametres AS s_parametres, s.prevu_mise_en_place AS s_mise_en_place, s.prevu_debut_recolte AS s_debut_recolte, s.prevu_fin_recolte AS s_fin_recolte,
         p.date_plantation AS p_plantation, p.date_arrachage AS p_arrachage, p.espece_id, e.nom AS e_nom, e.profil_croissance AS e_profil
       FROM occupation o
       LEFT JOIN serie s ON s.id = o.serie_id
       LEFT JOIN plantation p ON p.id = o.plantation_id
       LEFT JOIN espece e ON e.id = COALESCE(s.espece_id, p.espece_id)
       WHERE o.ferme_id = ? AND o.supprime_le IS NULL AND (o.serie_id IS NOT NULL OR o.plantation_id IS NOT NULL)`,
      [fermeId],
    ),
    porte.lire<LigneLocale>('SELECT id, plantation_id, annee, debut_recolte_prevu, fin_recolte_prevue FROM campagne WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
    porte.lire<LigneLocale>('SELECT id, zone_parente_id, type_abri FROM zone WHERE ferme_id = ? AND supprime_le IS NULL', [fermeId]),
    porte.lire<LigneLocale>('SELECT id, zone_id, sorte, longueur_m, nombre_pains FROM emplacement WHERE ferme_id = ?', [fermeId]),
  ]);
  return { occupations, campagnes, zones, emplacements };
}

/** Le jour du téléphone, 'AAAA-MM-JJ'. */
function jourCourant(): DateCalendaire {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as DateCalendaire;
}

/** Une lecture seule des cultures, avec les récoltes saisies depuis `depuis` ('' : toutes). */
export async function lireCultures(porte: PorteDonnees, fermeId: string, depuis = ''): Promise<CulturesLues> {
  const [lignes, recoltes] = await Promise.all([lireLignes(porte, fermeId), porte.lire<LigneLocale>(SQL_RECOLTES, [fermeId, depuis])]);
  return { ...construireCultures({ ...lignes, recoltes }), aujourdhui: jourCourant() };
}

/**
 * T146 : les cultures, relues quand une récolte est saisie, corrigée ou annulée pendant que la vue est
 * ouverte (le reste vient avec le plan). Les récoltes ne sont lues qu'une fois à l'ouverture, par la
 * surveillance elle-même. `depuis` : le premier jour affichable. Rend l'arrêt.
 */
export async function suivreCultures(porte: PorteDonnees, fermeId: string, depuis: DateCalendaire | '', surCultures: (c: CulturesLues) => void): Promise<() => void> {
  let lignes: LignesPlants | null = null;
  let recoltes: readonly LigneLocale[] | null = null;
  const emettre = (): void => {
    if (lignes !== null && recoltes !== null) surCultures({ ...construireCultures({ ...lignes, recoltes }), aujourdhui: jourCourant() });
  };
  let vues: string | null = null;
  // En même temps que le reste, pas après : sur la grande ferme, l'ouverture attendait 2 s de plus.
  const arreter = porte.surveiller<LigneLocale>({ sql: SQL_RECOLTES, parametres: [fermeId, depuis], tables: ['evenement'] }, (lues) => {
    const signature = JSON.stringify(lues);
    if (signature === vues) return;
    vues = signature;
    recoltes = lues;
    emettre();
  });
  try {
    lignes = await lireLignes(porte, fermeId);
  } catch (erreur) {
    arreter();
    throw erreur;
  }
  emettre();
  return arreter;
}
