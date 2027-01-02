/**
 * T143d — irrigation, apport, état de serre, observation et travail non prévu dictés, dans CETTE base. Pur. La phrase se
 * relit comme pour un traitement (./traitement.ts) : ce qui n'est pas dit est vide, ce qui est dit et repris nulle
 * part bloque. Les événements sont ceux des formulaires, faits par leurs fonctions.
 */
import { BORNES_FERTIRRIGATION, detailFertirrigation, PLAFONDS_SAISIES, TYPES_INTERVENTION_PAR_DEFAUT, volumeIrrigationM3, type CategorieIntervention, type DateCalendaire, type DetailIntervention, type DetailIrrigation, type EquipementAbri, type Id, type NatureObservation, type Quantite } from '@planif/core';
import { equipementsDeZone, etatCourant, libelleEquipement, phraseEtat, type ZoneAbri } from '@planif/core/abris';
import {
  apparier, cleNom, dateDeLaPhrase, designes, ditMotAMot, dureesDites, engraisDansLEau, entendu, equipementsDits, graviteDite, masquer, motsDe, naturesDites, nomsNonRepris, plate, proches, quantitesDites, racinesTravail, rapprocherNom, uniteDite, vannesDites, zoneEntendue, zonesEntendues,
  type ActionProposee, type EquipementDit, type Geste, type Gravite, type Lecture, type ProblemeDictee, type QuantiteDite,
} from '@planif/core/dictee';
import type { SaisieEvenement } from '@planif/sync';
import { avertissementVolume } from '../ferme/fertilisation/avertissements.ts';
import { categorieDe, saisieApport, type ProduitChoisissable } from '../aujourdhui/fertilisation/donnees.ts';
import { lireDuree, saisieIrrigation, texteDureeIrrigation } from '../aujourdhui/irrigation-donnees.ts';
import { abrisDeclares, saisieEtatAbri } from '../aujourdhui/serres-donnees.ts';
import { lireNombreSansDoute, phraseAmbigue } from '../aujourdhui/traitement/nombres.ts';
import { enFrancais } from '../aujourdhui/traitement/regles.ts';
import { ETAPES_FAITES, type TacheJour } from '../aujourdhui/calculs.ts';
import type { Alerte, Choix, Ligne, ProblemeLigne } from './analyse.ts';
import type { DonneesDictee } from './lecture.ts';
import type { VanneDictee } from './terrain-donnees.ts';
import { codesDe, correspond, culturesDuJour, dansLaZone, fichesDe, gestesTus, PARTOUT, suiviDe, suiviNeuf, suivre, surfaceDesPlanches, uniteDe, uniteNotee, type DoseLue, type Ecart, type Partage, type SuiviLigne } from './traitement.ts';

/** Ce que l'utilisateur a tapé ou choisi (null : ce qui est lu, ou proposé), et ce que le code a lu dans la phrase. */
export interface TerrainLigne extends SuiviLigne {
  readonly vanneId: string | null;
  readonly duree: string | null;
  /** '' : sans engrais. */
  readonly recetteId: string | null;
  readonly volume: string | null;
  readonly zoneId: string | null;
  readonly equipement: string | null;
  readonly etat: string | null;
  readonly nature: string | null;
  readonly gravite: string | null;
  readonly note: string | null;
  /** « Noter quand même » : l'équipement a changé d'état depuis. */
  readonly etatAccepte: boolean;
  readonly lu: LuTerrain;
}

interface LuTerrain {
  /** Le numéro ou le nom dit. */
  readonly vanne: string | null;
  readonly numero: number | null;
  readonly vanneId: string | null;
  /** Les vannes proches, ou celles qui arrosent l'endroit dit : proposées d'abord. */
  readonly vannesProches: readonly string[];
  readonly minutes: number | null;
  readonly volumeM3: number | null;
  readonly recette: string | null;
  readonly recetteId: string | null;
  /** « fertirrigation », ou une recette rendue : jamais de l'eau seule à la place. */
  readonly avecRecette: boolean;
  readonly zoneId: string | null;
  readonly equipement: EquipementAbri | null;
  readonly actif: boolean | null;
  readonly precision: string | null;
  /** Où l'équipement est dit. */
  readonly mention: number | null;
  readonly nature: NatureObservation | null;
  readonly gravite: Gravite | null;
  readonly note: string | null;
  /** Le travail rendu est dit dans la phrase. */
  readonly travail: boolean;
  /** « À la main » : gardé en note. */
  readonly maniere: string | null;
}

const RIEN_LU: LuTerrain = { vanne: null, numero: null, vanneId: null, vannesProches: [], minutes: null, volumeM3: null, recette: null, recetteId: null, avecRecette: false, zoneId: null, equipement: null, actif: null, precision: null, mention: null, nature: null, gravite: null, note: null, travail: false, maniere: null };
const neuf = (a: ActionProposee): TerrainLigne => ({ ...suiviNeuf(a), vanneId: null, duree: null, recetteId: null, volume: null, zoneId: null, equipement: null, etat: null, nature: null, gravite: null, note: null, etatAccepte: false, lu: RIEN_LU });

const TYPES_TERRAIN: ReadonlySet<ActionProposee['type']> = new Set<ActionProposee['type']>(['irriguer', 'fertiliser', 'abri', 'observer']);
export const terrainDe = (a: ActionProposee): TerrainLigne | null => (TYPES_TERRAIN.has(a.type) ? neuf(a) : null);

const lire = (l: Ligne, lu: Partial<LuTerrain>, change: Partial<SuiviLigne> = {}): Ligne => (l.terrain === null ? l : { ...l, terrain: { ...l.terrain, ...change, lu: { ...l.terrain.lu, ...lu } } });
const PROBLEMES_DATE: readonly ProblemeDictee[] = ['date_ambigue', 'date_passee', 'date_future', 'date_incomprise', 'date_discordante'];

export interface ContextePhrase {
  readonly d: DonneesDictee;
  readonly phrase: string;
  /** La phrase réduite à ce geste, en-tête compris ; `propre` : sans l'en-tête. */
  readonly partie: string;
  readonly propre: string;
  readonly lecture: Lecture;
  readonly presents: ReadonlySet<Geste>;
  readonly aujourdhui: string;
  readonly ici: string | null;
  readonly nouvelleCle: () => number;
}

/** Les lignes d'un geste, lieu et dose déjà relus : ce que le code lit en plus pour lui. */
export function preparerTerrain(c: ContextePhrase, lignes: readonly Ligne[]): readonly Ligne[] {
  const [premiere] = lignes;
  if (premiere?.action.type === 'irriguer') return irrigations(c, lignes);
  if (premiere?.action.type === 'abri') return abris(c, lignes);
  if (premiere?.action.type === 'observer') return observations(c, lignes);
  return lignes;
}

const uniques = <T>(x: readonly T[]): readonly T[] => [...new Set(x)];
const nomsZones = (d: DonneesDictee): readonly string[] => [...d.bib.zones.values()];
const chacun = (texte: string): boolean => motsDe(texte).some((m) => m === 'chacun' || m === 'chacune');

// ── Irriguer ─────────────────────────────────────────────────────────────────────────────────

const M3: Readonly<Record<string, number>> = { 'm³': 1, hL: 0.1, L: 0.001 };
const volumes = (texte: string): readonly (QuantiteDite & { readonly m3: number })[] =>
  quantitesDites(texte).flatMap((q) => {
    const m3 = M3[q.unite];
    return q.valeur === null || m3 === undefined ? [] : [{ ...q, m3: Number((q.valeur * m3).toFixed(6)) }];
  });

const vannesDuNumero = (vannes: readonly VanneDictee[], n: number): readonly VanneDictee[] => {
  const parNumero = vannes.filter((v) => v.numero === n);
  return parNumero.length > 0 ? parNumero : vannes.filter((v) => v.numero === null && ['v', 'vanne', ''].some((x) => cleNom(v.nom) === `${x}${String(n)}`));
};

/** La valeur dite pour cette vanne : celle qu'elle touche ; au doute, null. */
function pourVanne<T extends { readonly debut: number }>(dites: readonly { readonly numero: number; readonly debut: number }[], valeurs: readonly T[], numero: number | null): T | null {
  const [seule] = valeurs;
  if (seule !== undefined && valeurs.length === 1 && dites.length < 2) return seule;
  const i = numero === null ? null : apparier(dites.map((x) => x.debut), valeurs.map((x) => x.debut))[dites.findIndex((x) => x.numero === numero)];
  return i == null ? null : (valeurs[i] ?? null);
}

function irrigations({ d, partie, nouvelleCle }: ContextePhrase, lignes: readonly Ligne[]): readonly Ligne[] {
  const vannes = d.terrain?.vannes ?? [];
  const zones = nomsZones(d);
  const dites = vannesDites(partie, zones).filter((v) => v.exclue !== true);
  interface Lue { readonly l: Ligne; readonly numero: number | null; readonly nom: string | null; readonly nonEntendue: boolean; readonly parLeCode?: true }
  let lues = lignes.flatMap((l): readonly Lue[] => {
    const dit = l.action.mots?.vanne ?? null;
    const numeros = dit === null ? [] : uniques(vannesDites(/^\s*\d+\s*$/.test(dit) ? `vanne ${dit}` : dit, zones).map((v) => v.numero));
    const entendus = numeros.filter((n) => dites.some((x) => x.numero === n));
    if (entendus.length > 0) return entendus.map((numero) => ({ l, numero, nom: null, nonEntendue: false }));
    const nom = dit === null || numeros.length > 0 ? '' : entendu(dit, partie).texte.replace(/^(?:la )?(?:vanne|secteur)s? ?(?:de |des |du |d )?/, '');
    return [{ l, numero: null, nom: nom === '' ? null : nom, nonEntendue: dit !== null && nom === '' }];
  });
  // La vanne est dite et n'a pas été rendue : lue par le code, si une seule ligne l'attend.
  const restantes = uniques(dites.map((x) => x.numero)).filter((n) => !lues.some((x) => x.numero === n));
  const sans = lues.filter((x) => x.numero === null && x.nom === null);
  if (sans.length === 1 && restantes.length > 0) lues = lues.flatMap((x) => (x === sans[0] ? restantes.map((numero): Lue => ({ l: x.l, numero, nom: null, nonEntendue: false, parLeCode: true })) : [x]));

  const texte = masquer(partie, dites);
  const [durees, eaux] = [dureesDites(texte), volumes(texte).filter((q) => q.dans !== true)];
  const recettes = (d.terrain?.recettes ?? []).filter((r) => !r.archivee && r.recette !== null);
  const vues = new Set<number>();
  return lues.map(({ l, numero, nom, nonEntendue, parLeCode }): Ligne => {
    const { mots } = l.action;
    const parNumero = numero === null ? [] : vannesDuNumero(vannes, numero);
    const parNom = nom === null ? null : rapprocherNom(nom, vannes.map((v) => ({ id: v.id, nom: v.nom })));
    let vanneId = parNumero.length === 1 ? (parNumero[0]?.id ?? null) : parNom?.sorte === 'unique' ? parNom.id : null;
    let vannesProches = parNumero.length > 1 ? parNumero.map((v) => v.id) : parNom?.sorte === 'choix' ? parNom.ids : [];
    const deductions = [...(parLeCode === true ? [`Vanne lue dans la phrase : ${String(numero)}.`] : [])];
    // Un endroit dit et pas de vanne : la seule qui l'arrose, et n'arrose que lui.
    if (numero === null && nom === null && l.emplacementIds.length > 0) {
      const la = vannes.filter((v) => v.emplacementIds.some((e) => l.emplacementIds.includes(e)));
      const [seule] = la;
      if (seule !== undefined && la.length === 1 && seule.emplacementIds.every((e) => l.emplacementIds.includes(e))) {
        vanneId = seule.id;
        deductions.push(`Vanne pas dite : ${seule.nom}, la seule qui arrose ${codesDe(d, seule.emplacementIds).join(', ')}.`);
      } else vannesProches = la.map((v) => v.id);
    }
    const duree = pourVanne(dites, durees, numero);
    if (duree?.fois !== undefined) deductions.push(`« ${duree.texte} » : ${String(duree.minutes ?? 0)} min en tout.`);
    if (duree === null && durees.length > 0) deductions.push(`Durées dites : ${durees.map((x) => `« ${x.texte} »`).join(', ')}. Indiquez celle de cette vanne.`);
    const partage = eaux.length === 1 && lues.length > 1 && !chacun(partie);
    const eau = partage ? null : eaux.length === 1 ? (eaux[0] ?? null) : pourVanne(dites, eaux, numero);
    if (eau === null && eaux.length > 0) deductions.push(`Eau dite : ${eaux.map((x) => `« ${x.texte} »`).join(', ')}${partage ? ` pour ${String(lues.length)} vannes` : ''}. Indiquez le volume de cette vanne.`);
    // La recette : son nom mot pour mot ; sinon elle se choisit.
    const dite = recettes.filter((r) => ditMotAMot(r.nom, partie));
    const recetteDite = mots?.recette == null ? null : entendu(mots.recette, partie).texte || null;
    const cle = vues.has(l.cle) ? nouvelleCle() : l.cle;
    vues.add(l.cle);
    return lire(
      { ...l, cle, emplacementIds: [], especeId: null, varieteId: null, aCorriger: l.aCorriger.filter((p) => PROBLEMES_DATE.includes(p)) },
      { vanne: numero === null ? nom : String(numero), numero, vanneId, vannesProches, minutes: duree?.minutes ?? null, volumeM3: eau?.m3 ?? null, recette: recetteDite, recetteId: dite.length === 1 ? (dite[0]?.id ?? null) : null, avecRecette: engraisDansLEau(partie) || mots?.recette != null || dite.length > 0 },
      {
        cultureAConfirmer: false,
        zonesPossibles: [],
        nonEntendus: [...(nonEntendue ? ['vanne'] : []), ...(mots?.duree != null && !durees.some((x) => x.minutes === mots.duree) ? ['durée'] : []), ...(mots?.recette != null && recetteDite === null ? ['recette'] : []), ...(mots?.volume != null && eaux.length === 0 ? ['volume'] : [])],
        deductions,
        // Le volume dit pour plusieurs vannes manque à chacune.
        surfaceDite: eau === null && eaux.length > 0 ? 'eau' : null,
      },
    );
  });
}

interface IrrigationLue {
  readonly vanne: VanneDictee | null;
  readonly duree: string;
  readonly minutes: number | null;
  readonly recetteId: string;
  readonly volume: string;
  readonly volumeM3: number | null;
  readonly messages: readonly string[];
  readonly problemes: readonly ProblemeLigne[];
}

function lireIrrigation(d: DonneesDictee, t: TerrainLigne): IrrigationLue {
  const { lu } = t;
  const problemes: ProblemeLigne[] = [];
  const messages: string[] = [];
  const vanne = (d.terrain?.vannes ?? []).find((v) => v.id === (t.vanneId ?? lu.vanneId)) ?? null;
  if (vanne === null) problemes.push(lu.vanne === null ? 'vanne_manquante' : 'vanne_inconnue');
  const recettes = (d.terrain?.recettes ?? []).filter((r) => !r.archivee && r.recette !== null);
  const recetteId = t.recetteId ?? lu.recetteId ?? '';
  const recette = recettes.find((r) => r.id === recetteId) ?? null;
  if (recette === null && lu.avecRecette && t.recetteId !== SANS_ENGRAIS) problemes.push('recette_a_choisir');

  const volumeTape = lireNombreSansDoute(t.volume ?? '');
  const volumeDit = t.volume === null ? lu.volumeM3 : volumeTape.valeur;
  if (volumeTape.ambigu !== null) messages.push(phraseAmbigue(t.volume ?? '', volumeTape.ambigu));
  let duree = t.duree ?? (lu.minutes === null ? '' : String(lu.minutes));
  // Un volume et le débit de la vanne font une durée : calculée, et dite.
  if (duree === '' && t.duree === null && volumeDit !== null && vanne?.debit != null && vanne.debit > 0 && t.deductions.every((x) => !x.startsWith('Durées dites'))) {
    const minutes = Math.round((volumeDit * 60_000) / vanne.debit);
    if (minutes >= 1 && minutes <= PLAFONDS_SAISIES.irrigationMinutes) {
      duree = String(minutes);
      messages.push(`Durée calculée : ${enFrancais(volumeDit)} m³ à ${enFrancais(vanne.debit)} L/h font ${texteDureeIrrigation(minutes)}.`);
    }
  }
  const lue = lireDuree(duree);
  if (!lue.ok) problemes.push('duree_manquante');
  if (!lue.ok && duree.trim() !== '') messages.push(lue.message);
  const minutes = lue.ok ? lue.minutes : null;
  const calcule = recette === null || minutes === null ? null : volumeIrrigationM3(minutes, vanne?.debit ?? null);
  const volumeM3 = volumeDit ?? (t.volume === null && t.surfaceDite === null ? calcule : null);
  const valide = volumeM3 !== null && volumeM3 > 0 && volumeM3 <= BORNES_FERTIRRIGATION.volumeM3;
  if ((!valide && (volumeM3 !== null || (t.volume ?? '').trim() !== '')) || (volumeM3 === null && (t.surfaceDite !== null || (recette !== null && vanne !== null && minutes !== null)))) problemes.push('volume_manquant');
  if (volumeDit === null && volumeM3 !== null) messages.push(`Volume calculé : ${enFrancais(volumeM3)} m³ (durée × débit).`);
  return { vanne, duree, minutes, recetteId: recette?.id ?? (t.recetteId === SANS_ENGRAIS ? SANS_ENGRAIS : ''), volume: t.volume ?? (volumeM3 === null ? '' : enFrancais(volumeM3)), volumeM3: valide ? volumeM3 : null, messages, problemes };
}
export const SANS_ENGRAIS = 'sans';

function detailIrrigation(d: DonneesDictee, i: IrrigationLue): DetailIrrigation | null {
  if (i.vanne === null || i.minutes === null) return null;
  const recette = (d.terrain?.recettes ?? []).find((r) => r.id === i.recetteId)?.recette ?? null;
  if (recette === null) return { secteurIrrigationId: i.vanne.id as Id<'SecteurIrrigation'>, dureeMinutes: i.minutes, ...(i.volumeM3 === null ? {} : { volumeM3: i.volumeM3 }) };
  return i.volumeM3 === null ? null : detailFertirrigation({ secteurIrrigationId: i.vanne.id, dureeMinutes: i.minutes, recette, noms: d.terrain?.nomsEngrais ?? new Map<string, string>(), volumeM3: i.volumeM3, ecMesuree: null, phMesure: null });
}

// ── État d'un abri ───────────────────────────────────────────────────────────────────────────

/** Les abris qui déclarent un équipement ; une zone dans un abri n'en est pas un autre, sauf si elle est nommée. */
function abrisDeTete(d: DonneesDictee): readonly ZoneAbri[] {
  const declares = abrisDeclares(d.terrain?.abris ?? []);
  return declares.filter((a) => !declares.some((b) => b.id !== a.id && dansLaZone(d, a.id, b.id)));
}

/** « Serre à légumes E » → serre. */
const tete1 = (nom: string): string => motsDe(nom)[0] ?? '';

function abris({ d, partie, propre, lecture, nouvelleCle, ici }: ContextePhrase, lignes: readonly Ligne[]): readonly Ligne[] {
  const dits = equipementsDits(partie);
  const libres = new Set(dits);
  const noms = nomsZones(d);
  const tete = abrisDeTete(d);
  const zoneIci = ici === null ? null : (d.plantables.planches.find((p) => p.id === ici)?.zoneId ?? ici);
  // « ouvert la serre » : l'état seul, sans l'équipement.
  const seuls = [/(?<!\p{L})ouvert/u.test(plate(partie)), /(?<!\p{L})(?:re)?ferme/u.test(plate(partie))];
  const etatSeul = seuls[0] === seuls[1] ? null : seuls[0] === true;
  // « Portes de la serre E fermées et portes du tunnel 2 ouvertes » : à chaque équipement les serres de sa partie, et de celles qui suivent sans autre équipement.
  const parties = lecture.clauses.map((x) => ({ ...x, zones: zonesEntendues(partie.slice(x.debut, x.fin), noms) }));
  const partieA = (debut: number): number => parties.findLastIndex((x) => x.debut <= debut);
  const occupees = new Set(dits.map((x) => partieA(x.debut)));
  const serresDe = (x: EquipementDit): readonly string[] => {
    const i = partieA(x.debut);
    const zones = [...(parties[i]?.zones ?? [])];
    for (let k = i + 1; k < parties.length && !occupees.has(k); k++) zones.push(...(parties[k]?.zones ?? []));
    return zones;
  };
  const convient = (x: EquipementDit, zone: string | null): boolean => zone === null || !noms.some((n) => cleNom(n) === cleNom(zone)) || serresDe(x).length === 0 || serresDe(x).some((z) => cleNom(z) === cleNom(zone));
  const faites = lignes.flatMap((l): readonly Ligne[] => {
    const { mots, dit } = l.action;
    // Dans sa partie de phrase, sinon plus tôt. « La serre E » dit la plus précise ; « la serre » seule, quand il y en a deux, aucune.
    const texteZone = zonesEntendues(propre, noms).length > 0 ? propre : partie;
    const [precise, ...autresDites] = zonesEntendues(texteZone, noms);
    const rendue = dit.zone;
    const connue = rendue !== null && noms.some((n) => cleNom(n) === cleNom(rendue));
    const lue = rendue === null || !zoneEntendue(rendue, texteZone, noms) ? null : connue && precise !== undefined && autresDites.length === 0 ? precise : rendue;
    const vague = lue !== null && motsDe(lue).length === 1 && abrisDeclares(d.terrain?.abris ?? []).filter((a) => tete1(a.nom) === tete1(lue)).length > 1;
    const dite = vague ? null : lue;
    const possibles = dits.filter((x) => convient(x, dite)).filter((x) => mots?.equipement == null || x.equipements.includes(mots.equipement));
    const encore = possibles.filter((x) => libres.has(x));
    const parmi = encore.length > 0 ? encore : possibles;
    const mention = mots?.equipement == null && parmi.length !== 1 ? null : (parmi.find((x) => x.actif === mots?.actif) ?? parmi[0] ?? null);
    if (mention !== null) libres.delete(mention);

    const nommees = dite === null ? [] : [...d.bib.zones].filter(([, nom]) => cleNom(nom) === cleNom(dite)).map(([id]) => id);
    const actif = mention === null ? (dits.length === 0 ? etatSeul : null) : mention.actif;
    const deductions: string[] = [];
    let ids: readonly string[] = nommees;
    let zoneChoisie: string | null = null;
    let zonesPossibles: readonly string[] = [];
    if (dite === null && zoneIci !== null) ids = [tete.find((a) => dansLaZone(d, zoneIci, a.id))?.id ?? zoneIci];
    else if (dite === null) {
      const mention_ = mention?.equipements ?? [];
      const concernes = tete.filter((a) => mention_.length === 0 || mention_.some((e) => equipementsDeZone(a).includes(e)));
      const tous = /(?<!\p{L})(?:partout|(?:toutes|tous) les (?<quoi>serres|tunnels|abris))(?!\p{L})/u.exec(plate(partie));
      const [seul] = concernes;
      // « La serre », et la ferme en a deux : leurs noms à toucher.
      const mots_ = motsDe(partie);
      const nommes = abrisDeclares(d.terrain?.abris ?? []).filter((a) => mots_.includes(tete1(a.nom)));
      if (tous !== null) {
        const duType = concernes.filter((a) => tous.groups?.quoi === undefined || tous.groups.quoi === 'abris' || (tous.groups.quoi === 'tunnels') === (a.typeAbri === 'tunnel'));
        ids = duType.map((a) => a.id);
        zoneChoisie = PARTOUT;
      } else if (nommes.length > 1) zonesPossibles = nommes.map((a) => a.id);
      else if (seul !== undefined && concernes.length === 1) {
        ids = [seul.id];
        deductions.push(`Serre pas dite : ${seul.nom}, la seule qui en a.`);
      }
    }
    const zonesLues: readonly (string | null)[] = ids.length === 1 || zoneChoisie !== null ? ids : [null];
    return (zonesLues.length === 0 ? [null] : zonesLues).map((zoneId, i) => {
      const abri = d.terrain?.abris.find((a) => a.id === zoneId);
      const declares = abri === undefined ? [] : equipementsDeZone(abri);
      const compris = mention === null ? [] : mention.equipements.length === 1 ? mention.equipements : mention.equipements.filter((e) => declares.includes(e));
      return lire(
        { ...l, cle: i === 0 ? l.cle : nouvelleCle(), emplacementIds: [], especeId: null, varieteId: null, aCorriger: l.aCorriger.filter((p) => PROBLEMES_DATE.includes(p) || (p === 'zone_inconnue' && dite !== null)) },
        { zoneId, equipement: compris.length === 1 ? (compris[0] ?? null) : null, actif, precision: mention?.precision ?? null, mention: mention?.debut ?? null },
        { zoneChoisie, zonesPossibles, deductions, nonEntendus: [...(mots?.equipement != null && mention === null ? ['équipement'] : []), ...(mots?.actif != null && actif === null ? ['état'] : []), ...(dit.zone !== null && dite === null && zoneId === null ? ['serre'] : [])] },
      );
    });
  });
  // « Ouvert ce matin, fermé ce soir » : le dernier écrit est l'état courant, l'ordre est celui de la phrase.
  return faites.map((l, i) => ({ l, i, ou: l.terrain?.lu.mention ?? Infinity })).sort((a, b) => (a.ou === b.ou ? a.i - b.i : a.ou - b.ou)).map((x) => x.l);
}

// ── Observer ─────────────────────────────────────────────────────────────────────────────────

/** Ce qui est dit de l'observation, tel quel : toute la phrase si elle ne parle que de ça. */
function noteObservee({ phrase, lecture, presents }: Pick<ContextePhrase, 'phrase' | 'lecture' | 'presents'>): string {
  return lecture
    .partieDe('observer', presents)
    .replace(/(?:[\s,;.:!?'’-]*ø+)+[\s,;.:!?'’-]*/gu, ' … ')
    .replace(/^ … (?:et |puis )?| … $/gu, '')
    .replace(phrase === '' ? '' : /^\s+|\s+$/gu, '');
}

/** « Des pucerons et du mildiou sur les tomates », rendus en une ligne : une par nature, même culture. */
function deuxNatures({ partie, nouvelleCle }: ContextePhrase, lignes: readonly Ligne[]): readonly Ligne[] {
  const [seule] = lignes;
  const mots = seule?.action.mots;
  const natures = [...naturesDites(partie)].filter((n) => n !== 'stade');
  if (seule === undefined || mots === undefined || lignes.length > 1 || natures.length < 2) return lignes;
  return natures.map((nature, i) => ({ ...seule, cle: i === 0 ? seule.cle : nouvelleCle(), action: { ...seule.action, mots: { ...mots, nature } } }));
}

function observations(c: ContextePhrase, lignes: readonly Ligne[]): readonly Ligne[] {
  const { d, partie, lecture } = c;
  const note = noteObservee(c);
  const clauses = lecture.clauses.map((x) => partie.slice(x.debut, x.fin));
  const memeCulture = new Set(lignes.map((l) => `${l.especeId ?? ''} ${l.emplacementIds.join()}`)).size < 2;
  return deuxNatures(c, lignes).map((l) => {
    const espece = d.bib.especes.find((e) => e.id === l.especeId)?.nom;
    const siens = [espece, l.action.dit.espece, l.action.dit.variete, l.action.dit.zone].flatMap((x) => (x == null || x === '' ? [] : [x]));
    const siennes = clauses.filter((t) => nomsNonRepris(t, [], siens).length > 0);
    const deLaLigne = !memeCulture && siennes.length > 0 && siennes.length < clauses.length ? naturesDites(siennes.join(' ')) : new Set<NatureObservation>();
    const natures = deLaLigne.size > 0 ? deLaLigne : naturesDites(partie);
    const rendue = l.action.mots?.nature ?? null;
    // Lue dans les mots de la phrase ; « autre » : ni ravageur, ni maladie, ni stade reconnu, et l'assistant est d'accord.
    const nature = rendue !== null && natures.has(rendue) ? rendue : natures.size === 1 ? ([...natures][0] ?? null) : natures.size === 0 && rendue === 'autre' ? rendue : null;
    // « Beaucoup de pucerons et quelques taches de mildiou » : à chaque nature sa gravité.
    const deLaNature = nature === null || natures.size < 2 ? [] : clauses.filter((t) => naturesDites(t).has(nature as 'ravageur') && naturesDites(t).size === 1);
    const gravite = graviteDite(deLaNature.length > 0 ? deLaNature.join(' ') : deLaLigne.size > 0 ? siennes.join(' ') : partie);
    return lire(l, { note, nature, gravite }, { nonEntendus: [...(rendue !== null && rendue !== 'autre' && nature === null ? ['nature'] : []), ...(l.action.mots?.gravite != null && gravite === null ? ['gravité'] : [])] });
  });
}

// ── Travail non prévu ────────────────────────────────────────────────────────────────────────

/** Un engrais ou un compost a un produit et une quantité : ce n'est pas un travail à noter seul. */
const TYPES_TRAVAIL: readonly { readonly nom: string; readonly categorie: CategorieIntervention }[] = (['travail_sol', 'couverture', 'entretien'] as const).flatMap((categorie) => TYPES_INTERVENTION_PAR_DEFAUT[categorie].filter((nom) => nom !== 'autre').map((nom) => ({ nom, categorie })));
export const TRAVAUX_CONNUS: readonly string[] = TYPES_TRAVAIL.map((t) => t.nom);

export const libelleTache = (t: TacheJour): string => (t.tache.etape === 'travail' ? t.tache.travail.type : t.tache.etape === 'debut_recolte' ? '' : ETAPES_FAITES[t.tache.etape]);
/** « désherbage », « désherber », « désherbage manuel » : le même travail (début de mot commun). */
export function ressemble(dit: string, libelle: string): boolean {
  const racines = (t: string) => motsDe(t).filter((m) => m.length >= 4).map((m) => m.slice(0, 6));
  const connues = new Set(racines(libelle));
  return racines(dit).some((r) => connues.has(r));
}

/** Un travail dit, que le plan ne prévoit pas là : il se relit et se note comme une saisie. */
export function travailNonPrevu(d: DonneesDictee, phrase: string, l: Ligne): Ligne {
  const dit = l.action.tache;
  if (dit === null || l.groupe !== null || d.phyto === null) return l;
  const ici = d.taches.filter((t) => libelleTache(t) !== '' && (l.emplacementIds.length === 0 || t.culture.emplacements.some((e) => l.emplacementIds.includes(e.id))));
  // Un mot que l'appli ne connaît pas, là où le plan prévoit des travaux : c'est peut-être l'un d'eux.
  if (ici.some((t) => t.tache.etape === 'travail') && l.emplacementIds.length > 0 && designes(dit, TYPES_TRAVAIL).length !== 1) return l;
  const prevu = ici.some((t) => (designes(dit, [{ nom: libelleTache(t) }]).length > 0 || ressemble(dit, libelleTache(t))));
  return prevu ? l : { ...l, terrain: { ...neuf(l.action), lu: { ...RIEN_LU, travail: travailDit(dit, phrase), maniere: /(?:à|a) la main/iu.exec(phrase)?.[0] ?? null } } };
}

export function detailTravail(nom: string): DetailIntervention | null {
  const type = TYPES_TRAVAIL.find((t) => t.nom === nom);
  if (type === undefined) return null;
  const { categorie } = type;
  if (categorie === 'couverture') return { categorie, type: nom, outil: null, dureeOccupationJours: null };
  return categorie === 'travail_sol' || categorie === 'entretien' ? { categorie, type: nom, outil: null } : null;
}

// ── Apport ───────────────────────────────────────────────────────────────────────────────────

export const PRODUIT_LIBRE = 'libre';

/** Le fertilisant dit : son nom, ou un premier mot qu'une seule fiche porte (« compost »), archives comprises. */
export function produitApport(d: DonneesDictee, l: Ligne): ProduitChoisissable | null {
  if (l.action.type !== 'fertiliser') return null;
  const produits = d.terrain?.fertilisants ?? [];
  const choisi = l.terrain?.produitId ?? null;
  if (choisi !== null) return produits.find((p) => p.id === choisi) ?? null;
  const dit = l.action.mots?.produit ?? null;
  if (dit === null) return null;
  const { actifs, archives } = fichesDe(d, l);
  const r = rapprocherNom(dit, actifs);
  const porte = (nom: string): boolean => cleNom(nom).startsWith(cleNom(dit)) && motsDe(dit).every((m) => motsDe(nom).some((x) => cleNom(x) === cleNom(m)));
  const portent = actifs.filter((p) => porte(p.nom));
  const id = r.sorte === 'aucun' ? null : portent.length === 1 && !archives.some(porte) ? portent[0]?.id : r.sorte === 'unique' && !archives.some(porte) ? r.id : null;
  return produits.find((p) => p.id === id) ?? null;
}

const EN_BASE: Readonly<Record<string, readonly [unite: string, facteur: number]>> = { g: ['kg', 0.001], mL: ['L', 0.001], cL: ['L', 0.01], hL: ['L', 100], 'm³': ['m3', 1] };
const M2: Readonly<Record<string, number>> = { ha: 10_000, are: 100, 'm²': 1 };

/** Le cahier note une quantité totale : une dose « par hectare » se multiplie par la surface, une concentration ne se note pas. */
function quantiteTotale(valeur: number, dite: string, surface: number | null): { readonly quantite: Quantite; readonly message: string | null } | { readonly manque: string } {
  const unite = uniteNotee(dite);
  const [num = '', den] = unite.split('/');
  if (unite === '%' || (den !== undefined && M2[den] === undefined && uniteDite(unite) !== null)) return { manque: `« ${unite} » est une concentration : indiquez la quantité totale apportée.` };
  const [ecrite, facteur] = EN_BASE[num] ?? [num, 1];
  const rond = (n: number): number => Number(n.toFixed(6));
  const m2 = den === undefined ? undefined : M2[den];
  if (m2 !== undefined) {
    if (surface === null) return { manque: `« ${enFrancais(valeur)} ${unite} » : la surface de ces planches n’est pas connue, indiquez la quantité totale.` };
    const total = rond((valeur * facteur * surface) / m2);
    return { quantite: { valeur: total, unite: ecrite }, message: `${enFrancais(valeur)} ${unite} sur ${enFrancais(surface)} m² : ${enFrancais(total)} ${ecrite} au total, c’est ce qui sera noté.` };
  }
  return { quantite: { valeur: rond(valeur * facteur), unite: ecrite }, message: facteur === 1 ? null : `Noté ${enFrancais(rond(valeur * facteur))} ${ecrite}.` };
}

// ── Une ligne, analysée ──────────────────────────────────────────────────────────────────────

/** Ce que la ligne montre et laisse corriger. */
export interface TerrainMontre {
  readonly vannes: readonly Choix[];
  readonly vanneId: string;
  readonly duree: string;
  readonly recettes: readonly Choix[];
  readonly recetteId: string;
  readonly avecRecette: boolean;
  readonly volume: string;
  readonly produits: readonly Choix[];
  readonly produitId: string;
  readonly dose: string;
  readonly unite: string;
  readonly partage: Partage | null;
  readonly serres: readonly Choix[];
  readonly zoneId: string;
  readonly equipements: readonly Choix[];
  readonly equipement: string;
  readonly etat: string;
  readonly nature: string;
  readonly gravite: string;
  readonly note: string;
  readonly cultures: readonly Choix[];
  /** Culture jamais dite, à confirmer : son nom. */
  readonly aConfirmer: string | null;
  readonly zones: readonly Choix[];
}

const RIEN: TerrainMontre = { vannes: [], vanneId: '', duree: '', recettes: [], recetteId: '', avecRecette: false, volume: '', produits: [], produitId: '', dose: '', unite: '', partage: null, serres: [], zoneId: '', equipements: [], equipement: '', etat: '', nature: '', gravite: '', note: '', cultures: [], aConfirmer: null, zones: [] };

export interface AnalyseTerrain {
  readonly titre: string;
  readonly lieu: string | null;
  readonly problemes: readonly ProblemeLigne[];
  readonly alertes: readonly Alerte[];
  readonly messages: readonly string[];
  readonly cibles: readonly Choix[];
  readonly terrain: TerrainMontre;
  readonly saisies: readonly SaisieEvenement[];
}

const premiers = <T>(tous: readonly T[], proches_: readonly string[], cleDe: (x: T) => string): readonly T[] => [...tous].sort((a, b) => Number(proches_.includes(cleDe(b))) - Number(proches_.includes(cleDe(a))));

export function analyserTerrain(d: DonneesDictee, aujourdhui: string, l: Ligne, t: TerrainLigne, doses: ReadonlyMap<Ligne, DoseLue>): AnalyseTerrain {
  const messages = [...t.deductions];
  if (t.nonEntendus.length > 0) messages.push(`Pas entendu dans la phrase, à remplir : ${t.nonEntendus.join(', ')}.${t.phraseDit === null ? '' : ` La phrase dit ${t.phraseDit}.`}`);
  if (t.horsCulture.length > 0) messages.push(`Rien de cette culture sur ${t.horsCulture.join(', ')} ce jour-là : pas compté.`);
  const a = { irriguer: analyserIrrigation, fertiliser: analyserApport, abri: analyserAbri, observer: analyserObservation, fait: analyserTravail }[l.action.type as 'irriguer'];
  const r = a(d, aujourdhui, l, t, doses);
  return { ...r, messages: [...messages, ...r.messages] };
}
type Analyseur = (d: DonneesDictee, aujourdhui: string, l: Ligne, t: TerrainLigne, doses: ReadonlyMap<Ligne, DoseLue>) => AnalyseTerrain;

const analyserIrrigation: Analyseur = (d, _jour, l, t) => {
  const i = lireIrrigation(d, t);
  const recettes = (d.terrain?.recettes ?? []).filter((r) => !r.archivee && r.recette !== null);
  const recette = recettes.find((r) => r.id === i.recetteId);
  const detail = detailIrrigation(d, i);
  const arrosees = i.vanne === null ? [] : codesDe(d, i.vanne.emplacementIds);
  return {
    titre: `${i.vanne?.nom ?? (t.lu.vanne === null ? 'Vanne à choisir' : `Vanne « ${t.lu.vanne} »`)}${recette === undefined ? '' : ` : ${recette.nom}`}${i.minutes === null ? '' : `, ${texteDureeIrrigation(i.minutes)}`}`,
    lieu: arrosees.length === 0 ? 'Planches arrosées non déclarées' : `Arrose ${arrosees.join(', ')}`,
    problemes: [...l.aCorriger, ...i.problemes],
    alertes: [],
    messages: i.messages,
    cibles: [],
    terrain: {
      ...RIEN,
      vannes: premiers(d.terrain?.vannes ?? [], t.lu.vannesProches, (v) => v.id).map((v) => ({ cle: v.id, libelle: v.numero === null || motsDe(v.nom).join('').includes(String(v.numero)) ? v.nom : `${v.nom} (n° ${String(v.numero)})` })),
      vanneId: i.vanne?.id ?? '',
      duree: i.duree,
      recettes: [...recettes.map((r) => ({ cle: r.id, libelle: r.nom })), { cle: SANS_ENGRAIS, libelle: 'Sans engrais' }],
      recetteId: i.recetteId,
      avecRecette: t.lu.avecRecette || i.recetteId !== '',
      volume: i.volume,
    },
    saisies: detail === null ? [] : [saisieIrrigation(l.date, detail, null, 'voix')],
  };
};

const analyserApport: Analyseur = (d, _jour, l, t, doses) => {
  const problemes: ProblemeLigne[] = [...l.aCorriger];
  const messages: string[] = [];
  const dit = l.action.mots?.produit ?? null;
  const produit = produitApport(d, l);
  const libre = t.produitId === PRODUIT_LIBRE ? dit : null;
  const fiches = d.terrain?.fertilisants ?? [];
  const r = dit === null ? null : rapprocherNom(dit, fiches.map((p) => ({ id: p.id, nom: p.nom })));
  if (produit === null && libre === null) problemes.push(r === null ? 'produit_manquant' : r.sorte === 'aucun' ? 'produit_inconnu' : 'produit_a_choisir');
  if (produit !== null && dit !== null && t.produitId === null && cleNom(dit) !== cleNom(produit.nom)) messages.push(`« ${dit} » compris : ${produit.nom}.`);

  const lue = doses.get(l) ?? { texte: '', partage: null, aChoisir: false, message: null };
  const unite = uniteDe(l);
  const { valeur, ambigu } = lireNombreSansDoute(lue.texte);
  if (ambigu !== null) messages.push(phraseAmbigue(lue.texte, ambigu));
  if (lue.message !== null) messages.push(lue.message);
  if (lue.aChoisir) problemes.push('repartition_a_choisir');
  else if (valeur === null || valeur <= 0 || valeur > PLAFONDS_SAISIES.interventionQuantite) problemes.push('dose_manquante');
  if (unite.trim() === '') problemes.push('unite_manquante');
  if (t.doseDuMelange !== null && t.dose === null) messages.push(`Quantité dite pour le mélange : ${t.doseDuMelange}. Pour quel produit ? Indiquez celle de chacun.`);
  const total = valeur === null || unite.trim() === '' ? null : quantiteTotale(valeur, unite, surfaceDesPlanches(d, l));
  if (total !== null && 'manque' in total) {
    problemes.push('unite_manquante');
    messages.push(total.manque);
  }
  const quantite = total === null || 'manque' in total ? null : total.quantite;
  if (total !== null && 'message' in total && total.message !== null) messages.push(total.message);
  const volume = quantite === null ? null : avertissementVolume(produit, quantite.unite);
  if (volume !== null) messages.push(`${volume.texte.slice(0, 1).toUpperCase()}${volume.texte.slice(1)}.`);
  if (quantite !== null && quantite.valeur > 0 && produit !== null && !['kg', 't', 'L', 'm3'].includes(quantite.unite)) messages.push(`« ${quantite.unite} » : noté tel quel, sans compter les unités N-P-K.`);
  if (l.emplacementIds.length > 1 && quantite !== null) messages.push(`${enFrancais(quantite.valeur)} ${quantite.unite} au total, pour les ${String(l.emplacementIds.length)} planches.`);
  if (l.especeId !== null) problemes.push(...cultureEnPlace(d, l, _jour).problemes);
  if (l.emplacementIds.length === 0 && !problemes.some((p) => LIEU.has(p))) problemes.push('emplacement_manquant');
  const nom = produit?.nom ?? libre;
  const proches_ = r?.sorte === 'choix' ? r.ids : r?.sorte === 'unique' ? [r.id] : [];
  return {
    titre: `${nom ?? (dit === null ? 'Apport à préciser' : `« ${dit} »`)}${quantite === null ? '' : ` : ${enFrancais(quantite.valeur)} ${quantite.unite}`}`,
    lieu: null,
    problemes,
    alertes: [],
    messages,
    cibles: [],
    terrain: {
      ...RIEN,
      produits: [...premiers(fiches, proches_, (p) => p.id).map((p) => ({ cle: p.id, libelle: p.nom })), ...(dit === null ? [] : [{ cle: PRODUIT_LIBRE, libelle: `« ${dit} », sans calcul d’unités` }])],
      produitId: produit?.id ?? (libre === null ? '' : PRODUIT_LIBRE),
      dose: lue.texte,
      unite,
      partage: lue.partage,
      zones: zonesAChoisir(d, t),
    },
    saisies: nom === null || quantite === null || l.emplacementIds.length === 0 ? [] : [saisieApport({ date: l.date, emplacementIds: l.emplacementIds, categorie: categorieDe(produit?.unite ?? quantite.unite), produit: { id: produit?.id ?? null, nom }, quantite }, 'voix')],
  };
};

const ETATS_DITS: readonly (readonly [string, boolean])[] = [['oui', true], ['non', false]];

const analyserAbri: Analyseur = (d, aujourdhui, l, t) => {
  const problemes: ProblemeLigne[] = [];
  const messages: string[] = [];
  const zoneId = t.zoneId ?? t.lu.zoneId;
  const declares = abrisDeclares(d.terrain?.abris ?? []);
  const abri = d.terrain?.abris.find((a) => a.id === zoneId) ?? null;
  problemes.push(...l.aCorriger.filter((p) => !(p === 'zone_inconnue' && abri !== null)));
  if (abri === null && !problemes.includes('zone_inconnue')) problemes.push('zone_manquante');
  const equipements = abri === null ? uniques(declares.flatMap((a) => equipementsDeZone(a))) : equipementsDeZone(abri);
  const voulu = t.equipement === null ? t.lu.equipement : (equipements.find((e) => e === t.equipement) ?? null);
  const equipement = equipements.find((e) => e === voulu) ?? null;
  if (equipement === null) problemes.push('equipement_manquant');
  if (voulu !== null && equipement === null && abri !== null) messages.push(`${abri.nom} n’a pas de ${libelleEquipement(voulu)} déclaré : à ajouter dans Ferme, « Saisons, zones et planches ».`);
  const actif = t.etat === null ? t.lu.actif : (ETATS_DITS.find(([cle]) => cle === t.etat)?.[1] ?? null);
  if (actif === null) problemes.push('etat_manquant');
  if (t.lu.precision !== null) messages.push(`« ${t.lu.precision} » est gardé en note : l’état se note ${equipement === 'chauffage' ? 'allumé ou éteint' : equipement === 'voile' ? 'posé ou retiré' : 'ouvert ou fermé'}.`);
  if (abri !== null && equipement !== null && actif !== null) {
    // L'état courant est celui de la dernière saisie : « ce matin » ou « hier », dit après coup, effacerait un changement plus récent.
    const courant = etatCourant(d.terrain?.etats ?? [], abri.id.toLowerCase(), equipement, '9999-12-31T23:59:59.999Z');
    const apresCoup = l.date < aujourdhui || l.action.dit.quand != null;
    if (courant !== null && apresCoup && courant.actif !== actif && courant.depuis.slice(0, 10) >= l.date) {
      messages.push(`Noté depuis : ${phraseEtat(equipement, courant.actif)}. Valider dirait ${phraseEtat(equipement, actif)} maintenant.`);
      if (!t.etatAccepte) problemes.push('etat_depasse');
    }
  }
  return {
    titre: equipement === null ? 'État de serre à préciser' : actif === null ? `${libelleEquipement(equipement).slice(0, 1).toUpperCase()}${libelleEquipement(equipement).slice(1)}` : `${phraseEtat(equipement, actif).slice(0, 1).toUpperCase()}${phraseEtat(equipement, actif).slice(1)}${t.lu.precision === null ? '' : `, ${t.lu.precision}`}`,
    lieu: abri?.nom ?? l.action.dit.zone ?? 'Serre à choisir',
    problemes,
    alertes: [],
    messages,
    cibles: [],
    terrain: { ...RIEN, serres: declares.map((a) => ({ cle: a.id, libelle: a.nom })), zoneId: abri?.id ?? '', equipements: equipements.map((e) => ({ cle: e, libelle: libelleEquipement(e) })), equipement: equipement ?? '', etat: actif === null ? '' : actif ? 'oui' : 'non', zones: abri === null ? t.zonesPossibles.map((z) => ({ cle: z, libelle: d.bib.zones.get(z) ?? '' })) : [] },
    saisies: abri === null || equipement === null || actif === null ? [] : [saisieEtatAbri(l.date, { zoneId: abri.id, equipement, actif }, null, 'voix', t.lu.precision)],
  };
};

const LIEU: ReadonlySet<ProblemeLigne> = new Set<ProblemeLigne>(['zone_inconnue', 'zone_manquante', 'planche_inconnue', 'planche_ambigue', 'rangs_sans_planche', 'emplacement_manquant', 'rangs_est_ouest', 'planches_non_placees', 'trop_peu_de_planches', 'cote_ambigu', 'groupes_chevauches', 'culture_introuvable', 'cultures_en_lecture']);
const zonesAChoisir = (d: DonneesDictee, t: TerrainLigne): readonly Choix[] => (t.zonesPossibles.length === 0 ? [] : [...t.zonesPossibles.map((z) => ({ cle: z, libelle: d.bib.zones.get(z) ?? '' })), { cle: PARTOUT, libelle: 'Partout' }]);

/** La culture dite, là où elle est en place sur ces planches ce jour-là. */
function cultureEnPlace(d: DonneesDictee, l: Ligne, aujourdhui: string): { readonly siennes: readonly { readonly cible: SaisieEvenement['culture']; readonly emplacementIds: readonly string[] }[]; readonly problemes: readonly ProblemeLigne[] } {
  if (l.aCorriger.includes('espece_inconnue') || l.aCorriger.includes('variete_inconnue')) return { siennes: [], problemes: [] };
  if (l.especeId === null) return { siennes: l.emplacementIds.length === 0 ? [] : [{ cible: null, emplacementIds: l.emplacementIds }], problemes: [] };
  const cultures = culturesDuJour(d, l.date, aujourdhui);
  if (cultures === undefined) return { siennes: [], problemes: ['cultures_en_lecture'] };
  const correspondent = cultures.filter((c) => correspond(d, c, l));
  const siennes = correspondent.flatMap((c) => {
    const emplacementIds = l.emplacementIds.filter((id) => c.emplacements.some((e) => e.id === id));
    return emplacementIds.length === 0 ? [] : [{ cible: c.cible, emplacementIds }];
  });
  if (siennes.length > 0) return { siennes, problemes: [] };
  return { siennes, problemes: l.emplacementIds.length > 0 || correspondent.length === 0 ? ['culture_introuvable'] : [] };
}

/** Culture et planches d'une observation ou d'un travail : un événement par culture du plan. */
function surCulture(d: DonneesDictee, l: Ligne, t: TerrainLigne, aujourdhui: string) {
  const { siennes, problemes: absente } = cultureEnPlace(d, l, aujourdhui);
  const problemes: ProblemeLigne[] = [...l.aCorriger, ...absente];
  if (t.cultureAConfirmer) problemes.push('culture_a_confirmer');
  if (l.emplacementIds.length === 0 && !problemes.some((p) => LIEU.has(p))) problemes.push('emplacement_manquant');
  const nom = d.bib.especes.find((e) => e.id === l.especeId)?.nom ?? null;
  const cultures = [...new Map((culturesDuJour(d, l.date, aujourdhui) ?? []).map((c) => [c.especeId, { cle: c.especeId, libelle: c.espece }])).values()];
  return { siennes, problemes, nom, montre: { ...RIEN, cultures, aConfirmer: t.cultureAConfirmer ? nom : null, zones: zonesAChoisir(d, t) } };
}

const NATURES: Readonly<Record<NatureObservation, string>> = { ravageur: 'Ravageur', maladie: 'Maladie', stade: 'Stade de la culture', autre: 'Autre' };
export const CHOIX_NATURES: readonly Choix[] = Object.entries(NATURES).map(([cle, libelle]) => ({ cle, libelle }));
export const CHOIX_GRAVITES: readonly Choix[] = [{ cle: 'faible', libelle: 'Faible' }, { cle: 'moyenne', libelle: 'Moyenne' }, { cle: 'forte', libelle: 'Forte' }];

const analyserObservation: Analyseur = (d, aujourdhui, l, t) => {
  const { siennes, problemes, nom, montre } = surCulture(d, l, t, aujourdhui);
  const nature = (Object.keys(NATURES) as NatureObservation[]).find((n) => n === (t.nature ?? t.lu.nature)) ?? null;
  if (nature === null) problemes.push('nature_manquante');
  const gravite = (['faible', 'moyenne', 'forte'] as const).find((g) => g === (t.gravite ?? t.lu.gravite)) ?? null;
  const note = (t.note ?? t.lu.note ?? '').trim();
  return {
    titre: [nature === null ? 'Observation' : NATURES[nature], nom].filter((x) => x !== null).join(' : '),
    lieu: null,
    problemes,
    alertes: [],
    messages: [`« ${note} »${gravite === null ? '' : ` · gravité ${gravite}`}`],
    cibles: [],
    terrain: { ...montre, nature: nature ?? '', gravite: gravite ?? '', note },
    saisies: nature === null ? [] : siennes.map((s): SaisieEvenement => ({ type: 'observation', date: l.date as DateCalendaire, source: 'voix', culture: s.cible, emplacementIds: s.emplacementIds as Id<'Emplacement'>[], note: note === '' ? null : note, photos: [], remplaceEvenement: null, detail: { nature, gravite } })),
  };
};

const analyserTravail: Analyseur = (d, aujourdhui, l, t) => {
  const { siennes, problemes, nom, montre } = surCulture(d, l, t, aujourdhui);
  const dit = l.action.tache ?? '';
  const connus = designes(dit, TYPES_TRAVAIL);
  if (!t.lu.travail && l.cible === null) problemes.push('travail_introuvable');
  const type = l.cible ?? (connus.length === 1 && t.lu.travail ? (connus[0]?.nom ?? null) : null);
  const detail = type === null ? null : detailTravail(type);
  if (detail === null && t.lu.travail) problemes.push('travail_introuvable');
  const proche = TRAVAUX_CONNUS.filter((x) => ressemble(dit, x) || motsDe(dit).some((m) => motsDe(x).some((y) => proches(m, y))));
  const titre = type ?? dit;
  return {
    titre: `${titre.slice(0, 1).toUpperCase()}${titre.slice(1)}${nom === null ? '' : ` : ${nom}`}`,
    lieu: null,
    problemes,
    alertes: [],
    messages: [...(detail === null ? [] : ['Pas prévu au plan : noté en plus.']), ...(t.lu.maniere === null ? [] : [`« ${t.lu.maniere} » : gardé en note.`])],
    cibles: connus.length === 1 && t.lu.travail ? [] : uniques([...proche, ...TRAVAUX_CONNUS]).map((x) => ({ cle: x, libelle: `${x.slice(0, 1).toUpperCase()}${x.slice(1)}` })),
    terrain: montre,
    saisies: detail === null ? [] : siennes.map((s): SaisieEvenement => ({ type: 'intervention', date: l.date as DateCalendaire, source: 'voix', culture: s.cible, emplacementIds: s.emplacementIds as Id<'Emplacement'>[], note: t.lu.maniere, photos: [], remplaceEvenement: null, detail })),
  };
};

// ── Ce qui est dit et n'est nulle part ───────────────────────────────────────────────────────

/** Les planches et les zones d'une ligne, pour la relecture : celles que la vanne arrose, la serre dont l'état change. */
export function lieuxTerrain(d: DonneesDictee, l: Ligne): { readonly emplacementIds: readonly string[]; readonly zoneIds: readonly string[] } {
  const t = l.terrain;
  if (l.action.type === 'irriguer') return { emplacementIds: d.terrain?.vannes.find((v) => v.id === (t?.vanneId ?? t?.lu.vanneId))?.emplacementIds ?? [], zoneIds: [] };
  return { emplacementIds: l.emplacementIds, zoneIds: l.action.type === 'abri' ? [t?.zoneId ?? t?.lu.zoneId ?? ''].filter((z) => z !== '') : [] };
}

export interface ContexteEcarts {
  readonly d: DonneesDictee;
  readonly phrase: string;
  readonly lecture: Lecture;
  readonly presents: ReadonlySet<Geste>;
  readonly lignes: readonly Ligne[];
  /** Celles d'arrivée comprises. */
  readonly toutes: readonly Ligne[];
}

/** Coche dans la lecture ce que ces lignes expliquent, et rend ce qui est reconnu et oublié. */
export function ecartsTerrain(c: ContexteEcarts): readonly Ecart[] {
  const de = (type: Geste): readonly Ligne[] => c.toutes.filter((l) => l.action.type === type && l.terrain !== null);
  return [...(de('irriguer').length > 0 ? ecartsIrrigation(c, de('irriguer')) : []), ...(de('abri').length > 0 ? ecartsAbri(c, de('abri')) : []), ...(de('fertiliser').length > 0 ? ecartsApport(c, de('fertiliser')) : []), ...(de('observer').length > 0 ? ecartsObservation(c) : [])];
}

function ecartsIrrigation({ d, lecture, presents }: ContexteEcarts, lignes: readonly Ligne[]): readonly Ecart[] {
  const partie = lecture.partieDe('irriguer', presents);
  const vannes = d.terrain?.vannes ?? [];
  const numeros = new Set(lignes.flatMap(({ terrain: t }) => [t?.lu.numero ?? null, vannes.find((v) => v.id === (t?.vanneId ?? t?.lu.vanneId))?.numero ?? null]));
  const dites = vannesDites(partie, nomsZones(d));
  const ecarts: Ecart[] = [];
  const texte = masquer(partie, dites);
  const comptees = dites.filter((v) => v.exclue !== true);
  for (const v of dites) {
    lecture.etendue(v.debut, v.fin);
    if (v.exclue === true ? numeros.has(v.numero) : !numeros.has(v.numero)) {
      const [seule, ...autres] = vannesDuNumero(vannes, v.numero);
      ecarts.push({ cle: `vanne:${String(v.numero)}`, texte: v.exclue === true ? `Vanne ${String(v.numero)} : dite « sauf », mais comptée. Retirez sa ligne.` : `Vanne ${String(v.numero)} : dite, et dans aucune ligne.`, ajouts: v.exclue === true || seule === undefined || autres.length > 0 ? [] : [{ sorte: 'vanne', id: seule.id, libelle: seule.nom, geste: 'irriguer', minutes: pourVanne(comptees, dureesDites(texte), v.numero)?.minutes ?? null }] });
    }
  }
  const lues = lignes.map((l) => lireIrrigation(d, l.terrain ?? neuf(l.action)));
  for (const x of dureesDites(texte)) if (x.minutes !== null && lues.some((i) => i.minutes === x.minutes)) lecture.etendue(x.debut, x.fin);
  for (const x of volumes(texte)) if (lues.some((i) => i.volumeM3 !== null && Math.abs(i.volumeM3 - x.m3) < 1e-6)) lecture.etendue(x.debut, x.fin);
  lecture.motsSeuls(['eau', 'pendant', 'durant', 'duree', 'vanne', 'electrovanne', 'secteur', 'goutte', 'tourne', 'coule', 'route', 'restee']);
  for (const [i, l] of lignes.entries()) {
    if (l.terrain?.lu.numero === null && l.terrain.lu.vanne !== null) lecture.meilleure(l.terrain.lu.vanne, proches);
    const id = lues[i]?.recetteId ?? '';
    if (id === '') continue;
    lecture.motsSeuls(['recette', 'fertirrigation', 'fertigation', 'solution', 'nutritive', 'mere', 'engrais']);
    const recette = d.terrain?.recettes.find((r) => r.id === id);
    if (recette !== undefined && lecture.nom(recette.nom).length === 0) lecture.meilleure(recette.nom, proches);
    if (l.terrain?.lu.recette != null) lecture.meilleure(l.terrain.lu.recette, proches);
  }
  // « Ouvert la vanne 12 vingt minutes » : c'est l'arrosage.
  for (const m of lecture.mots) if (/^(?:ouverte?s?|lancee?s?|demarree?s?)$/.test(m.mot) && lecture.gesteA(m.debut) === 'irriguer') lecture.etendue(m.debut, m.fin);
  return ecarts;
}

function ecartsAbri({ d, lecture, presents }: ContexteEcarts, lignes: readonly Ligne[]): readonly Ecart[] {
  const ecarts: Ecart[] = [];
  const partie = lecture.partieDe('abri', presents);
  const dits = equipementsDits(partie);
  for (const e of dits) {
    lecture.etendue(e.debut, e.fin);
    for (const x of e.etats) lecture.etendue(x.debut, x.fin);
    if (!lignes.some((l) => l.terrain?.lu.mention === e.debut)) ecarts.push({ cle: `equipement:${String(e.debut)}`, texte: `« ${partie.slice(e.debut, e.fin)} »${e.actif === null || e.equipements[0] === undefined ? '' : ` (${phraseEtat(e.equipements[0], e.actif)})`} : dit, et dans aucune ligne.`, ajouts: [] });
  }
  if (dits.length === 0) lecture.verbes('abri');
  lecture.motsSeuls(['sont']);
  if (lignes.some((l) => l.terrain?.zoneChoisie === PARTOUT)) lecture.motsSeuls(['toutes', 'tous', 'partout', 'serre', 'tunnel', 'abri']);
  // « La serre », choisie d'un tap entre deux.
  for (const l of lignes) if (l.terrain?.zoneId != null && l.terrain.zonesPossibles.length > 0) lecture.motsSeuls([tete1(d.bib.zones.get(l.terrain.zoneId) ?? '')]);
  // « La serre », sans son nom : celle qui est notée, s'il n'y en a pas d'autre à confondre.
  if (d.terrain !== null && abrisDeTete(d).length === 1) lecture.motsSeuls(['serre', 'tunnel', 'abri']);
  return ecarts;
}

function ecartsApport({ d, lecture, presents }: ContexteEcarts, lignes: readonly Ligne[]): readonly Ecart[] {
  const partie = lecture.partieDe('fertiliser', presents);
  lecture.motsSeuls(['total', 'tout', 'engrais']);
  // « Sur toute la zone E1 » : ses planches y sont toutes.
  const entiere = (l: Ligne): boolean => l.especeId === null && l.action.planchesNommees !== true && d.bib.planches.filter((p) => p.proposee && d.bib.planches.some((x) => x.zoneId === p.zoneId && l.emplacementIds.includes(x.id))).every((p) => l.emplacementIds.includes(p.id));
  if (lignes.every((l) => l.emplacementIds.length > 0 && entiere(l))) lecture.motsSeuls(['toute', 'zone']);
  if (!chacun(partie) || lignes.some((l) => uniteNotee(uniteDe(l)).includes('/')) || !lignes.some((l) => l.emplacementIds.length > 1)) return [];
  return [{ cle: 'chacune', texte: '« Chacune » : la quantité se note au total des planches de la ligne. Corrigez-la si elle vaut pour chaque planche.', ajouts: [] }];
}

/** L'observation garde toute la phrase : rien n'y est « pas compris », sauf un autre geste dit comme fait, et ce que la ferme connaît. */
function ecartsObservation({ d, phrase, lecture, presents, lignes, toutes }: ContexteEcarts): readonly Ecart[] {
  const jour = '2000-01-05' as DateCalendaire;
  const partie = lecture.partieDe('observer', presents);
  // Cultures et zones nommées et reprises par aucune ligne : peut-être une autre observation.
  const reste = masquer(partie, lecture.mots.filter((m) => m.couvert));
  const zones = nomsZones(d);
  const cultures = uniques([...(d.phyto?.cultures.values() ?? [])].flat().map((c) => c.espece));
  const ecarts = nomsNonRepris(reste, [], [...zones, ...cultures]).map((nom): Ecart => {
    const zoneId = [...d.bib.zones].find(([, n]) => n === nom)?.[0];
    const especeId = [...(d.phyto?.cultures.values() ?? [])].flat().find((c) => c.espece === nom)?.especeId;
    return { cle: `observe:${nom}`, texte: `${nom} : dit dans l’observation, et dans aucune ligne.`, ajouts: zoneId !== undefined ? [{ sorte: 'zone', id: zoneId, libelle: nom, geste: 'observer' }] : especeId === undefined ? [] : [{ sorte: 'culture', id: especeId, varieteId: null, libelle: nom, geste: 'observer' }] };
  });
  const equipements = equipementsDits(phrase);
  for (const m of lecture.mots) {
    const geste = lecture.gesteA(m.debut, false);
    const clause = lecture.clauses.findLast((x) => x.debut <= m.debut);
    const texte = clause === undefined ? '' : phrase.slice(clause.debut, clause.fin);
    const autre = geste !== null && geste !== 'observer' && !presents.has(geste);
    const nomme = geste !== 'abri' || equipements.some((e) => clause !== undefined && e.debut >= clause.debut && e.debut < clause.fin);
    if (geste === null || geste === 'observer' || (autre && (!nomme || dateDeLaPhrase(texte, jour).pasFait))) lecture.etendue(m.debut, m.fin);
  }
  if (!lignes.some((l) => l.action.type === 'observer')) return [];
  // « Pucerons et mildiou… » : une nature dite qu'aucune ligne ne porte.
  const portees = new Set(toutes.flatMap((l) => (l.action.type === 'observer' ? [l.terrain?.nature ?? l.terrain?.lu.nature] : [])));
  const natures = [...naturesDites(partie)].filter((n) => n !== 'stade' && !portees.has(n) && !portees.has(null) && !toutes.some((l) => l.terrain?.nature != null));
  ecarts.push(...natures.map((n): Ecart => ({ cle: `nature:${n}`, texte: `${NATURES[n]} : dit, et dans aucune ligne.`, ajouts: [] })));
  // La note garde tout ; mais un traitement, un arrosage ou un travail fait n'existe pas s'il n'est que là.
  const tus = gestesTus(d, partie, toutes, '2000-01-05').filter((x) => !x.cle.startsWith('geste:'));
  const travaux = gestesTus(d, partie, toutes, '2000-01-05').filter((x) => x.cle.startsWith('geste:') && !lecture.reste().some((m) => x.texte.includes(m.texte) || m.texte.includes(x.texte.slice(2, x.texte.indexOf(' »')))));
  return [...ecarts, ...tus, ...travaux];
}

/** Ce qui est dit et oublié, ajouté d'un tap : une ligne de plus, comme la dernière de ce geste. */
export function ajouterTerrain(lignes: readonly Ligne[], ajout: { readonly sorte: string; readonly id: string; readonly varieteId?: string | null; readonly minutes?: number | null }, geste: Geste, cle: number, placer: (l: Ligne) => Ligne): readonly Ligne[] {
  const i = lignes.findLastIndex((l) => l.action.type === geste && l.terrain !== null);
  const modele = lignes[i];
  const t = modele?.terrain;
  if (modele === undefined || t == null) return lignes;
  const nue: Ligne = { ...modele, cle, aCorriger: modele.aCorriger.filter((p) => PROBLEMES_DATE.includes(p)), ...suivre(modele, { horsCulture: [], zonesPossibles: [], deductions: [], nonEntendus: [], cultureAConfirmer: false }) };
  const plus = ((): Ligne => {
    if (ajout.sorte === 'vanne') return { ...nue, terrain: { ...t, ...suiviDe(nue), vanneId: ajout.id, duree: null, volume: null, lu: { ...t.lu, vanne: null, numero: null, vanneId: null, minutes: ajout.minutes ?? null, volumeM3: null } } };
    if (geste === 'abri') return { ...nue, terrain: { ...t, ...suiviDe(nue), zoneId: ajout.id, zoneChoisie: null } };
    const action: ActionProposee = { ...nue.action, dit: { ...nue.action.dit, espece: null, variete: null, zone: null }, especeId: null, varieteId: null, emplacementIds: ajout.sorte === 'planche' ? [ajout.id] : [] };
    return placer({ ...nue, action, especeId: ajout.sorte === 'culture' ? ajout.id : ajout.sorte === 'zone' ? modele.especeId : null, varieteId: ajout.sorte === 'culture' ? (ajout.varieteId ?? null) : null, emplacementIds: action.emplacementIds, ...suivre(nue, { numeros: null, zoneChoisie: ajout.sorte === 'zone' ? ajout.id : null }) });
  })();
  return [...lignes.slice(0, i + 1), plus, ...lignes.slice(i + 1)];
}

/** Le travail est dit, par son nom ou son verbe (« butté » pour buttage) : le modèle ne l'a pas inventé. */
const travailDit = (tache: string, phrase: string): boolean => entendu(tache, phrase).texte !== '' || racinesTravail(tache).some((r) => motsDe(phrase).some((m) => m.startsWith(r)));
