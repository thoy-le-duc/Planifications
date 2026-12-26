/**
 * T142 — les ordres d'une plantation (T154 : les corriger, les arracher), pour l'écran de saisie comme pour « Valider » de la dictée : les
 * lignes de `preparerPlantation`, vérifiées par les règles que le serveur rejoue. Une plantation, une
 * transaction. Annuler : suppression douce, jamais de DELETE.
 */
import { validerOccupationDePlantation, validerPlantation } from '@planif/core';
import { recoltesDePlantation, type LigneOutil, type RecolteJugee } from '@planif/core/perenne-de-recolte';
import { annulerArrachage, arracherPlantation, corrigerDateArrachage, corrigerPlantation, dateEnClair, preparerPlantation, type CorrectionPlantation, type ErreurArrachage, type SuiteDePlantation } from '@planif/core/plantation';
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { bornesHistorique, EN_VIGUEUR, enVigueur, lireChaines } from '../aujourdhui/calculs.ts';
import { generateur } from '../serie/ecritures.ts';
import type { PlantationAEcrire } from './calculs.ts';

/** Une ligne refusée par les règles du serveur : jamais écrite. */
export class PlantationRefusee extends Error {}

type Valeur = string | number | null;

function inserer(table: 'plantation' | 'occupation', l: Readonly<Record<string, Valeur>>): OrdreEcriture {
  const colonnes = Object.keys(l);
  return { sql: `INSERT INTO ${table} (${colonnes.join(', ')}) VALUES (${colonnes.map(() => '?').join(', ')})`, parametres: Object.values(l) };
}

const horloge = (): Date => new Date();
const deux = (n: number): string => String(n).padStart(2, '0');
/** Le jour du téléphone (heure locale). */
const jourDe = (d: Date): string => `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;

export function ordresPlantation(fermeId: string, p: PlantationAEcrire, maintenant: () => Date = horloge): { readonly id: string; readonly ordres: readonly OrdreEcriture[] } {
  // T154 : un jour encore à venir est prévu, pas fait.
  const { plantation, occupations } = preparerPlantation({ ...p, fermeId, aVenir: p.datePlantation > jourDe(maintenant()) }, generateur(maintenant));
  const lue = validerPlantation(plantation);
  if (!lue.ok) throw new PlantationRefusee(lue.erreur.message);
  for (const o of occupations) {
    const r = validerOccupationDePlantation(o, lue.valeur);
    if (!r.ok) throw new PlantationRefusee(r.erreur.message);
  }
  const iso = maintenant().toISOString();
  const horodatee = (l: Readonly<Record<string, Valeur>>) => ({ ...l, cree_le: iso, modifie_le: iso });
  return { id: lue.valeur.id, ordres: [inserer('plantation', horodatee(plantation)), ...occupations.map((o) => inserer('occupation', horodatee(o)))] };
}

type Table = 'plantation' | 'occupation';
const marquer = (table: Table, id: string, supprimeLe: string | null, iso: string): OrdreEcriture => ({ sql: `UPDATE ${table} SET supprime_le = ?, modifie_le = ? WHERE id = ?`, parametres: [supprimeLe, iso, id] });

/** T178 : ce qui resterait d'une récolte sans série ni campagne, avec le nom de sa culture. */
interface RecolteNommee extends RecolteJugee {
  readonly espece: string | null;
}

/** T178 : une récolte n'aurait plus de culture, la plantation ne se supprime pas (le serveur le refuserait aussi). Rien n'est écrit. */
export class PlantationRecoltee extends Error {
  readonly recolte: RecolteJugee;
  readonly arrachee: boolean;
  constructor(recolte: RecolteJugee, arrachee: boolean) {
    super('plantation : une récolte n’aurait plus de culture');
    this.recolte = recolte;
    this.arrachee = arrachee;
  }
}

/** « 10 mai », « 10 mai 2022 » une autre année que celle d'aujourd'hui. */
function jourDit(date: string, aujourdhui: string): string {
  const [annee = '', mois = '', jour = ''] = date.split('-');
  const nom = new Date(Date.UTC(2000, Number(mois) - 1, 1)).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' });
  return `${jour === '01' ? '1er' : String(Number(jour))} ${nom}${annee === aujourdhui.slice(0, 4) ? '' : ` ${annee}`}`;
}

/** Une récolte récente s'annule dans l'historique d'Aujourd'hui, qui ne remonte pas plus loin ; une ancienne, nulle part. */
const siErreur = (date: string, aujourdhui: string): readonly string[] =>
  date >= bornesHistorique(aujourdhui, new Date()).depuis && date <= aujourdhui ? ['Si la récolte est une erreur : annulez-la dans l’historique d’Aujourd’hui.'] : [];

/** L'issue qui vaut toujours, récolte ancienne comprise : lui rendre sa culture. */
const SI_AUTRE_CULTURE = 'Si c’était une autre culture : notez-la sur les mêmes planches avec «\u00a0Culture pérenne\u00a0» dans Planches, puis arrachez-la si elle n’est plus là';

/** Pourquoi la plantation ne se supprime pas, puis une issue par ligne ; null : une autre erreur. */
export function phraseRecoltee(erreur: unknown, aujourdhui: string): string | null {
  if (!(erreur instanceof PlantationRecoltee)) return null;
  const { recolte, arrachee } = erreur;
  return [
    `La récolte du ${dateEnClair(recolte.date, 'jour')} n’aurait plus de culture : cette plantation ne se supprime pas.`,
    arrachee ? '«\u00a0Arracher\u00a0» est déjà noté : elle ne prend plus de place.' : 'Si les plants ne sont plus là : touchez «\u00a0Arracher\u00a0» dans Planches.',
    `${SI_AUTRE_CULTURE}. Supprimez ensuite celle-ci.`,
    ...siErreur(recolte.date, aujourdhui),
  ].join('\n');
}

/** Pourquoi une date est refusée à cause d'une récolte, puis une issue par ligne. */
export function phraseDateRecoltee(raison: 'apres_recolte' | 'avant_recolte', le: string, aujourdhui: string): string {
  const jour = dateEnClair(le, 'jour');
  return [`Impossible : la récolte du ${jour} n’aurait plus de culture.`, `Si la date est fausse : choisissez le ${jour} ou ${raison === 'apres_recolte' ? 'avant' : 'après'}.`, `${SI_AUTRE_CULTURE}.`, ...siErreur(le, aujourdhui)].join('\n');
}

/** « La récolte du 10 mai restera notée pour Fraise. » ; null : aucune récolte ne change de culture. */
export function phraseGardees(gardees: readonly RecolteNommee[], aujourdhui: string): string | null {
  const [premiere] = gardees;
  if (premiere === undefined) return null;
  const noms = [...new Set(gardees.map((r) => r.espece))];
  const [nom] = noms;
  const pour = noms.length === 1 && nom !== null && nom !== undefined ? `pour ${nom}` : 'sur ses planches';
  return gardees.length === 1 ? `La récolte du ${jourDit(premiere.date, aujourdhui)} restera notée ${pour}.` : `${String(gardees.length)} récoltes, la première du ${jourDit(premiere.date, aujourdhui)}, resteront notées ${pour}.`;
}

/** Annuler : la plantation et ses occupations encore actives, supprimées doucement. */
export async function ordresSuppressionPlantation(porte: PorteDonnees, id: string): Promise<readonly OrdreEcriture[]> {
  return (await preparerSuppression(porte, [id])).ordres;
}

/** Ce que la même écriture fait d'autre, dont le jugement des récoltes tient compte. */
export interface MemeEcriture {
  /** Récoltes qu'elle annule. */
  readonly annulees?: ReadonlySet<string>;
  readonly gestes?: Gestes;
}

/**
 * La suppression (ensemble, de plusieurs plantations), et de quoi rétablir exactement les lignes supprimées ;
 * `PlantationRecoltee` si une récolte n'aurait plus de culture. `gardees` : celles qui restent à une voisine.
 */
export async function preparerSuppression(
  porte: PorteDonnees,
  plantationIds: readonly string[],
  { annulees = new Set(), gestes = new Map() }: MemeEcriture = {},
  maintenant: () => Date = horloge,
): Promise<{ readonly ordres: readonly OrdreEcriture[]; readonly retablir: () => readonly OrdreEcriture[]; readonly gardees: readonly RecolteNommee[] }> {
  const iso = maintenant().toISOString();
  const actives = async (table: Table, colonne: 'id' | 'plantation_id', id: string) => (await porte.lire<{ readonly id: string }>(`SELECT id FROM ${table} WHERE ${colonne} = ? AND supprime_le IS NULL`, [id])).map((l) => ({ table, id: l.id }));
  const lignes: { readonly table: Table; readonly id: string }[] = [];
  for (const id of plantationIds) lignes.push(...(await actives('plantation', 'id', id)), ...(await actives('occupation', 'plantation_id', id)));
  const { perdues, gardees } = await jugerRecoltes(porte, new Map([...gestes, ...lignes.flatMap((l) => (l.table === 'occupation' ? [[l.id, null] as const] : []))]), annulees);
  if (perdues[0] !== undefined) {
    const enTerre = await porte.lire(`SELECT id FROM plantation WHERE date_arrachage IS NULL AND id IN (SELECT value FROM json_each(?)) LIMIT 1`, [JSON.stringify(plantationIds)]);
    throw new PlantationRecoltee(perdues[0], enTerre.length === 0);
  }
  return {
    ordres: lignes.map((l) => marquer(l.table, l.id, iso, iso)),
    retablir: () => lignes.map((l) => marquer(l.table, l.id, null, maintenant().toISOString())),
    gardees,
  };
}

// ── Corriger, arracher (T154) ────────────────────────────────────────────────────────────────

type LigneLocale = Readonly<Record<string, Valeur>>;
type Ligne = Readonly<Record<string, Valeur>>;

/** Ce qui est demandé ne correspond plus à la base (synchro, autre écran), ou n'a jamais été possible. Rien n'est écrit. */
export class PlantationChangee extends Error {
  readonly raison: ErreurArrachage | 'apres_arrachage' | 'apres_campagne' | 'apres_recolte' | 'avant_recolte' | 'pas_arrachee' | 'introuvable' | 'changee';
  /** Le jour de la récolte qui l'empêche ('apres_recolte', 'avant_recolte'), quand elle n'aurait plus de culture. */
  readonly le: string | null;
  constructor(raison: PlantationChangee['raison'], le: string | null = null) {
    super(`plantation : ${raison}`);
    this.raison = raison;
    this.le = le;
  }
}

/** Une écriture, et de quoi la défaire en entier. */
export interface Changement {
  readonly ordres: readonly OrdreEcriture[];
  /** Relit d'abord : si une ligne a changé depuis, rien n'est défait (`PlantationChangee`). */
  readonly retablir: () => Promise<readonly OrdreEcriture[]>;
  /** Ce que `retablir` fera des occupations. */
  readonly annulation: Gestes;
}

interface Etat {
  readonly plantation: LigneLocale;
  readonly occupations: readonly LigneLocale[];
}

/** Les occupations qu'une écriture change, par identifiant : les colonnes changées, ou null, supprimée. */
export type Gestes = ReadonlyMap<string, Ligne | null>;

/**
 * T161, T178 : les récoltes en vigueur sans série ni campagne depuis le début de ces occupations, et les pérennes
 * de leurs planches. Ce qu'elles deviennent est décidé par le cœur, comme sur le serveur (apps/api, recoltes-de-planches.ts).
 */
async function lireSurPlace(porte: PorteDonnees, occupationIds: readonly string[]): Promise<{ readonly recoltes: readonly LigneLocale[]; readonly occupations: readonly LigneLocale[] }> {
  if (occupationIds.length === 0) return { recoltes: [], occupations: [] };
  const occupations = await porte.lire<LigneLocale>(
    `SELECT DISTINCT o.id, o.ferme_id, o.plantation_id, o.emplacement_id, o.prevu_du, o.prevu_au, o.reel_du, o.reel_au, p.espece_id, p.variete_id, e.nom AS espece
      FROM occupation s
      JOIN occupation o ON o.emplacement_id = s.emplacement_id AND +o.ferme_id = s.ferme_id AND o.supprime_le IS NULL
      JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id AND p.supprime_le IS NULL
      LEFT JOIN espece e ON e.id = p.espece_id AND (e.ferme_id = p.ferme_id OR e.ferme_id IS NULL)
      WHERE s.id IN (SELECT value FROM json_each(?)) AND s.supprime_le IS NULL`,
    [JSON.stringify(occupationIds)],
  );
  const touchees = new Set(occupationIds);
  const [depuis] = occupations.filter((o) => touchees.has(String(o.id))).map((o) => String(o.reel_du ?? o.prevu_du)).sort();
  const fermeId = String(occupations[0]?.ferme_id);
  if (depuis === undefined) return { recoltes: [], occupations };
  // Par l'index `serie` : les récoltes sans série seules, depuis ces occupations.
  const recoltes = await porte.lire<LigneLocale>(
    `SELECT e.id, e.date, e.emplacement_ids FROM evenement e
      WHERE e.serie_id IS NULL AND e.ferme_id = ? AND e.type = 'recolte' AND e.date >= ? AND e.campagne_id IS NULL AND ${EN_VIGUEUR} ORDER BY e.date, e.id`,
    [fermeId, depuis, ...(await lireChaines((sql, p) => porte.lire(sql, p), fermeId))],
  );
  return { recoltes, occupations };
}

/** Ce que deviennent les récoltes si toute l'écriture passe ; `annulees` : celles qu'elle annule aussi. */
async function jugerRecoltes(porte: PorteDonnees, gestes: Gestes, annulees: ReadonlySet<string> = new Set()): Promise<{ readonly perdues: readonly RecolteJugee[]; readonly gardees: readonly RecolteNommee[] }> {
  const { recoltes, occupations } = await lireSurPlace(porte, [...gestes.keys()]);
  const apres = occupations.flatMap((o) => {
    const geste = gestes.get(String(o.id));
    return geste === undefined ? [o] : geste === null ? [] : [{ ...o, ...geste }];
  });
  const r = recoltesDePlantation(recoltes.filter((x) => !annulees.has(String(x.id))), occupations.filter((o) => gestes.has(String(o.id))), apres);
  return { perdues: r.perdues, gardees: nommer(r.gardees, occupations) };
}

/** Les noms de culture des récoltes qui restent à une voisine. */
export const nommer = (gardees: readonly RecolteJugee[], occupations: readonly LigneOutil[]): readonly RecolteNommee[] =>
  gardees.map((r) => {
    const nom = r.especeId === null ? undefined : occupations.find((o) => o.espece_id === r.especeId)?.espece;
    return { ...r, espece: typeof nom === 'string' ? nom : null };
  });

interface LigneRecolte {
  readonly id: string;
  readonly date: string;
  readonly horodatage: string;
  readonly remplace_sorte: 'correction' | 'annulation' | null;
  readonly remplace_evenement_id: string | null;
}

/** Campagnes et récoltes en vigueur d'une plantation : on ne plante pas après elles. */
export async function lireSuite(porte: PorteDonnees, plantationId: string): Promise<Required<SuiteDePlantation>> {
  const [campagnes, recoltes, surPlace] = await Promise.all([
    porte.lire<{ readonly annee: number }>('SELECT annee FROM campagne WHERE plantation_id = ? AND supprime_le IS NULL', [plantationId]),
    lireRecoltesDeCampagne(porte, plantationId),
    porte.lire<{ readonly id: string }>('SELECT id FROM occupation WHERE plantation_id = ? AND supprime_le IS NULL', [plantationId]).then((l) => lireSurPlace(porte, l.map((o) => o.id))),
  ]);
  return { campagnes: campagnes.map((c) => c.annee), recoltes, surPlace };
}

async function lireRecoltesDeCampagne(porte: PorteDonnees, plantationId: string): Promise<readonly string[]> {
  const recoltes = await porte.lire<LigneRecolte>(
    "SELECT e.id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id FROM evenement e JOIN campagne c ON c.id = e.campagne_id AND c.ferme_id = e.ferme_id WHERE c.plantation_id = ? AND c.supprime_le IS NULL AND e.type = 'recolte'",
    [plantationId],
  );
  return enVigueur(recoltes.map((r) => ({ id: r.id, date: r.date, horodatage: r.horodatage, remplaceSorte: r.remplace_sorte, remplaceEvenementId: r.remplace_evenement_id }))).map((r) => r.date);
}

export async function lireEtat(porte: PorteDonnees, id: string): Promise<Etat> {
  const [plantation] = await porte.lire<LigneLocale>('SELECT * FROM plantation WHERE id = ? AND supprime_le IS NULL', [id]);
  if (plantation === undefined) throw new PlantationChangee('introuvable');
  return { plantation, occupations: await porte.lire<LigneLocale>('SELECT * FROM occupation WHERE plantation_id = ? AND supprime_le IS NULL ORDER BY id', [id]) };
}

/** Une ligne n'entre dans la file que si le serveur l'accepte. */
function verifier({ plantation, occupations }: Etat): void {
  const p = validerPlantation(plantation);
  if (!p.ok) throw new PlantationRefusee(p.erreur.message);
  for (const o of occupations) {
    const r = validerOccupationDePlantation(o, p.valeur);
    if (!r.ok) throw new PlantationRefusee(r.erreur.message);
  }
}

/** Les colonnes changées d'une ligne, avant et après. */
interface Retouche {
  readonly table: Table;
  readonly id: string;
  readonly avant: Ligne;
  readonly apres: Ligne;
}

function retouche(table: Table, l: LigneLocale, voulu: Ligne): Retouche[] {
  const colonnes = Object.keys(voulu).filter((c) => (l[c] ?? null) !== (voulu[c] ?? null));
  if (colonnes.length === 0) return [];
  const garder = (x: Ligne): Ligne => Object.fromEntries(colonnes.map((c) => [c, x[c] ?? null]));
  return [{ table, id: String(l.id), avant: garder(l), apres: garder(voulu) }];
}

function modifier(table: Table, id: string, valeurs: Ligne, iso: string): OrdreEcriture {
  const colonnes = [...Object.keys(valeurs), 'modifie_le'];
  return { sql: `UPDATE ${table} SET ${colonnes.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, parametres: [...Object.values(valeurs), iso, id] };
}

/** `creees` : les plantations ajoutées (supprimées doucement à l'annulation). `raison` : ce que dit le refus, à l'aller comme au retour, si une récolte n'aurait plus de culture (T178). */
async function changement(porte: PorteDonnees, creees: readonly Ligne[], retouches: readonly Retouche[], raison: 'apres_recolte' | 'avant_recolte', maintenant: () => Date): Promise<Changement> {
  const gestes = (cote: 'avant' | 'apres'): Gestes => new Map(retouches.filter((r) => r.table === 'occupation').map((r) => [r.id, r[cote]]));
  const juger = async (g: Gestes): Promise<void> => {
    const { perdues } = await jugerRecoltes(porte, g);
    // Planter : pas après la première ; arracher : pas avant la dernière.
    const jours = perdues.map((r) => r.date).sort();
    const perdue = jours.at(raison === 'apres_recolte' ? 0 : -1);
    if (perdue !== undefined) throw new PlantationChangee(raison, perdue);
  };
  await juger(gestes('apres'));
  const iso = maintenant().toISOString();
  return {
    annulation: gestes('avant'),
    // Le serveur lit dans l'ordre : une planche ne passe que d'une plantation encore en place vers sa copie,
    // déjà là. La copie, les planches, puis l'origine ; à l'annulation, l'origine d'abord, la copie en dernier.
    ordres: [
      ...creees.map((l) => inserer('plantation', { ...l, cree_le: iso, modifie_le: iso })),
      ...[...retouches.filter((r) => r.table === 'occupation'), ...retouches.filter((r) => r.table === 'plantation')].map((r) => modifier(r.table, r.id, r.apres, iso)),
    ],
    retablir: async () => {
      for (const { table, id, apres } of [...creees.map((l) => ({ table: 'plantation' as const, id: String(l.id), apres: l })), ...retouches]) {
        const [l] = await porte.lire<LigneLocale>(`SELECT * FROM ${table} WHERE id = ? AND supprime_le IS NULL`, [id]);
        if (l === undefined || Object.entries(apres).some(([c, v]) => (l[c] ?? null) !== (v ?? null))) throw new PlantationChangee('changee');
      }
      await juger(gestes('avant'));
      const quand = maintenant().toISOString();
      return [...[...retouches.filter((r) => r.table === 'plantation'), ...retouches.filter((r) => r.table === 'occupation')].map((r) => modifier(r.table, r.id, r.avant, quand)), ...creees.map((l) => marquer('plantation', String(l.id), quand, quand))];
    },
  };
}

export interface DemandeArrachage {
  readonly plantationId: string;
  readonly date: string;
  /** Les planches nommées à l'écran : celles-là, ni plus ni moins. */
  readonly emplacementIds: readonly string[];
}

/**
 * Les arrachages d'une validation, dans l'ordre : le second d'une même plantation (« les 7 de gauche hier, le
 * reste aujourd'hui ») part de ce que le premier laisse. Rend aussi une plantation arrachée, preuve de l'écriture.
 */
export async function preparerArrachages(porte: PorteDonnees, demandes: readonly DemandeArrachage[], maintenant: () => Date = horloge): Promise<Changement & { readonly arracheeId: string | null }> {
  const nouvelId = generateur(maintenant);
  const lus = new Map<string, Etat>();
  const etats = new Map<string, Etat>();
  const creees: Ligne[] = [];
  let arracheeId: string | null = null;
  for (const { plantationId, date, emplacementIds } of demandes) {
    const etat = etats.get(plantationId) ?? (await lireEtat(porte, plantationId));
    if (!lus.has(plantationId)) lus.set(plantationId, etat);
    const r = arracherPlantation({ ...etat, date, emplacementIds }, nouvelId);
    if (!r.ok) throw new PlantationChangee(r.erreur);
    const plantation = r.nouvelle === null ? { ...etat.plantation, date_arrachage: r.arrachee.date_arrachage } : etat.plantation;
    const occupations = etat.occupations.map((o): LigneLocale => ({ ...o, ...r.occupations.find((x) => x.id === o.id) }));
    const restees = occupations.filter((o) => o.plantation_id === plantationId);
    const parties = occupations.filter((o) => o.plantation_id !== plantationId);
    verifier({ plantation, occupations: restees });
    if (r.nouvelle !== null) {
      verifier({ plantation: r.nouvelle, occupations: parties });
      creees.push(r.nouvelle);
      etats.set(r.arrachee.id, { plantation: r.nouvelle, occupations: parties });
    }
    etats.set(plantationId, { plantation, occupations: restees });
    arracheeId ??= r.arrachee.id;
  }
  const apres = [...etats.values()].flatMap((e) => e.occupations);
  const retouches = [...lus].flatMap(([id, lu]) => [
    ...retouche('plantation', lu.plantation, { date_arrachage: etats.get(id)?.plantation.date_arrachage ?? null }),
    ...lu.occupations.flatMap((o) => {
      const v = apres.find((x) => x.id === o.id);
      return v === undefined ? [] : retouche('occupation', o, { plantation_id: v.plantation_id ?? null, reel_du: v.reel_du ?? null, reel_au: v.reel_au ?? null });
    }),
  ]);
  return { ...(await changement(porte, creees, retouches, 'avant_recolte', maintenant)), arracheeId };
}

export interface DemandeCorrection {
  readonly plantationId: string;
  readonly correction: CorrectionPlantation;
}

/** Corriger la date, la variété, le nombre de plants : chaque plantation et toutes ses planches, en un seul lot. */
export async function preparerCorrections(porte: PorteDonnees, demandes: readonly DemandeCorrection[], aujourdhui: string, maintenant: () => Date = horloge): Promise<Changement> {
  const retouches: Retouche[] = [];
  for (const { plantationId, correction } of demandes) {
    const etat = await lireEtat(porte, plantationId);
    const r = corrigerPlantation({ ...etat, ...(await lireSuite(porte, plantationId)) }, correction, aujourdhui);
    if (!r.ok) throw new PlantationChangee(r.erreur, 'sansCulture' in r ? r.le : null);
    const occupations = etat.occupations.map((o) => {
      const v = r.occupations.find((x) => x.id === o.id);
      return v === undefined ? o : { ...o, prevu_du: v.prevu_du, reel_du: v.reel_du };
    });
    verifier({ plantation: { ...etat.plantation, ...r.plantation }, occupations });
    retouches.push(
      ...retouche('plantation', etat.plantation, r.plantation),
      ...etat.occupations.flatMap((o, i) => retouche('occupation', o, { prevu_du: occupations[i]?.prevu_du ?? null, reel_du: occupations[i]?.reel_du ?? null })),
    );
  }
  return changement(porte, [], retouches, 'apres_recolte', maintenant);
}

export const preparerCorrection = (porte: PorteDonnees, plantationId: string, correction: CorrectionPlantation, aujourdhui: string, maintenant?: () => Date): Promise<Changement> => preparerCorrections(porte, [{ plantationId, correction }], aujourdhui, maintenant);

/** Défaire un arrachage à tout moment : la plantation arrachée rouvre à part, avec son identifiant et ses attributs. */
export async function preparerAnnulationArrachage(porte: PorteDonnees, plantationId: string, maintenant: () => Date = horloge): Promise<Changement> {
  const etat = await lireEtat(porte, plantationId);
  const r = annulerArrachage(etat);
  if (!r.ok) throw new PlantationChangee(r.erreur);
  const occupations = etat.occupations.map((o): LigneLocale => ({ ...o, ...r.occupations.find((x) => x.id === o.id) }));
  verifier({ plantation: { ...etat.plantation, date_arrachage: null }, occupations });
  return changement(porte, [], [...etat.occupations.flatMap((o) => retouche('occupation', o, { reel_au: null })), ...retouche('plantation', etat.plantation, { date_arrachage: null })], 'avant_recolte', maintenant);
}

export async function preparerDateArrachage(porte: PorteDonnees, plantationId: string, date: string, maintenant: () => Date = horloge): Promise<Changement> {
  const etat = await lireEtat(porte, plantationId);
  const r = corrigerDateArrachage(etat, date);
  if (!r.ok) throw new PlantationChangee(r.erreur);
  const occupations = etat.occupations.map((o): LigneLocale => ({ ...o, ...r.occupations.find((x) => x.id === o.id) }));
  verifier({ plantation: { ...etat.plantation, date_arrachage: r.date_arrachage }, occupations });
  return changement(
    porte,
    [],
    [...etat.occupations.flatMap((o, i) => retouche('occupation', o, { reel_au: occupations[i]?.reel_au ?? null })), ...retouche('plantation', etat.plantation, { date_arrachage: r.date_arrachage })],
    'avant_recolte',
    maintenant,
  );
}
