/**
 * T142 — les ordres d'une plantation (T154 : les corriger, les arracher), pour l'écran de saisie comme pour « Valider » de la dictée : les
 * lignes de `preparerPlantation`, vérifiées par les règles que le serveur rejoue. Une plantation, une
 * transaction. Annuler : suppression douce, jamais de DELETE.
 */
import { validerOccupationDePlantation, validerPlantation } from '@planif/core';
import { annulerArrachage, arracherPlantation, corrigerDateArrachage, corrigerPlantation, memeOrigine, preparerPlantation, type CorrectionPlantation, type ErreurArrachage, type SuiteDePlantation } from '@planif/core/plantation';
import type { OrdreEcriture, PorteDonnees } from '@planif/sync';
import { enVigueur } from '../aujourdhui/calculs.ts';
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

/** Annuler : la plantation et ses occupations encore actives, supprimées doucement. */
export async function ordresSuppressionPlantation(porte: PorteDonnees, id: string, maintenant: () => Date = horloge): Promise<readonly OrdreEcriture[]> {
  return (await preparerSuppression(porte, id, maintenant)).ordres;
}

/** La suppression, et de quoi rétablir exactement les lignes qu'elle a supprimées. */
export async function preparerSuppression(
  porte: PorteDonnees,
  id: string,
  maintenant: () => Date = horloge,
): Promise<{ readonly ordres: readonly OrdreEcriture[]; readonly retablir: () => readonly OrdreEcriture[] }> {
  const iso = maintenant().toISOString();
  const actives = async (table: Table, colonne: 'id' | 'plantation_id') => (await porte.lire<{ readonly id: string }>(`SELECT id FROM ${table} WHERE ${colonne} = ? AND supprime_le IS NULL`, [id])).map((l) => ({ table, id: l.id }));
  const lignes = [...(await actives('plantation', 'id')), ...(await actives('occupation', 'plantation_id'))];
  return {
    ordres: lignes.map((l) => marquer(l.table, l.id, iso, iso)),
    retablir: () => lignes.map((l) => marquer(l.table, l.id, null, maintenant().toISOString())),
  };
}

// ── Corriger, arracher (T154) ────────────────────────────────────────────────────────────────

type LigneLocale = Readonly<Record<string, Valeur>>;
type Ligne = Readonly<Record<string, Valeur>>;

/** Ce qui est demandé ne correspond plus à la base (synchro, autre écran), ou n'a jamais été possible. Rien n'est écrit. */
export class PlantationChangee extends Error {
  readonly raison: ErreurArrachage | 'apres_arrachage' | 'apres_campagne' | 'apres_recolte' | 'pas_arrachee' | 'introuvable' | 'changee';
  constructor(raison: PlantationChangee['raison']) {
    super(`plantation : ${raison}`);
    this.raison = raison;
  }
}

/** Une écriture, et de quoi la défaire en entier. */
export interface Changement {
  readonly ordres: readonly OrdreEcriture[];
  /** Relit d'abord : si une ligne a changé depuis, rien n'est défait (`PlantationChangee`). */
  readonly retablir: () => Promise<readonly OrdreEcriture[]>;
}

export interface Etat {
  readonly plantation: LigneLocale;
  readonly occupations: readonly LigneLocale[];
}

/** Campagnes et récoltes en vigueur d'une plantation : on ne plante pas après elles. */
export async function lireSuite(porte: PorteDonnees, plantationId: string): Promise<Required<SuiteDePlantation>> {
  const [campagnes, recoltes] = await Promise.all([
    porte.lire<{ readonly annee: number }>('SELECT annee FROM campagne WHERE plantation_id = ? AND supprime_le IS NULL', [plantationId]),
    porte.lire<{ readonly id: string; readonly date: string; readonly horodatage: string; readonly remplace_sorte: 'correction' | 'annulation' | null; readonly remplace_evenement_id: string | null }>(
      "SELECT e.id, e.date, e.horodatage, e.remplace_sorte, e.remplace_evenement_id FROM evenement e JOIN campagne c ON c.id = e.campagne_id AND c.ferme_id = e.ferme_id WHERE c.plantation_id = ? AND c.supprime_le IS NULL AND e.type = 'recolte'",
      [plantationId],
    ),
  ]);
  return {
    campagnes: campagnes.map((c) => c.annee),
    recoltes: enVigueur(recoltes.map((r) => ({ id: r.id, date: r.date, horodatage: r.horodatage, remplaceSorte: r.remplace_sorte, remplaceEvenementId: r.remplace_evenement_id }))).map((r) => r.date),
  };
}

/** T154 : les autres parties d'une plantation séparée, encore identiques à elle ; l'une des deux est arrachée. */
export async function lireAutresParties(porte: PorteDonnees, etat: Etat): Promise<readonly Etat[]> {
  const { plantation: p } = etat;
  const semblables = await porte.lire<LigneLocale>('SELECT * FROM plantation WHERE ferme_id = ? AND espece_id = ? AND date_plantation = ? AND id <> ? AND supprime_le IS NULL ORDER BY id', [p.ferme_id ?? null, p.espece_id ?? null, p.date_plantation ?? null, p.id ?? null]);
  const etats = await Promise.all(semblables.map(async (plantation) => ({ plantation, occupations: await porte.lire<LigneLocale>('SELECT * FROM occupation WHERE plantation_id = ? AND supprime_le IS NULL ORDER BY id', [plantation.id ?? null]) })));
  return etats.filter((e) => (e.plantation.date_arrachage !== null || p.date_arrachage !== null) && memeOrigine(etat, e));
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

/** `creees` : les plantations ajoutées (supprimées doucement à l'annulation). */
function changement(porte: PorteDonnees, creees: readonly Ligne[], retouches: readonly Retouche[], maintenant: () => Date): Changement {
  const iso = maintenant().toISOString();
  return {
    // Le serveur lit dans l'ordre : une planche ne passe que d'une plantation encore en place vers sa copie,
    // déjà là. La copie, les planches, puis l'origine ; à l'annulation, l'origine d'abord, la copie en dernier.
    ordres: [
      ...creees.map((l) => inserer('plantation', { ...l, cree_le: iso, modifie_le: iso })),
      ...[...retouches.filter((r) => r.table === 'occupation'), ...retouches.filter((r) => r.table === 'plantation')].map((r) => modifier(r.table, r.id, r.apres, iso)),
    ],
    retablir: async () => {
      for (const { table, id, apres } of [...creees.map((l) => ({ table: 'plantation' as const, id: String(l.id), apres: l })), ...retouches]) {
        const [l] = await porte.lire<LigneLocale>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
        // La suppression ne se compare que par sa présence : le serveur écrit l'instant à sa façon.
        const supprimee = (x: Valeur | undefined): boolean => (x ?? null) !== null;
        if (l === undefined || supprimee(l.supprime_le) !== supprimee(apres.supprime_le) || Object.entries(apres).some(([c, v]) => c !== 'supprime_le' && (l[c] ?? null) !== (v ?? null))) throw new PlantationChangee('changee');
      }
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
  return { ...changement(porte, creees, retouches, maintenant), arracheeId };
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
    if (!r.ok) throw new PlantationChangee(r.erreur);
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
  return changement(porte, [], retouches, maintenant);
}

export const preparerCorrection = (porte: PorteDonnees, plantationId: string, correction: CorrectionPlantation, aujourdhui: string, maintenant?: () => Date): Promise<Changement> => preparerCorrections(porte, [{ plantationId, correction }], aujourdhui, maintenant);

/**
 * L'origine où une partie arrachée peut revenir : la seule encore en place, à l'identique. Aucune, plusieurs, ou
 * une partie qui a sa propre campagne : null, elle rouvre à part, rien n'est perdu ni deviné.
 */
export async function lireOrigine(porte: PorteDonnees, etat: Etat): Promise<Etat | null> {
  const enPlace = (await lireAutresParties(porte, etat)).filter((e) => e.plantation.date_arrachage === null);
  const [origine] = enPlace;
  return origine === undefined || enPlace.length > 1 || (await lireSuite(porte, String(etat.plantation.id))).campagnes.length > 0 ? null : origine;
}

/** Défaire un arrachage à tout moment : `origineId` est celle que l'écran a annoncée ; si elle a changé, rien n'est écrit. */
export async function preparerAnnulationArrachage(porte: PorteDonnees, plantationId: string, origineId: string | null, maintenant: () => Date = horloge): Promise<Changement> {
  const etat = await lireEtat(porte, plantationId);
  const origine = await lireOrigine(porte, etat);
  if ((origine === null ? null : String(origine.plantation.id)) !== origineId) throw new PlantationChangee('changee');
  const r = annulerArrachage(etat, origineId);
  if (!r.ok) throw new PlantationChangee(r.erreur);
  const occupations = etat.occupations.map((o): LigneLocale => ({ ...o, ...r.occupations.find((x) => x.id === o.id) }));
  verifier(origine === null ? { plantation: { ...etat.plantation, date_arrachage: null }, occupations } : { plantation: origine.plantation, occupations });
  return changement(
    porte,
    [],
    [
      ...etat.occupations.flatMap((o, i) => retouche('occupation', o, { plantation_id: occupations[i]?.plantation_id ?? null, reel_au: null })),
      ...retouche('plantation', etat.plantation, origine === null ? { date_arrachage: null } : { supprime_le: maintenant().toISOString() }),
    ],
    maintenant,
  );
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
    maintenant,
  );
}
