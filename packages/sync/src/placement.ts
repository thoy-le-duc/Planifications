/**
 * T28s : la seule écriture du placement réel sur la base locale (`porte.placer`), chargée à la
 * demande (l'éditeur du plan, T28b, n'est pas au démarrage de l'appli). Contrat : en-tête de
 * porte-placement.test.ts.
 *
 * Elle rejoue avant d'écrire ce que le serveur refuserait (apps/api/src/sync/structure.ts,
 * structure-origine.ts), pour qu'un placement fait hors ligne ne soit pas refusé au retour du
 * réseau : gérant actif de la ferme de la porte (Q31), règles du cœur (validerPlacement,
 * validerContour), lignes de la ferme de la porte seulement, zone abritée sans contour, un
 * bâtiment par zone, aucun placement sans origine, origine figée dès qu'un placement existe. T89 : zones, sous-zones et
 * emplacements créés avec la serre (placement-creation.ts), dans le même appel. Tout se lit et s'écrit dans UNE
 * transaction locale : un seul envoi, que le serveur accepte ou refuse en entier.
 *
 * L'annulation rendue remet les valeurs lues dans la base locale au moment de l'écriture, dans
 * l'ordre inverse ; annuler une création est une suppression douce (le serveur n'accepte pas de
 * DELETE). Les messages de rejet sont en français (ceux du cœur pour ses règles).
 */
import { identifiantNormalise, instantNormalise, TAILLE_MAX_PAR_LOT, TYPES_BATIMENT, validerPlacement, validerPositionVanne } from '@planif/core';
import { exigerFinDAppel, exigerOrigine, exigerPlacesGardees, modulesTouches, placerEmplacementCreation, placerZoneCreation, type FinDAppel } from './placement-creation.ts';
import { exigerPlafondArbres, exigerRangementVide, placerElementPlan } from './plan-chemins.ts';
import type { BaseLocale, ChangementPlacement, PointPlacement, TransactionLocale, ValeursBatiment } from './types.ts';

export const SEUL_LE_GERANT = 'Seul le gérant peut placer les éléments de la ferme.';

/** Ce que la porte sait d'elle-même. */
export interface ContextePlacement {
  readonly fermeId: string;
  readonly utilisateurId: string;
  readonly maintenant: () => Date;
  /** T127 : posée par `ecrirePlacement`, une par appel. */
  readonly memoire?: { origine: boolean };
}

/** Colonnes d'un bâtiment que `placer` écrit. */
const COLONNES_BATIMENT = [
  'nom',
  'type',
  'longueur_m',
  'largeur_m',
  'hauteur_m',
  'centre_x_m',
  'centre_y_m',
  'orientation_deg',
  'zone_id',
  'supprime_le',
  // T88 : la grille de la serre (facultative).
  'nb_chapelles',
  'nb_troncons',
  'largeur_allee_m',
  // T127 : sa forme détaillée, en texte JSON sur le téléphone.
  'grille_detail',
  // T128 : la couverture (facultative), règle du cœur avec le type.
  'couverture',
] as const;
type ColonneBatiment = (typeof COLONNES_BATIMENT)[number];
const estColonneBatiment = (c: string): c is ColonneBatiment => (COLONNES_BATIMENT as readonly string[]).includes(c);

/** Longueur au plus d'un nom (comme une cellule d'import, et le serveur). */
const NOM_CARACTERES_MAX = 200;

type LigneBatiment = Readonly<Record<ColonneBatiment | 'ferme_id', unknown>>;

const lire = <T>(tx: TransactionLocale, sql: string, parametres: readonly unknown[]): Promise<T[]> => tx.getAll<T>(sql, parametres);

/** Le texte JSON d'une colonne locale (jsonb), relu ; null si nul. Illisible : rejet, rien n'est écrit. */
function texteJson(v: unknown, quoi: string): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    throw new Error(`${quoi} enregistré est illisible : rien n’est modifié.`);
  }
}

/** L'utilisateur de la porte est-il gérant actif de sa ferme (ligne `membre` locale) ? Sinon rejet. */
async function verifierGerant(tx: TransactionLocale, ctx: ContextePlacement): Promise<void> {
  let lignes: unknown[];
  try {
    lignes = await lire(
      tx,
      `SELECT 1 AS n FROM membre WHERE utilisateur_id = ? AND ferme_id = ? AND role = 'gerant' AND etat = 'accepte' AND supprime_le IS NULL`,
      [ctx.utilisateurId, ctx.fermeId],
    );
  } catch {
    // Table des membres absente : on ne sait pas qui est gérant, rien n'est écrit.
    lignes = [];
  }
  if (lignes.length === 0) throw new Error(SEUL_LE_GERANT);
}

/** La ferme de la porte a-t-elle un placement (bâtiment, zone avec contour, emplacement ou vanne placés, chemin ou point du plan (T61), arbre ou surface (T111), non supprimés) ? */
async function aUnPlacement(tx: TransactionLocale, ctx: ContextePlacement): Promise<boolean> {
  const [p] = await lire<{ existe: number }>(
    tx,
    `SELECT (EXISTS (SELECT 1 FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL)
          OR EXISTS (SELECT 1 FROM zone WHERE ferme_id = ? AND supprime_le IS NULL AND contour IS NOT NULL)
          OR EXISTS (SELECT 1 FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND placement_x_m IS NOT NULL)
          OR EXISTS (SELECT 1 FROM secteur_irrigation WHERE ferme_id = ? AND supprime_le IS NULL AND placement_x_m IS NOT NULL)
          OR EXISTS (SELECT 1 FROM chemin WHERE ferme_id = ? AND supprime_le IS NULL)
          OR EXISTS (SELECT 1 FROM point_plan WHERE ferme_id = ? AND supprime_le IS NULL)
          OR EXISTS (SELECT 1 FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL)
          OR EXISTS (SELECT 1 FROM surface_plan WHERE ferme_id = ? AND supprime_le IS NULL)) AS existe`,
    [ctx.fermeId, ctx.fermeId, ctx.fermeId, ctx.fermeId, ctx.fermeId, ctx.fermeId, ctx.fermeId, ctx.fermeId],
  );
  return p?.existe === 1;
}

/** Zone que le bâtiment `id` peut abriter : de la ferme, non supprimée, sans contour, sans autre bâtiment. */
async function verifierZoneAbritee(tx: TransactionLocale, ctx: ContextePlacement, zoneId: string, batimentId: string): Promise<void> {
  const [zone] = await lire<{ ferme_id: unknown; contour: unknown; supprime_le: unknown }>(tx, 'SELECT ferme_id, contour, supprime_le FROM zone WHERE id = ?', [zoneId]);
  if (zone?.ferme_id !== ctx.fermeId) throw new Error('Zone introuvable dans cette ferme.');
  if (zone.supprime_le !== null) throw new Error('Cette zone est supprimée.');
  if (zone.contour !== null) throw new Error('Cette zone a son propre contour : effacez-le avant de l’abriter sous un bâtiment.');
  const autre = await lire(tx, 'SELECT 1 AS n FROM batiment WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL AND id <> ?', [zoneId, ctx.fermeId, batimentId]);
  if (autre.length > 0) throw new Error('Cette zone est déjà abritée par un autre bâtiment.');
}

async function placerBatiment(tx: TransactionLocale, ctx: ContextePlacement, id: string, valeurs: ValeursBatiment, fin: FinDAppel): Promise<ChangementPlacement> {
  const colonnes = Object.keys(valeurs);
  if (colonnes.some((c) => !estColonneBatiment(c))) throw new Error('Ce changement du bâtiment contient une information inconnue.');
  const [existant] = await lire<LigneBatiment>(tx, `SELECT ferme_id, ${COLONNES_BATIMENT.join(', ')} FROM batiment WHERE id = ?`, [id]);
  if (existant !== undefined && existant.ferme_id !== ctx.fermeId) throw new Error('Bâtiment introuvable dans cette ferme.');

  // Mêmes formats que le serveur (@planif/core) : zone en minuscules, suppression en instant ISO UTC.
  const recues: Record<string, unknown> = { ...valeurs };
  const detailAvant = texteJson(existant?.grille_detail, 'Le détail de la grille de la serre');
  if (valeurs.zone_id !== undefined && valeurs.zone_id !== null) {
    recues.zone_id = identifiantNormalise(valeurs.zone_id) ?? fautif('Zone introuvable dans cette ferme.');
  }
  if (valeurs.supprime_le !== undefined && valeurs.supprime_le !== null) {
    if (existant === undefined) throw new Error('Un bâtiment ne se crée pas déjà supprimé.');
    recues.supprime_le = instantNormalise(valeurs.supprime_le) ?? fautif('Date de suppression illisible : un instant complet avec son fuseau est attendu.');
  }
  const ligneRecue: Readonly<Record<string, unknown>> = { zone_id: null, supprime_le: null, ...existant, grille_detail: detailAvant, ...recues };
  if (typeof ligneRecue.nom !== 'string' || ligneRecue.nom.trim() === '') throw new Error('Il manque le nom du bâtiment.');
  if (ligneRecue.nom.includes('\u0000')) throw new Error('Le nom du bâtiment contient un caractère interdit.');
  if (ligneRecue.nom.length > NOM_CARACTERES_MAX) throw new Error('Le nom du bâtiment est trop long.');
  if (typeof ligneRecue.type !== 'string' || !(TYPES_BATIMENT as readonly string[]).includes(ligneRecue.type)) throw new Error('Type de bâtiment inconnu.');
  const r = validerPlacement({ table: 'batiment', ligne: ligneRecue });
  if (!r.ok) throw new Error(r.erreur.message);
  // T88 : la grille telle que le cœur la rend (allée arrondie au millimètre, comme la base l'exige).
  const ligne: Readonly<Record<string, unknown>> = {
    ...ligneRecue,
    nb_chapelles: r.valeur.nb_chapelles, nb_troncons: r.valeur.nb_troncons, largeur_allee_m: r.valeur.largeur_allee_m,
    // T127 : normalisée par le cœur ; une grille simple n'a pas de détail.
    grille_detail: r.valeur.grille_detail === undefined ? null : JSON.stringify(r.valeur.grille_detail),
  };
  const supprime = ligne.supprime_le;
  const zone = ligne.zone_id;
  if (zone !== null && typeof zone !== 'string') throw new Error('Zone introuvable dans cette ferme.');
  const zoneChange = existant?.zone_id !== zone || existant.supprime_le !== null;
  if (zone !== null && supprime === null && zoneChange) await verifierZoneAbritee(tx, ctx, zone, id);
  if (supprime === null) await exigerOrigine(tx, ctx);
  // T112c : la grille ne se réduit pas sous ses zones filles, et la serre ne les quitte pas tant qu'elles y ont une place (vu en fin d'appel).
  fin.modules.push(...modulesTouches(ligne, existant));
  // T127 : une case occupée ne se réduit pas.
  if (existant !== undefined && supprime === null) await exigerPlacesGardees(tx, ctx, existant, ligne);
  // Relecture T61 : un bâtiment qui range encore des outils ou des places ne se retire pas.
  if (supprime !== null && existant?.supprime_le === null) await exigerRangementVide(tx, ctx.fermeId, 'batiment_id', id);

  const instant = ctx.maintenant().toISOString();
  if (existant === undefined) {
    const valeursLigne = COLONNES_BATIMENT.map((c) => ligne[c] ?? null);
    await tx.execute(
      `INSERT INTO batiment (id, ferme_id, ${COLONNES_BATIMENT.join(', ')}, cree_le, modifie_le) VALUES (?, ?, ${COLONNES_BATIMENT.map(() => '?').join(', ')}, ?, ?)`,
      [id, ctx.fermeId, ...valeursLigne, instant, instant],
    );
    // Annuler une création : suppression douce, à l'instant de la porte.
    return { sorte: 'batiment', id, valeurs: { supprime_le: instant } };
  }
  const modifiees = colonnes.filter(estColonneBatiment);
  if (modifiees.length > 0) {
    await tx.execute(`UPDATE batiment SET ${modifiees.map((c) => `${c} = ?`).join(', ')}, modifie_le = ? WHERE id = ?`, [
      ...modifiees.map((c) => ligne[c] ?? null),
      instant,
      id,
    ]);
  }
  return { sorte: 'batiment', id, valeurs: Object.fromEntries(modifiees.map((c) => [c, c === 'grille_detail' ? detailAvant : (existant[c] ?? null)])) };
}

async function placerZone(tx: TransactionLocale, ctx: ContextePlacement, id: string, contour: readonly PointPlacement[] | null): Promise<ChangementPlacement> {
  const [zone] = await lire<{ ferme_id: unknown; contour: unknown; supprime_le: unknown }>(tx, 'SELECT ferme_id, contour, supprime_le FROM zone WHERE id = ?', [id]);
  if (zone?.ferme_id !== ctx.fermeId) throw new Error('Zone introuvable dans cette ferme.');
  const avant = texteJson(zone.contour, 'Le contour');
  let texte: string | null = null;
  if (contour !== null) {
    if (zone.supprime_le !== null) throw new Error('Cette zone est supprimée.');
    await exigerOrigine(tx, ctx);
    const abritee = await lire(tx, 'SELECT 1 AS n FROM batiment WHERE zone_id = ? AND ferme_id = ? AND supprime_le IS NULL', [id, ctx.fermeId]);
    const r = validerPlacement({ table: 'zone', ligne: { contour }, abritee: abritee.length > 0 });
    if (!r.ok) throw new Error(r.erreur.message);
    // Sens antihoraire, x et y seulement : la forme que le serveur range.
    texte = JSON.stringify(r.valeur.contour);
  }
  await tx.execute('UPDATE zone SET contour = ?, modifie_le = ? WHERE id = ?', [texte, ctx.maintenant().toISOString(), id]);
  return { sorte: 'zone', id, contour: Array.isArray(avant) ? (avant as PointPlacement[]) : null };
}

type ChangementEmplacement = Extract<ChangementPlacement, { readonly sorte: 'emplacement' }>;

/**
 * Place des emplacements DISTINCTS (identifiants normalisés) de la ferme : une lecture et une écriture pour tous (T127 : chaque requête est
 * un aller-retour avec la base du téléphone, et une grande serre a cent planches). Mêmes contrôles que pour un seul, dans l'ordre du lot.
 * Rend l'annulation de chacun, dans le même ordre.
 */
async function placerEmplacements(tx: TransactionLocale, ctx: ContextePlacement, lot: readonly ChangementEmplacement[]): Promise<ChangementPlacement[]> {
  const lus = await lire<{ id: string; ferme_id: unknown; x: unknown; y: unknown; o: unknown }>(
    tx,
    'SELECT id, ferme_id, placement_x_m AS x, placement_y_m AS y, orientation_deg AS o FROM emplacement WHERE id IN (SELECT value FROM json_each(?))',
    [JSON.stringify(lot.map((c) => c.id))],
  );
  const parId = new Map(lus.map((e) => [e.id, e]));
  const ecrits: (readonly [string, number | null, number | null, number | null])[] = [];
  const annulation: ChangementPlacement[] = [];
  for (const { id, placement } of lot) {
    const e = parId.get(id);
    if (e?.ferme_id !== ctx.fermeId) throw new Error('Emplacement introuvable dans cette ferme.');
    const r = validerPlacement({ table: 'emplacement', ligne: { placement_x_m: placement?.x ?? null, placement_y_m: placement?.y ?? null, orientation_deg: placement?.orientation_deg ?? null } });
    if (!r.ok) throw new Error(r.erreur.message);
    if (placement !== null) await exigerOrigine(tx, ctx);
    ecrits.push([id, r.valeur.placement_x_m, r.valeur.placement_y_m, r.valeur.orientation_deg]);
    const place = typeof e.x === 'number' && typeof e.y === 'number' && typeof e.o === 'number';
    annulation.push({ sorte: 'emplacement', id, placement: place ? { x: e.x as number, y: e.y as number, orientation_deg: e.o as number } : null });
  }
  const instant = ctx.maintenant().toISOString();
  for (let i = 0; i < ecrits.length; i += PLACES_PAR_ECRITURE) {
    const part = ecrits.slice(i, i + PLACES_PAR_ECRITURE);
    const colonne = (rang: number): string => `(SELECT json_extract(value, '$[${String(rang)}]') FROM json_each(?1) WHERE json_extract(value, '$[0]') = emplacement.id)`;
    await tx.execute(
      `UPDATE emplacement SET placement_x_m = ${colonne(1)}, placement_y_m = ${colonne(2)}, orientation_deg = ${colonne(3)}, modifie_le = ?2
        WHERE ferme_id = ?3 AND id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))`,
      [JSON.stringify(part), instant, ctx.fermeId],
    );
  }
  return annulation;
}
/** Emplacements par requête d'écriture : chacun y cherche sa place dans la liste. */
const PLACES_PAR_ECRITURE = 100;

/** T57 : pose (ou retire du plan) une vanne de la ferme, non supprimée ; position validée par le cœur. */
async function placerVanne(tx: TransactionLocale, ctx: ContextePlacement, id: string, position: { readonly x: number; readonly y: number } | null): Promise<ChangementPlacement> {
  const [v] = await lire<{ ferme_id: unknown; x: unknown; y: unknown; supprime_le: unknown }>(
    tx,
    'SELECT ferme_id, placement_x_m AS x, placement_y_m AS y, supprime_le FROM secteur_irrigation WHERE id = ?',
    [id],
  );
  if (v?.ferme_id !== ctx.fermeId) throw new Error('Vanne introuvable dans cette ferme.');
  if (v.supprime_le !== null) throw new Error('Cette vanne est supprimée.');
  const r = validerPositionVanne(position?.x ?? null, position?.y ?? null);
  if (!r.ok) throw new Error(`${r.message.charAt(0).toUpperCase()}${r.message.slice(1)}.`);
  if (r.valeur !== null) await exigerOrigine(tx, ctx);
  await tx.execute('UPDATE secteur_irrigation SET placement_x_m = ?, placement_y_m = ?, modifie_le = ? WHERE id = ?', [r.valeur?.x ?? null, r.valeur?.y ?? null, ctx.maintenant().toISOString(), id]);
  const placee = typeof v.x === 'number' && typeof v.y === 'number';
  return { sorte: 'vanne', id, position: placee ? { x: v.x as number, y: v.y as number } : null };
}

const coordonnee = (v: unknown, borne: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -borne && v <= borne;

async function placerOrigine(
  tx: TransactionLocale,
  ctx: ContextePlacement,
  origine: { readonly latitude: number; readonly longitude: number } | null,
): Promise<ChangementPlacement> {
  if (origine !== null && !(coordonnee(origine.latitude, 90) && coordonnee(origine.longitude, 180))) {
    throw new Error('Le point de départ du plan doit avoir une latitude (de -90 à 90°) et une longitude (de -180 à 180°).');
  }
  const [ferme] = await lire<{ o: unknown }>(tx, 'SELECT origine_plan AS o FROM ferme WHERE id = ?', [ctx.fermeId]);
  if (ferme === undefined) throw new Error('Ferme introuvable.');
  const lu = texteJson(ferme.o, 'Le point de départ du plan');
  const avant =
    typeof lu === 'object' && lu !== null && coordonnee((lu as { latitude?: unknown }).latitude, 90) && coordonnee((lu as { longitude?: unknown }).longitude, 180)
      ? { latitude: (lu as { latitude: number }).latitude, longitude: (lu as { longitude: number }).longitude }
      : null;
  const change = avant === null ? origine !== null : avant.latitude !== origine?.latitude || avant.longitude !== origine.longitude;
  // Décision du chef (T28s) : l'origine ne se pose, ne se déplace ni ne s'efface tant qu'un placement existe.
  if (change && (await aUnPlacement(tx, ctx))) throw new Error('Le point de départ du plan (son origine) ne se déplace ni ne s’efface tant que des éléments sont placés.');
  // Relue au prochain placement de l'appel.
  if (ctx.memoire !== undefined) ctx.memoire.origine = false;
  // Seule l'origine change : le serveur refuse toute autre colonne de la ferme.
  await tx.execute('UPDATE ferme SET origine_plan = ? WHERE id = ?', [origine === null ? null : JSON.stringify({ latitude: origine.latitude, longitude: origine.longitude }), ctx.fermeId]);
  return { sorte: 'origine', origine: avant };
}

/** Arrête l'écriture : rien n'est écrit (la transaction est annulée). */
function fautif(message: string): never {
  throw new Error(message);
}

function appliquer(tx: TransactionLocale, ctx: ContextePlacement, c: ChangementPlacement, fin: FinDAppel): Promise<ChangementPlacement> {
  // Comme le serveur : un identifiant est un UUID, rangé en minuscules (la même ligne, quelle que soit la casse).
  const id = c.sorte === 'origine' ? '' : (identifiantNormalise(c.id) ?? fautif('Identifiant invalide : rien n’est écrit.'));
  switch (c.sorte) {
    case 'batiment':
      return placerBatiment(tx, ctx, id, c.valeurs, fin);
    case 'zone':
      return placerZone(tx, ctx, id, c.contour);
    case 'emplacement':
      return placerEmplacements(tx, ctx, [{ ...c, id }]).then(([a]) => a ?? fautif('Emplacement introuvable dans cette ferme.'));
    case 'origine':
      return placerOrigine(tx, ctx, c.origine);
    case 'vanne':
      return placerVanne(tx, ctx, id, c.position);
    case 'chemin':
    case 'point_plan':
    case 'arbre':
    case 'surface_plan':
    case 'lieu_rangement':
    case 'place_rangement':
    case 'outil':
      return placerElementPlan(tx, ctx, id, c);
    // T89 : zones, sous-zones et planches créées avec la serre, dans le même enregistrement.
    case 'zone_creation':
      return placerZoneCreation(tx, ctx, id, c.valeurs, fin.zones);
    case 'emplacement_creation':
      return placerEmplacementCreation(tx, ctx, id, c.valeurs);
  }
  return Promise.reject(new Error('Changement de placement inconnu.'));
}

/** Les placements d'emplacements qui se suivent à partir de `i`, tous distincts : ils s'écrivent ensemble. */
function emplacementsDaffilee(changements: readonly ChangementPlacement[], i: number): ChangementEmplacement[] {
  const vus = new Map<string, ChangementEmplacement>();
  for (const c of changements.slice(i)) {
    if (c.sorte !== 'emplacement') break;
    const id = identifiantNormalise(c.id) ?? fautif('Identifiant invalide : rien n’est écrit.');
    if (vus.has(id)) break;
    vus.set(id, { ...c, id });
  }
  return [...vus.values()];
}

/**
 * Écrit `changements` (non vide, ECRITURES_MAX_PAR_LOT au plus : vérifié par la porte) en UNE
 * transaction locale ; rend l'annulation. Un rejet n'écrit rien.
 */
export async function ecrirePlacement(base: BaseLocale, contexte: ContextePlacement, changements: readonly ChangementPlacement[]): Promise<ChangementPlacement[]> {
  // Comme ecrireEnsemble : un envoi trop lourd serait refusé par le serveur, rejet avant d'ouvrir quoi que ce soit.
  if (new TextEncoder().encode(JSON.stringify(changements)).length > TAILLE_MAX_PAR_LOT) throw new Error('Trop de changements à la fois : placez-les en plusieurs fois.');
  return base.writeTransaction(async (tx) => {
    const ctx: ContextePlacement = { ...contexte, memoire: { origine: false } };
    await verifierGerant(tx, ctx);
    const annulation: ChangementPlacement[] = [];
    // T112c : grille des modules et chevauchement des zones, vérifiés une fois tout l'appel écrit, comme le serveur en fin de lot.
    const fin: FinDAppel = { zones: [], modules: [] };
    for (let i = 0; i < changements.length; ) {
      const c = changements[i];
      if (c === undefined) break;
      const faites = c.sorte === 'emplacement' ? await placerEmplacements(tx, ctx, emplacementsDaffilee(changements, i)) : [await appliquer(tx, ctx, c, fin)];
      annulation.push(...faites);
      i += faites.length;
    }
    // La dernière écriture se défait en premier.
    annulation.reverse();
    await exigerFinDAppel(tx, ctx, fin);
    // T111 : le plafond se compte une fois tout l'appel écrit (retirer puis poser dans le même appel est permis), comme le serveur.
    if (changements.some((c) => c.sorte === 'arbre')) await exigerPlafondArbres(tx, ctx);
    return annulation;
  });
}
