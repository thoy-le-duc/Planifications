/**
 * T183c — une plantation ou un semis ne s'écrit que d'après la phrase. La grammaire du cœur (`comprendrePlantation`)
 * comprend chaque mot, et le code trouve la culture et les planches qu'elle désigne. Mêmes règles que pour une récolte
 * (./recolte-phrase.ts) :
 *  - tout est compris, et l'assistant dit pareil : un tap ;
 *  - tout est compris, et l'assistant dit autre chose : la ligne suit la phrase, l'écart est annoncé, « Valider » confirme ;
 *  - un mot n'est pas compris (« pas », « environ », « les piquets ») : rien n'est coché, on choisit.
 * Une pérenne garde les règles de T142 : sa ligne reste telle quelle si la phrase dit pareil ; sinon elle se remplit. Pur.
 */
import type { DateCalendaire } from '@planif/core';
import { cleNom, comprendrePlantation, dateDictee, datesDites, enTetePlantation, Lecture, lundiApres, motsDe, numeroPlanche, plate, qualificatifsLibres, SALADES, zonesEntendues, type ActionProposee, type Geste, type NomsPlantation, type ObjetPlante, type PhrasePlantation, type ProblemeDictee } from '@planif/core/dictee';
import { itinerairesDe, modeDe, objetJson, type EspeceLue, type PlancheLue } from '../serie/calculs.ts';
import { estPlantation, jourDeSemaine, type Ligne } from './analyse.ts';
import type { ContexteArrachage } from './arrachage.ts';
import type { DonneesDictee } from './lecture.ts';
import { plantsDits, type MiseEnPlaceLigne, type PlantationProposee } from './plantation-ligne.ts';
import { DU_LIEU } from './recolte.ts';
import { DU_JOUR, enClair, memes, PAS_AFFIRME, planchesParCode, sansCle } from './recolte-phrase.ts';
import { codesDe, dansLaZone } from './traitement.ts';

const DE_LA_CULTURE: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['culture_manquante', 'espece_inconnue', 'variete_inconnue']);
const MISES_EN_PLACE: ReadonlySet<Geste> = new Set<Geste>(['planter', 'semer']);
const estMiseEnPlace = (l: Ligne): boolean => MISES_EN_PLACE.has(l.action.type);

const nomEspece = (d: DonneesDictee, id: string | null): string | undefined => d.bib.especes.find((e) => e.id === id)?.nom;
const nomVariete = (d: DonneesDictee, id: string | null): string | undefined => d.bib.varietes.find((v) => v.id === id)?.nom;

/** Les noms d'une ferme ne changent pas d'une phrase à l'autre : des milliers de planches et de variétés. */
const nomsLus = new WeakMap<DonneesDictee, NomsPlantation>();
function nomsDe(d: DonneesDictee): NomsPlantation {
  const lus = nomsLus.get(d);
  if (lus !== undefined) return lus;
  const zones = [...d.bib.zones.values()];
  const especes = [...new Set([...d.bib.especes.map((e) => e.nom), ...SALADES])];
  // « T2 », quand tous les codes de Tunnel 2, et eux seuls, commencent par « T2- ».
  const debuts = new Map<string, Set<string>>();
  for (const p of d.plantables.planches) {
    const debut = /^(\p{L}+\d+)-/u.exec(p.code)?.[1];
    if (debut !== undefined) debuts.set(debut, (debuts.get(debut) ?? new Set<string>()).add(p.nomZone));
  }
  const abreges = [...debuts].flatMap(([dit, [zone, ...autres]]) => (zone === undefined || autres.length > 0 || zones.some((z) => cleNom(z) === cleNom(dit)) ? [] : [{ dit, zone }]));
  const noms: NomsPlantation = {
    zones,
    especes,
    varietes: d.bib.varietes.map((v) => ({ nom: v.nom, espece: nomEspece(d, v.especeId) ?? '' })),
    qualificatifs: qualificatifsLibres([...especes, ...d.bib.varietes.map((v) => v.nom), ...zones]),
    planches: planchesParCode(d),
    abreges,
  };
  nomsLus.set(d, noms);
  return noms;
}

// ── Ce que la phrase désigne ─────────────────────────────────────────────────────────────────

interface Jour {
  readonly date: string;
  readonly temps: 'passe' | 'futur' | null;
  readonly probleme: ProblemeDictee | null;
  readonly possibles: readonly string[];
  /** Les mots du jour : « la semaine prochaine ». */
  readonly quand: string | null;
}
type ObjetSur = ObjetPlante & { readonly geste: 'planter' | 'semer' };
/** Une mise en place de la phrase, avec sa culture et ses planches. */
interface Designee {
  readonly objet: ObjetSur;
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly perenne: boolean;
  /** null : pas sûres, `pourquoi` le dit. */
  readonly planches: readonly PlancheLue[] | null;
  readonly pourquoi: string;
  readonly manque: ProblemeDictee | null;
  /** Aucune planche dite : toutes celles de la zone dite, ou ouverte. */
  readonly entiere: boolean;
  readonly note: string | null;
  readonly jour: Jour;
}

/** L'espèce de ce nom : celle de l'assistant si c'est la même, sinon celle qui a un itinéraire. « Salade » se dit d'une laitue. */
function especeDe(d: DonneesDictee, o: ObjetPlante, siennes: readonly Ligne[]): { readonly espece: EspeceLue | null; readonly note: string | null } {
  const dite = o.espece;
  if (dite === null) return { espece: null, note: null };
  const nommees = (nom: string): readonly EspeceLue[] => d.bib.especes.filter((e) => cleNom(e.nom) === cleNom(nom));
  const exactes = nommees(dite);
  const voisines = exactes.length > 0 || !SALADES.some((x) => cleNom(x) === cleNom(dite)) ? [] : d.bib.especes.filter((e) => SALADES.some((x) => cleNom(x) === cleNom(e.nom)));
  const possibles = exactes.length > 0 ? exactes : new Set(voisines.map((e) => cleNom(e.nom))).size === 1 ? voisines : [];
  const espece = possibles.find((e) => siennes.some((l) => l.especeId === e.id)) ?? possibles.find((e) => itinerairesDe(d.bib, { especeId: e.id, varieteId: null }).length > 0) ?? possibles[0] ?? null;
  if (espece === null) return { espece, note: null };
  const entier = `${dite}${o.qualificatif === null ? '' : ` ${o.qualificatif}`}`;
  return { espece, note: cleNom(entier) === cleNom(espece.nom) ? null : `« ${entier} » : noté comme ${espece.nom}.` };
}

function unRangParPlanche(d: DonneesDictee, espece: EspeceLue | null): boolean {
  const siens = espece === null ? [] : itinerairesDe(d.bib, { especeId: espece.id, varieteId: null });
  return siens.length > 0 && siens.every((i) => rangsParPlanche(i.parametresTexte) === 1);
}
function rangsParPlanche(parametres: string): unknown {
  const densite = objetJson(parametres)?.densite;
  return typeof densite === 'object' && densite !== null && 'rangsParPlanche' in densite ? densite.rangsParPlanche : null;
}

/** Les planches dites ; une zone sans planche les désigne toutes. */
function planchesDe(d: DonneesDictee, o: ObjetPlante, espece: EspeceLue | null, ici: string | null): Pick<Designee, 'planches' | 'pourquoi' | 'manque' | 'entiere'> {
  const perenne = espece?.perenne === true;
  const rien = (pourquoi: string, manque: ProblemeDictee = 'emplacement_manquant') => ({ planches: null, pourquoi, manque, entiere: false });
  const toutes = (perenne ? d.plantables.planches : d.bib.planches).filter((p) => p.proposee);
  // « Les asperges rangs 1 à 8 » : la zone Asperges, si aucune autre n'est dite.
  const nomDite = o.zone ?? (perenne && o.numeros !== null && ici === null ? [...d.bib.zones.values()].find((nom) => cleNom(nom) === cleNom(espece.nom)) : undefined);
  const zones = [...d.bib.zones].flatMap(([id, nom]) => (nom === nomDite ? [id] : []));
  const plancheIci = o.zone === null ? toutes.find((p) => p.id === ici) : undefined;
  if (o.zone === null && o.numeros === null && plancheIci !== undefined) return { planches: [plancheIci], pourquoi: '', manque: null, entiere: false };
  const zoneIci = o.zone === null && ici !== null ? (plancheIci?.zoneId ?? ici) : null;
  const cherchees = zoneIci === null ? zones : [zoneIci];
  if (cherchees.length > 1) return rien('Deux zones portent ce nom.');
  const [zoneId] = cherchees;
  const nomZone = zoneId === undefined ? 'la ferme' : (d.bib.zones.get(zoneId) ?? 'cette zone');
  if (zoneId === undefined && o.numeros === null) return rien('');
  const directes = toutes.filter((p) => p.zoneId === zoneId);
  const la = zoneId === undefined ? toutes : directes.length > 0 ? directes : toutes.filter((p) => dansLaZone(d, p.zoneId, zoneId));
  if (la.length === 0) return rien(`${nomZone} : aucune planche.`);
  if (o.cote !== null) return rien('Le côté ne se compte pas ici.');
  if (o.compte !== null && o.compte !== la.length) return rien(`${nomZone} : ${String(la.length)} en tout, pas ${String(o.compte)}.`);
  if (o.numeros === null) return { planches: la, pourquoi: '', manque: null, entiere: true };
  // « Rang 2 » d'une salade à trois rangs par planche ne dit pas quelle planche.
  if (o.enRangs && !perenne && !unRangParPlanche(d, espece)) return rien('', 'rangs_sans_planche');
  const trouvees = o.numeros.map((n, i) => {
    const code = o.codes?.[i];
    const exactes = code === undefined ? [] : la.filter((p) => cleNom(p.code) === cleNom(code));
    return { n, siennes: exactes.length > 0 ? exactes : la.filter((p) => numeroPlanche(p.code) === n) };
  });
  const absentes = trouvees.filter((x) => x.siennes.length === 0).map((x) => x.n);
  if (absentes.length > 0) return rien(`Pas de planche ${absentes.join(', ')} dans ${nomZone}.`);
  if (trouvees.some((x) => x.siennes.length > 1)) return rien('Plusieurs planches portent ce numéro.');
  const ids = new Set(trouvees.flatMap((x) => x.siennes.map((p) => p.id)));
  return ids.size < trouvees.length ? rien('Une planche est dite deux fois.') : { planches: la.filter((p) => ids.has(p.id)), pourquoi: '', manque: null, entiere: false };
}

/** Le jour dit ; « planté » est passé, « je vais planter » à venir. `ailleurs` : un jour dit, sans savoir s'il est à cette mise en place. */
function jourDe(texte: string, o: ObjetPlante, ailleurs: readonly string[], jourDicte: string): Jour {
  const jour = jourDicte as DateCalendaire;
  if (o.jour === null) {
    if (o.temps === 'futur' && !o.enMain) return { date: jour, temps: 'futur', probleme: 'date_incomprise', possibles: [jour, lundiApres(jour, 1)], quand: null };
    return ailleurs.length > 0 ? { date: jour, temps: o.temps, probleme: 'date_ambigue', possibles: [jour, ...ailleurs], quand: null } : { date: jour, temps: o.temps, probleme: null, possibles: [], quand: null };
  }
  const quand = motsDuJour(texte, o.jour);
  const lu = dateDictee({ quand, decalageJours: null, temps: o.temps, dejaFait: false }, jour);
  // « Planter des salades demain » : à venir ; « semis de carottes hier » : fait.
  const temps = o.aConfirmer ? null : o.temps ?? (lu.date < jour ? 'passe' : lu.date > jour ? 'futur' : null);
  if (lu.probleme === null && (temps === 'passe' || o.aConfirmer) && lu.date > jour) return { date: lu.date, temps, probleme: 'date_discordante', possibles: [jour, lu.date], quand };
  return { date: lu.date, temps, probleme: lu.probleme, possibles: lu.possibles, quand };
}

const motsDuJour = (texte: string, { debut, fin }: { readonly debut: number; readonly fin: number }): string => texte.slice(debut, fin).replace(/^en (?=semaine)/iu, '');

/** « En 2025 », « le 15 septembre en 2025 » : ce n'est pas le jour calculé. Lequel ? Le même jour de cette année-là se propose. */
function dansSonAnnee(jour: Jour, annee: number, jourDicte: string): Jour {
  if (jour.quand !== null && jour.date.startsWith(String(annee))) return jour;
  const alors = `${String(annee)}${jour.date.slice(4)}`;
  const existe = jour.quand !== null && /\d.*(?:\p{L}{3}|\/)/u.test(jour.quand) && new Date(`${alors}T00:00:00Z`).toISOString().startsWith(alors);
  return { ...jour, probleme: 'date_ambigue', possibles: [...(existe ? [alors] : []), jourDicte], quand: [jour.quand, `en ${String(annee)}`].filter((t) => t !== null).join(' ') };
}

function designer({ d, jourDicte, ici }: ContexteArrachage, texte: string, o: ObjetSur, siennes: readonly Ligne[], ailleurs: readonly string[], annee: number | null = o.annee): Designee {
  const { espece, note } = especeDe(d, o, siennes);
  const varietes = o.variete === null ? [] : d.bib.varietes.filter((v) => cleNom(v.nom) === cleNom(o.variete ?? ''));
  const variete = varietes.find((v) => v.especeId === espece?.id) ?? varietes.find((v) => cleNom(nomEspece(d, v.especeId) ?? '') === cleNom(espece?.nom ?? ''));
  // « Planté des Marmande », et deux cultures ont cette variété : laquelle ?
  const aPlusieurs = new Set(varietes.map((v) => cleNom(nomEspece(d, v.especeId) ?? ''))).size > 1 && !new Lecture(texte).nomsDits([espece?.nom ?? '']).some((x) => x.nom !== '');
  const especeId = aPlusieurs ? null : (espece?.id ?? null);
  const perenne = espece?.perenne === true;
  const jour = jourDe(texte, o, ailleurs, jourDicte);
  return { objet: o, especeId, varieteId: aPlusieurs ? null : (variete?.id ?? null), perenne, ...planchesDe(d, o, espece, ici), note, jour: perenne || annee === null ? jour : dansSonAnnee(jour, annee, jourDicte) };
}

// ── Ce que l'assistant avait compris d'autre ─────────────────────────────────────────────────

const modeDeSemis = (o: ObjetPlante): Ligne['semis'] => (o.semis === null ? null : o.semis === 'place' ? 'semis_direct' : 'plant_maison');
/** Un nombre de plants rendu comme une quantité : le même. */
const plantsRendus = (a: ActionProposee): number | null => a.plants ?? (a.unite === 'piece' ? a.quantite : null);

/** Les façons de semer que cette culture permet : une seule ne se dit pas. */
const modesDe = (d: DonneesDictee, x: Designee): ReadonlySet<string | null> => new Set(x.especeId === null ? [] : itinerairesDe(d.bib, { especeId: x.especeId, varieteId: x.varieteId }).map((i) => modeDe(objetJson(i.parametresTexte))));

/** L'assistant n'a trouvé aucune planche dans la zone qu'il a rendue. null : rien d'autre que la phrase. */
function lieuRendu(d: DonneesDictee, dite: string | null, planches: readonly PlancheLue[]): string | null {
  if (dite === null) return 'pas de lieu';
  const [nom, ...autres] = zonesEntendues(dite, [...d.bib.zones.values()]);
  const [id, ...homonymes] = [...d.bib.zones].flatMap(([z, n]) => (n === nom ? [z] : []));
  if (id === undefined || autres.length + homonymes.length > 0 || !planches.every((p) => dansLaZone(d, p.zoneId, id))) return dite;
  // « Serre à légumes E », où est la planche 3 de E1 : plus large, pas ailleurs.
  return planches.every((p) => p.zoneId === id) ? `une planche qui n’existe pas dans ${nom ?? dite}` : null;
}

/** Ce que l'assistant avait rendu et que la phrase ne dit pas ; [] : il a dit pareil. */
function ecartsDe(d: DonneesDictee, l: Ligne, x: Designee, jourDicte: string, sansPlants = false): readonly string[] {
  const { action } = l;
  const { objet: o, jour } = x;
  const rendu: string[] = [];
  // Un haricot ne se met en place qu'en le semant : « planté » ou « semé » s'écrit pareil.
  const modes = modesDe(d, x);
  const seulementSeme = modes.size === 1 && modes.has('semis_direct');
  if (action.type !== o.geste && !seulementSeme) rendu.push(action.type === 'semer' ? 'un semis' : 'une plantation');
  const espece = nomEspece(d, l.especeId) ?? action.dit.espece;
  if (cleNom(espece ?? '') !== cleNom(nomEspece(d, x.especeId) ?? o.espece ?? '')) rendu.push(espece ?? 'pas de culture');
  const variete = nomVariete(d, l.varieteId) ?? action.dit.variete;
  if (cleNom(variete ?? '') !== cleNom(o.variete ?? '') && cleNom(variete ?? '') !== cleNom(o.qualificatif ?? '')) rendu.push(variete ?? 'pas de variété');
  if (x.planches !== null && !memes(l.emplacementIds, x.planches.map((p) => p.id))) {
    const lieu = l.emplacementIds.length > 0 ? codesDe(d, l.emplacementIds).join(', ') : l.groupe !== null ? 'une partie des planches' : lieuRendu(d, action.dit.zone, x.planches);
    if (lieu !== null) rendu.push(lieu);
  }
  const plants = plantsRendus(action);
  if (!sansPlants && (action.plants !== undefined || o.plants !== null) && plants !== o.plants) rendu.push(plants === null ? 'pas de nombre de plants' : plantsDits(plants));
  // « En place » d'un radis ne dit rien de plus.
  if (o.geste === 'semer' && l.semis !== modeDeSemis(o) && !(l.semis !== null && o.semis === null && modes.size === 1 && modes.has(l.semis)) && l.semis !== null) rendu.push(l.semis === 'plant_maison' ? 'en pépinière' : 'en place');
  const jourRendu = action.jourRendu ?? action.date;
  if (jour.probleme === null && jourRendu !== jour.date) rendu.push(enClair(jourRendu, jourDicte));
  if (jour.temps !== null && action.temps != null && action.temps !== jour.temps) rendu.push(action.temps === 'futur' ? 'à venir' : 'déjà fait');
  return rendu;
}

// ── Les lignes ───────────────────────────────────────────────────────────────────────────────

/** Les problèmes de la ligne, sans ceux auxquels la phrase répond. */
const restants = (l: Ligne): readonly ProblemeDictee[] => l.aCorriger.filter((p) => !DU_LIEU.has(p) && !DE_LA_CULTURE.has(p) && !DU_JOUR.has(p));

/** Ce que la phrase dit, tel que la ligne le porte. */
function valeurs(d: DonneesDictee, l: Ligne, x: Designee): Pick<Ligne, 'action' | 'especeId' | 'varieteId' | 'emplacementIds' | 'date' | 'plants' | 'semis' | 'aCorriger'> {
  const { objet: o, jour } = x;
  // Dans l'ordre des planches, comme le serveur : les plants les remplissent dans cet ordre.
  const ids = [...(x.planches ?? [])].sort((a, b) => (numeroPlanche(a.code) ?? 0) - (numeroPlanche(b.code) ?? 0)).map((p) => p.id);
  const aCorriger: readonly ProblemeDictee[] = [...restants(l), ...(x.especeId === null ? (['culture_manquante'] as const) : []), ...(ids.length === 0 ? [x.manque ?? ('emplacement_manquant' as const)] : []), ...(jour.probleme === null ? [] : [jour.probleme])];
  const quoi = { especeId: x.especeId, varieteId: x.varieteId, emplacementIds: ids, date: jour.date };
  return {
    ...quoi,
    plants: o.plants,
    semis: o.geste === 'semer' ? modeDeSemis(o) : null,
    aCorriger,
    action: {
      ...sansCle(l.action, 'groupe', 'nombreDit', 'planchesEnCause', 'annee', 'datesPossibles', 'jourRendu', 'jourPasDit', 'plants', 'plantation'),
      ...quoi,
      type: o.geste,
      tache: null,
      quantite: null,
      unite: null,
      semis: o.semis,
      temps: jour.temps,
      dit: { ...l.action.dit, espece: o.espece, variete: o.variete, zone: o.zone, quand: jour.quand },
      problemes: aCorriger,
      ...(o.plants === null ? {} : { plants: o.plants }),
      ...(o.enMain && jour.quand === null ? { jourPasDit: true as const } : {}),
      ...(jour.possibles.length === 0 ? {} : { datesPossibles: jour.possibles }),
    },
  };
}

/** Une ligne neuve de tout ce que l'assistant avait rendu. */
const nue = (l: Ligne): Ligne => ({ ...l, groupe: null, planchesEnCause: [], anneeDite: null, precisionDate: 'jour', cible: null, quantite: null, unite: null, itineraireId: null, seriePrevue: null });

/** Une ligne qui suit la phrase. */
function suivre(d: DonneesDictee, l: Ligne, x: Designee, { relue, auChoix }: { readonly relue: boolean; readonly auChoix: MiseEnPlaceLigne['auChoix'] }, annonce: string | null): Ligne {
  const lues = valeurs(d, l, x);
  const choisir = x.planches !== null || x.manque === 'rangs_sans_planche' ? null : `${x.pourquoi} Choisissez les planches.`.trim();
  return {
    ...nue(l),
    ...lues,
    ...(auChoix === undefined ? {} : { plants: null }),
    miseEnPlace: {
      comprise: true,
      relue,
      annonce: [annonce, choisir].filter((t) => t !== null).join(' '),
      ...(x.note === null ? {} : { note: x.note }),
      ...(x.entiere ? { zoneEntiere: true as const } : {}),
      ...(auChoix === undefined ? {} : { auChoix }),
    },
  };
}

/** « Haricot, F1-P01, F1-P02, à semer le lun. 05/10 » : un bouton ; undefined s'il manque quoi que ce soit. */
function bouton(contexte: ContexteArrachage, l: Ligne, texte: string, lu: ObjetPlante, precise = false): PlantationProposee | undefined {
  const { d } = contexte;
  if (lu.geste === null) return undefined;
  const x = designer(contexte, texte, { ...lu, geste: lu.geste }, [l], []);
  if (x.especeId === null || x.perenne || x.planches === null || x.jour.probleme !== null || x.jour.temps === null) return undefined;
  const { jour, objet: o } = x;
  const culture = [nomEspece(d, x.especeId), nomVariete(d, x.varieteId)].filter((t) => t !== undefined).join(' ');
  const geste = jour.temps === 'futur' ? (o.geste === 'semer' ? 'à semer' : 'à planter') : o.geste === 'semer' ? 'semé' : 'planté';
  const ou = precise || (o.geste === 'semer' && o.semis !== null) ? (o.semis === 'pepiniere' ? ' en pépinière' : ' en place') : '';
  const libelle = [`Oui : ${culture}`, ...(o.plants === null ? [] : [plantsDits(o.plants)]), codesDe(d, x.planches.map((p) => p.id)).join(', '), `${geste}${ou} le ${jourDeSemaine(jour.date)}`].join(', ');
  return { libelle, ligne: { ...nue(l), ...valeurs(d, l, x), miseEnPlace: { comprise: false, relue: true, annonce: '', ...(x.entiere ? { zoneEntiere: true as const } : {}) } } };
}

/** « … planche 3. Non, planche 4. », « … planche 1, euh, planche 2 » : ce qui reprend, et ce qui est repris. */
const REPRISE = /^(?<base>.+?)(?:[\s,;.!…]+(?:(?:euh|heu|bon|alors|ah|non|pardon|enfin|plut[oô]t|en fait)(?!\p{L})[\s,;.!…]*)+|\s*(?:…|\.{2,})\s*)(?:c['’](?:est|était) )?(?<suite>[^\s].*)$/isu;
const REPREND = /(?<!\p{L})(?:non|pardon|enfin|plut[oô]t|en fait)(?!\p{L})|[.;!?…]\s*(?:euh|heu|ah|bon|alors)(?!\p{L})/iu;

/** La phrase corrigée en parlant : les deux lectures, jamais la seule qu'on vient de refuser. */
function lesDeux(contexte: ContexteArrachage, l: Ligne, texte: string, noms: NomsPlantation): MiseEnPlaceLigne['propose'] {
  const { base = '', suite = '' } = REPRISE.exec(texte)?.groups ?? {};
  const [dit, ...autres] = comprendrePlantation(base, noms)?.objets ?? [];
  const [repris, ...encore] = comprendrePlantation(`planté ${suite}`, noms)?.objets ?? [];
  if (dit === undefined || repris === undefined || autres.length + encore.length > 0 || repris.jour !== null || repris.annee !== null || repris.semis !== null) return undefined;
  const { espece, variete, qualificatif, numeros, enRangs, codes, cote, compte, zone } = repris;
  const corrige: ObjetPlante = {
    ...dit,
    ...(espece === null ? {} : { espece, variete, qualificatif }),
    ...(zone === null && numeros === null && cote === null && compte === null ? {} : { numeros, enRangs, codes, cote, compte, zone: zone ?? dit.zone }),
    plants: repris.plants ?? dit.plants,
  };
  const choix = [dit, corrige].map((o) => bouton(contexte, l, base, o)).filter((x) => x !== undefined);
  return new Set(choix.map((x) => x.libelle)).size === 2 ? choix : undefined;
}

/** Ce qui est compris au milieu du reste, d'un bouton. */
function proposer(contexte: ContexteArrachage, l: Ligne, texte: string, noms: NomsPlantation): MiseEnPlaceLigne['propose'] {
  const deux = lesDeux(contexte, l, texte.replace(/[\sø]+$/u, ''), noms);
  if (deux !== undefined) return deux;
  const suites = contexte.phrase.split(/(?<=[.;!?])(?!\d)/u).filter((t) => t.trim() !== '');
  const comprises = suites.flatMap((t, i): readonly { readonly texte: string; readonly objet: ObjetPlante; readonly i: number }[] => {
    const seule = comprendrePlantation(t, noms);
    if (seule === null) return [];
    // « Ça, il faudrait que je le fasse la semaine prochaine. »
    const ensemble = `${t}${suites[i + 1] ?? ''}`;
    const suite = comprendrePlantation(ensemble, noms);
    const [objet] = suite?.objets ?? [];
    if (objet !== undefined && suite?.objets.length === seule.objets.length) return seule.objets.length === 1 ? [{ texte: ensemble, objet, i }] : [];
    return seule.objets.map((x) => ({ texte: t, objet: x, i }));
  });
  const [trouvee, ...autres] = comprises;
  if (trouvee === undefined || autres.length > 0 || suites.length < 2 || REPREND.test(`.${suites.slice(trouvee.i + 1).join('')}`)) return undefined;
  const seul = bouton(contexte, l, trouvee.texte, trouvee.objet);
  return seul === undefined ? undefined : [seul];
}

/** Un mot pas compris : la fiche garde la culture et la zone si la phrase les dit, rien de coché. */
function demander(contexte: ContexteArrachage, l: Ligne, texte: string, seule: boolean, noms: NomsPlantation, enGodets: ObjetPlante | null = null): Ligne {
  const { d } = contexte;
  const lesDites = new Lecture(texte);
  const especes = new Set(lesDites.nomsDits([...new Set(d.bib.especes.map((e) => e.nom))]).map((x) => cleNom(x.nom)));
  const varieteDite = l.varieteId !== null && lesDites.nomsDits([nomVariete(d, l.varieteId) ?? '']).length > 0;
  const dite = l.especeId !== null && (especes.has(cleNom(nomEspece(d, l.especeId) ?? '')) || varieteDite) && !(seule && especes.size > 1);
  const culture = dite ? l.especeId : null;
  const [zone, ...autres] = zonesEntendues(texte, [...d.bib.zones.values()]);
  const passe = /(?<!\p{L})(?:plant|repiqu|sem)é/iu.test(texte.normalize('NFC')) && !PAS_AFFIRME.test(plate(texte));
  const temps = l.action.temps === 'futur' ? 'futur' : passe && l.action.temps === 'passe' ? 'passe' : null;
  const aCorriger: readonly ProblemeDictee[] = [...l.aCorriger.filter((p) => !DU_LIEU.has(p) && !DE_LA_CULTURE.has(p)), ...(culture === null ? (['culture_manquante'] as const) : []), 'emplacement_manquant'];
  const quoi = { especeId: culture, varieteId: culture !== null && varieteDite ? l.varieteId : null, emplacementIds: [] };
  const extrait = texte.replace(/[\s,;.’']*ø+[\s,;.’']*/gu, ' ').trim();
  const court = extrait.length > 90 ? `${extrait.slice(0, 90).trimEnd()}…` : extrait;
  const nom = l.action.type === 'semer' ? 'un semis' : 'une plantation';
  const nombreDit = plantsRendus(l.action) !== null;
  // « Repiqué des salades en godets » : les deux se touchent.
  const ouLa = enGodets === null || !seule ? [] : [bouton(contexte, l, texte, { ...enGodets, semis: null }, true), bouton(contexte, l, texte, { ...enGodets, geste: 'semer' }, true)].filter((x) => x !== undefined);
  const propose = ouLa.length > 0 ? ouLa : seule && enGodets === null ? proposer(contexte, l, texte, noms) : undefined;
  const aFaire = `${propose === undefined ? '' : propose.length > 1 ? 'touchez le bon bouton, ou ' : 'touchez « Oui », ou '}choisissez la culture et les planches${nombreDit ? ', et tapez le nombre de plants' : ''}`;
  return {
    ...nue(l),
    ...quoi,
    plants: null,
    semis: null,
    aCorriger,
    miseEnPlace: {
      comprise: false,
      relue: true,
      annonce: enGodets === null ? `« ${court} » : pas tout compris. Si c’est ${nom}, ${aFaire} ; sinon, retirez la ligne.` : `« ${court} » : en pépinière ou en place ? ${aFaire.charAt(0).toUpperCase()}${aFaire.slice(1)}.`,
      ...(nombreDit ? { plantsADire: true as const } : {}),
      ...(propose === undefined ? {} : { propose }),
    },
    action: {
      ...sansCle(l.action, 'groupe', 'nombreDit', 'planchesEnCause', 'plants', 'plantation'),
      ...quoi,
      dit: { ...l.action.dit, zone: autres.length > 0 ? null : (zone ?? null), ...(culture === null ? { espece: null, variete: null } : quoi.varieteId === null ? { variete: null } : {}) },
      quantite: null,
      unite: null,
      temps,
      semis: null,
      problemes: aCorriger,
    },
  };
}

/** Chaque ligne à la mise en place qui lui ressemble le plus : sa culture, ses planches, son geste, son jour. */
function apparier(d: DonneesDictee, lignes: readonly Ligne[], designees: readonly Designee[]): ReadonlyMap<Designee, Ligne> {
  const paires = designees.flatMap((x, i) => lignes.map((l, j) => {
    const ids = (x.planches ?? []).map((p) => p.id);
    const points = (x.especeId !== null && cleNom(nomEspece(d, l.especeId) ?? '') === cleNom(nomEspece(d, x.especeId) ?? '') ? 8 : 0) + (ids.length > 0 && memes(ids, l.emplacementIds) ? 4 : 0) + (l.action.type === x.objet.geste ? 2 : 0) + ((l.action.jourRendu ?? l.date) === x.jour.date ? 1 : 0);
    return { x, l, points, ordre: Math.abs(i - j) };
  })).sort((a, b) => b.points - a.points || a.ordre - b.ordre);
  const prises = new Map<Designee, Ligne>();
  for (const { x, l } of paires) if (!prises.has(x) && ![...prises.values()].includes(l)) prises.set(x, l);
  return prises;
}

/** La ligne d'une pérenne dit-elle la même chose que la phrase ? Son année, ou son jour, compris. */
function memePerenne(d: DonneesDictee, l: Ligne, x: Designee, jourDicte: string): boolean {
  const { objet: o, jour } = x;
  const { groupe } = l;
  const planches = o.cote !== null ? groupe?.planches.sorte === 'cote' && groupe.planches.cote === o.cote.cote && groupe.planches.nombre === o.cote.nombre && nomZoneDe(d, groupe.zoneId) === (o.zone ?? nomEspece(d, x.especeId)) : x.planches !== null && memes(l.emplacementIds, x.planches.map((p) => p.id));
  const memeJour = o.annee !== null ? l.anneeDite === o.annee : o.jour !== null ? l.anneeDite === null && l.date === jour.date : l.aCorriger.some((p) => DU_JOUR.has(p));
  return estPlantation(d, l) && planches && memeJour && l.plants === o.plants && ecartsDe(d, l, { ...x, planches: null, jour: { ...jour, probleme: 'date_ambigue', temps: null } }, jourDicte, true).length === 0;
}
const nomZoneDe = (d: DonneesDictee, id: string): string | null => d.bib.zones.get(id) ?? null;

/** La phrase réduite à ce qui parle de planter et de semer ; `avecTus` : et de ce dont aucune ligne ne parle. */
function partieDe({ phrase, lecture, presents }: Pick<ContexteArrachage, 'phrase' | 'lecture' | 'presents'>, enTete: boolean, avecTus: boolean): string {
  const [premier = 'planter', second] = (['planter', 'semer'] as const).filter((g) => lecture.ou(g) !== null).sort((a, b) => (lecture.ou(a) ?? 0) - (lecture.ou(b) ?? 0));
  const autres = avecTus ? new Set([...presents].filter((g) => !MISES_EN_PLACE.has(g))) : presents;
  const une = lecture.partieDe(premier, autres, enTete, avecTus);
  if (avecTus || second === undefined) return une;
  const autre = lecture.partieDe(second, autres, enTete, false);
  return Array.from({ length: phrase.length }, (_, i) => (une[i] === 'ø' ? autre[i] : une[i])).join('');
}

/** Les plantations et les semis d'une réponse, relus dans la phrase ; les autres lignes intactes. */
export function entendrePlantations(contexte: ContexteArrachage, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  const { d, phrase, lecture, jourDicte } = contexte;
  const siennes = lignes.filter(estMiseEnPlace);
  const [premiere] = siennes;
  // Deux mots, aucun geste, aucun nombre : rien à relire.
  if (premiere === undefined || (motsDe(phrase).length < 3 && !/\d/.test(phrase) && lecture.nombreDeGestes() === 0)) return lignes;
  const noms = nomsDe(d);
  // Sa partie avec l'en-tête ; ou sans, si elle dit elle-même son jour et son lieu.
  const teteSimple = enTetePlantation(phrase.slice(0, lecture.finEnTete()), noms);
  const lire = (tus: boolean): { readonly texte: string; readonly lue: PhrasePlantation } | null => {
    for (const enTete of [true, false]) {
      const texte = partieDe(contexte, enTete, tus);
      const lue = enTete || teteSimple ? comprendrePlantation(texte, noms) : null;
      if (lue !== null) return { texte, lue };
    }
    return null;
  };
  // Le geste qu'aucune ligne ne porte ne se tait pas : ses mots restent à relire.
  const entiere = lire(true);
  const { lue: brute, texte } = entiere ?? lire(false) ?? { lue: null, texte: partieDe(contexte, true, true) };
  // Aucun verbe : le geste de l'assistant, et « C'est fait ? ».
  const sansVerbe = premiere.action.type === 'semer' ? ('semer' as const) : ('planter' as const);
  const lue = brute === null ? null : { ...brute, objets: brute.objets.map((o) => ({ ...o, geste: o.geste ?? sansVerbe })) };
  const toutDemander = (): readonly Ligne[] => lignes.map((l) => (estMiseEnPlace(l) ? demander(contexte, l, texte, siennes.length === 1, noms) : l));
  if (lue === null) {
    // T142 : « les 13 rangs à droite en asperges en 2019, le reste en 2022 » garde ses règles, si la phrase ne parle que de pérennes.
    const dites = new Lecture(texte).nomsDits([...new Set(d.bib.especes.map((e) => e.nom))]).map((x) => cleNom(x.nom));
    const perennes = new Set(d.bib.especes.filter((e) => e.perenne === true).map((e) => cleNom(e.nom)));
    // « Les asperches plantées en 2019 » : la culture se choisit, les rangs et l'année l'attendent.
    const aChoisir = (l: Ligne): boolean => l.especeId === null && l.anneeDite !== null && l.aCorriger.some((p) => DE_LA_CULTURE.has(p)) && phrase.includes(String(l.anneeDite));
    return siennes.every((l) => aChoisir(l) || (l.action.plantation !== undefined && dites.includes(cleNom(nomEspece(d, l.especeId) ?? '')))) && dites.every((x) => perennes.has(x)) ? lignes : toutDemander();
  }

  // Un jour dit, sans savoir s'il est à cette mise en place : lequel ? « À arroser demain » ne date pas ce qui est planté.
  const passes = [...new Set(datesDites(phrase).map((x) => dateDictee({ quand: phrase.slice(x.debut, x.fin), decalageJours: null, temps: 'passe', dejaFait: true }, jourDicte as DateCalendaire)).filter((x) => x.probleme !== 'date_future').map((x) => x.date))].filter((x) => x < jourDicte);
  const douteux = lecture.jourDouteux('planter') || lecture.jourDouteux('semer');
  // « En 2025, planté des tomates en E1 et des salades au jardin » : l'année des deux.
  const annee = lue.objets.find((o) => o.annee !== null)?.annee ?? null;
  const designees = lue.objets.map((o) => designer(contexte, texte, douteux ? { ...o, jour: null } : o, siennes, passes, annee));
  const cles = designees.map((x) => JSON.stringify([x.objet.geste, x.especeId, x.varieteId, x.planches?.map((p) => p.id), x.jour.date]));
  // « Repiqué en godets, en plaques » : en pépinière, ou en place ?
  const enGodets = designees.find((x) => !x.perenne && x.objet.geste === 'planter' && x.objet.semis === 'pepiniere');
  if (enGodets !== undefined) return lignes.map((l) => (estMiseEnPlace(l) ? demander(contexte, l, texte, siennes.length === 1 && designees.length === 1, noms, enGodets.objet) : l));
  // Deux fois la même chose : deux plantations, ou une correction ?
  if (new Set(cles).size < cles.length) return toutDemander();

  const prises = apparier(d, siennes, designees);
  const enTrop = siennes.filter((l) => ![...prises.values()].includes(l));
  /** Le même geste rendu deux fois : il est gardé, une fois. */
  const redit = (l: Ligne): boolean => designees.some((x) => x.planches !== null && l.especeId === x.especeId && memes(l.emplacementIds, x.planches.map((p) => p.id)) && ecartsDe(d, l, x, jourDicte).length === 0);
  const ajoutees = enTrop.filter((l) => !redit(l));
  const nom = (l: Ligne): string => [nomEspece(d, l.especeId) ?? l.action.dit.espece ?? 'sans culture', codesDe(d, l.emplacementIds).join(', ')].filter((t) => t !== '').join(', ');
  const suivies = designees.map((x, i) => {
    const l = prises.get(x);
    const modele = l ?? { ...premiere, cle: nouvelleCle(), aCorriger: [] };
    if (x.perenne) {
      if (l !== undefined && memePerenne(d, l, x, jourDicte)) return { l, ligne: l };
      const suivie = suivre(d, { ...modele, precisionDate: 'jour' }, { ...x, objet: { ...x.objet, geste: 'planter', plants: null }, planches: null, manque: null, pourquoi: `${nomEspece(d, x.especeId) ?? ''} : l’assistant a compris autre chose que votre phrase.` }, { relue: entiere === null, auChoix: undefined }, null);
      return { l, ligne: { ...suivie, aCorriger: [...suivie.aCorriger, ...(suivie.aCorriger.some((p) => DU_JOUR.has(p)) || x.objet.jour !== null ? [] : ['date_incomprise' as const])] } };
    }
    const tous = l === undefined ? [] : ecartsDe(d, l, x, jourDicte);
    const rendus = l === undefined ? null : plantsRendus(l.action);
    // « 9 » ou « 90 » : la transcription peut avoir tort, l'assistant aussi.
    const auChoix = l !== undefined && tous.length > 0 && rendus !== null && x.objet.plants !== null && ecartsDe(d, l, x, jourDicte, true).length === 0 ? { phrase: x.objet.plants, assistant: rendus } : undefined;
    const ecarts = auChoix === undefined ? tous : [];
    const annonces = [
      l === undefined ? 'L’assistant avait oublié ce geste.' : null,
      ecarts.length === 0 ? null : `L’assistant avait compris autre chose : ${ecarts.join(' ; ')}. La ligne suit votre phrase, vérifiez-la.`,
      i === designees.length - 1 && ajoutees.length > 0 ? `L’assistant avait ajouté ${ajoutees.map(nom).join(' ; ')} : pas dit, pas gardé.` : null,
      i === designees.length - 1 && enTrop.length > ajoutees.length ? 'L’assistant avait noté deux fois le même geste : gardé une fois.' : null,
    ].filter((t) => t !== null);
    const suivie = suivre(d, modele, x, { relue: entiere === null, auChoix }, annonces.length === 0 ? null : annonces.join(' '));
    // Une année, un jour illisible rendus sans être dits : rien à comparer, le jour se demande.
    const jourIllisible = l !== undefined && x.objet.jour === null && x.jour.probleme === null && l.action.temps !== 'futur' && (l.action.jourRendu ?? l.action.date) === x.jour.date && l.aCorriger.some((p) => DU_JOUR.has(p));
    if (!jourIllisible) return { l, ligne: suivie };
    return { l, ligne: { ...suivie, aCorriger: [...suivie.aCorriger, 'date_ambigue' as const], action: { ...suivie.action, datesPossibles: [jourDicte] } } };
  });
  const derniere = siennes.at(-1);
  return lignes.flatMap((l) => [...suivies.filter((x) => x.l === l).map((x) => x.ligne), ...(estMiseEnPlace(l) ? [] : [l]), ...(l === derniere ? suivies.filter((x) => x.l === undefined).map((x) => x.ligne) : [])]);
}

/** Coche les mots d'une plantation comprise : tous. */
export function cocherPlantations(lecture: Lecture, presents: ContexteArrachage['presents'], phrase: string, lignes: readonly Ligne[]): void {
  if (!lignes.some((l) => l.miseEnPlace?.comprise === true)) return;
  // Un geste oublié garde ses mots à relire.
  for (const m of new Lecture(partieDe({ phrase, lecture, presents }, true, false)).mots) if (!/^ø+$/.test(m.mot)) lecture.etendue(m.debut, m.fin);
}
