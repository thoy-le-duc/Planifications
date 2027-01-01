/**
 * T183b — une récolte de série ne s'écrit que d'après la phrase. La grammaire du cœur (`comprendreRecolte`) comprend
 * chaque mot, et le code trouve ce qu'elle désigne parmi ce qui est en place :
 *  - tout est compris, et l'assistant dit pareil : un tap ;
 *  - tout est compris, et l'assistant dit autre chose : la ligne suit la phrase, l'écart est annoncé, « Valider » confirme ;
 *  - un mot n'est pas compris, ou deux cultures sont possibles : rien n'est coché, on choisit ce qui est récolté.
 * Une pérenne dans la phrase : la règle de T182 (`entendreRecoltes`) juge seule. Pur.
 */
import type { DateCalendaire, UniteRecolte } from '@planif/core';
import { cleNom, comprendreRecolte, dateDeLaPhrase, datesDites, enTeteRecolte, estQualifiee, Lecture, MOT_NOMBRE, motsDe, nomDeSalade, nomsNonRepris, numeroPlanche, peutEtreSalade, planchesDansPhrase, plate, qualificatifsLibres, recoltesDites, repartir, SALADES, zonesEntendues, type ActionProposee, type NomsRecolte, type ObjetRecolte, type PhraseRecolte, type ProblemeDictee } from '@planif/core/dictee';
import { quantiteAvecUnite, type CultureRecoltee } from '../aujourdhui/calculs.ts';
import type { Ligne } from './analyse.ts';
import type { ContexteArrachage } from './arrachage.ts';
import type { DonneesDictee } from './lecture.ts';
import { DU_LIEU, entendreRecoltes, especePerenne, memeEspece, recoltables, type Recoltable, type RecolteLigne } from './recolte.ts';
import { codesDe, dansLaZone } from './traitement.ts';

const DE_LA_CULTURE: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['culture_manquante', 'espece_inconnue', 'variete_inconnue']);
export const DU_JOUR: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>(['date_ambigue', 'date_passee', 'date_future', 'date_incomprise', 'date_discordante']);
const REPONDUS: ReadonlySet<ProblemeDictee> = new Set<ProblemeDictee>([...DU_LIEU, ...DE_LA_CULTURE, 'quantite_manquante']);

const nomEspece = (d: DonneesDictee, id: string | null): string | undefined => d.bib.especes.find((e) => e.id === id)?.nom;
const nomVariete = (d: DonneesDictee, id: string | null): string | undefined => d.bib.varietes.find((v) => v.id === id)?.nom;
export const memes = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Les planches qu'un code nomme seul : « T2-P07 ». « P1 » est le numéro 1, dans la zone dite. */
export function planchesParCode(d: DonneesDictee): NonNullable<NomsRecolte['planches']> {
  const codes = new Map<string, number>();
  for (const p of d.plantables.planches) codes.set(p.code, (codes.get(p.code) ?? 0) + 1);
  return d.plantables.planches.flatMap((p) => {
    const numero = numeroPlanche(p.code);
    return numero === null || /^p?0*\d+$/i.test(p.code) || (codes.get(p.code) ?? 0) > 1 ? [] : [{ code: p.code, numero, zone: p.nomZone }];
  });
}

function nomsDe(d: DonneesDictee): NomsRecolte {
  const enPlace: readonly CultureRecoltee[] = [...[...d.enPlace.values()].flat().map((c) => c.culture), ...[...(d.perennes?.values() ?? [])].flat()];
  // Une variété que rien ne porte n'est pas comprise. Une culture en place sans variété notée peut être celle-là.
  // Des milliers de cultures et de planches : tout se lit une seule fois.
  const varietes = new Set(enPlace.map((c) => c.varieteId));
  const sansVariete = new Set(enPlace.flatMap((c) => (c.varieteId === null ? [c.especeId] : [])));
  const portee = (v: { readonly id: string; readonly especeId: string }): boolean => varietes.has(v.id) || sansVariete.has(v.especeId);
  // « Haricot vert », dans la bibliothèque seulement : c'est le haricot de la ferme.
  const portes = [...new Set([...enPlace.flatMap((c) => [c.espece, c.variete ?? '']), ...d.bib.zones.values()])];
  const qualificatifs = qualificatifsLibres(portes);
  const libre = (nom: string): boolean => estQualifiee(nom) && motsDe(nom).slice(1).every((m) => qualificatifs.has(m));
  return { planches: planchesParCode(d), qualificatifs, zones: [...d.bib.zones.values()], especes: [...new Set([...d.bib.especes.map((e) => e.nom).filter((nom) => !libre(nom)), ...SALADES])], varietes: d.bib.varietes.filter(portee).map((v) => ({ nom: v.nom, espece: nomEspece(d, v.especeId) ?? '' })) };
}

// ── Ce que la phrase désigne ─────────────────────────────────────────────────────────────────

/** Une récolte de la phrase, et les cultures en place qu'elle peut désigner, chacune avec ses planches dites. */
interface Designee {
  readonly objet: ObjetRecolte;
  readonly date: string;
  /** Le jour est sûr ; sinon il se demande, parmi `possibles`. */
  readonly possibles: readonly string[] | null;
  readonly especeId: string | null;
  readonly varieteId: string | null;
  readonly trouvees: readonly Recoltable[];
  /** Cette culture n'est en place nulle part. */
  readonly nullePart: boolean;
  /** Le mot de la phrase, quand la culture porte un autre nom (« laitue » pour Salade), et ce qui s'en dit. */
  readonly dite: string | null;
  readonly note: string | null;
  /** « Salade », et plusieurs peuvent l'être : même seule à l'endroit dit, elle se choisit. */
  readonly aDemander: boolean;
  /** Rien de tel à l'endroit dit : ce que la fiche en dit, et où est cette culture. */
  readonly pourquoi: string;
}

/** Une plantation est, ou a été, sur cette planche. */
const surPlantation = (d: DonneesDictee, id: string): boolean => (d.bib.occupationsPar.get(id) ?? []).some((o) => o.occupation.occupant.sorte === 'plantation');

/** Toutes les séries de cette culture, ce jour-là ; null : elle est aussi plantée pour des années, T182 juge. */
function enPlace(d: DonneesDictee, modele: Ligne, especeId: string | null, varieteId: string | null, aujourdhui: string): readonly Recoltable[] | null {
  const ids = [...d.enPlace.keys()];
  const r = recoltables(d, { ...modele, especeId, varieteId, emplacementIds: ids, recolte: { ...NEUVE, lieu: 'planches' } }, aujourdhui);
  const nom = nomEspece(d, especeId) ?? '';
  const perenne = especeId !== null && (especePerenne(d, especeId) || [...(d.perennes?.values() ?? [])].some((cs) => cs.some((c) => memeEspece(c, especeId, nom))));
  return perenne ? null : r.series;
}

interface SaladeDite {
  /** Celle qui est prise ; null : plusieurs, à demander parmi `sortes`. */
  readonly nom: string | null;
  readonly sortes: ReadonlySet<string>;
}
/**
 * « Salade » se dit de tout ce qui en est une : laitue, scarole, chicorée, roquette, ou une autre Astéracée. Une seule en
 * place dans toute la ferme : elle ; plusieurs, ou une qui n'en porte pas le nom : demander. « Laitue », « batavia » : celle
 * de ce nom, sinon la seule salade. null : une autre culture, ou aucune en place.
 */
function saladeEnPlace(d: DonneesDictee, modele: Ligne, o: ObjetRecolte, aujourdhui: string): SaladeDite | null {
  if (o.espece === null || o.variete !== null || !SALADES.map(cleNom).includes(cleNom(o.espece))) return null;
  const famille = (especeId: string): string => d.bib.familles.get(d.bib.especes.find((e) => e.id === especeId)?.familleId ?? '')?.nom ?? '';
  const la = [...new Set((enPlace(d, modele, null, null, aujourdhui) ?? []).filter((c) => peutEtreSalade(c.culture.espece, famille(c.culture.especeId))).map((c) => c.culture.espece))];
  const sortes = new Set(la.map(cleNom));
  if (cleNom(o.espece) !== cleNom('Salade')) {
    // « Laitue », et la ferme a Laitue et Laitue pommée : laquelle ?
    const mot = cleNom(o.espece);
    const siennes = la.filter((nom) => cleNom(nom).includes(mot));
    if (siennes.length === 1) return { nom: siennes[0] ?? null, sortes };
  }
  const [seule, ...autres] = la;
  if (seule === undefined) return null;
  // « Laitue » n'est ni la roquette, ni la scarole.
  const convient = cleNom(o.espece) === cleNom('Salade') ? nomDeSalade(seule) : SALADES.some((x) => cleNom(seule).includes(cleNom(x)));
  return { nom: autres.length === 0 && convient ? seule : null, sortes };
}

function designer(contexte: ContexteArrachage, texte: string, dit: ObjetRecolte, jours: { readonly dits: number; readonly doute: readonly string[] | null }, modele: Ligne): Designee | null {
  const { d, aujourdhui, jourDicte, ici } = contexte;
  let o = dit;
  // « Récolté » est au passé : « lundi » est le dernier.
  const lu = o.jour === null ? null : dateDeLaPhrase(`j’ai ${texte.slice(o.jour.debut, o.jour.fin)}`, jourDicte as DateCalendaire);
  const date = lu === null || lu.date > jourDicte ? jourDicte : lu.date;
  const dites = (): readonly string[] => [...new Set([jourDicte, ...datesDites(texte).flatMap((x) => dateDeLaPhrase(`j’ai ${texte.slice(x.debut, x.fin)}`, jourDicte as DateCalendaire).date)])].filter((x) => x <= jourDicte);
  const possibles = lu === null ? (jours.dits > 0 ? dites() : jours.doute) : lu.probleme === null ? jours.doute : lu.possibles.filter((x) => x <= jourDicte);

  const salade = saladeEnPlace(d, { ...modele, date }, o, aujourdhui);
  // Plusieurs sortes de salades dans la ferme : laquelle ?
  const plusieurs = salade?.nom === null ? salade.sortes : null;
  if (plusieurs !== null) o = { ...o, espece: null };
  const dite = o.espece;
  if (salade?.nom != null) o = { ...o, espece: salade.nom };
  const note = dite !== null && o.espece !== null && cleNom(dite) !== cleNom(o.espece) ? `${dite} : notée sur ${o.espece}.` : null;
  const especes = o.espece === null ? [null] : d.bib.especes.filter((e) => cleNom(e.nom) === cleNom(o.espece ?? '')).map((e) => e.id);
  const varietes = o.variete === null ? [null] : d.bib.varietes.filter((v) => v.nom === o.variete && especes.some((e) => e === v.especeId)).map((v) => v.id);
  const [espece = null] = especes;
  const parVariete = varietes.map((v) => ({ v, r: enPlace(d, { ...modele, date }, espece, v, aujourdhui) }));
  if (parVariete.some((x) => x.r === null)) return null;
  const lues = [...new Map(parVariete.flatMap((x) => (x.r ?? []).map((c) => [c.culture.cibleId, { ...c, v: x.v }] as const))).values()];
  const toutes = plusieurs === null ? lues : lues.filter((c) => plusieurs.has(cleNom(c.culture.espece)));

  const zones = [...d.bib.zones].flatMap(([id, nom]) => (nom === o.zone ? [id] : []));
  const plancheIci = d.plantables.planches.some((p) => p.id === ici);
  const portees = new Set(toutes.flatMap((x) => x.emplacements.map((e) => e.id as string)));
  const la = d.plantables.planches.filter((p) => portees.has(p.id) && (o.zone !== null ? zones.some((z) => dansLaZone(d, p.zoneId, z)) : ici === null || (plancheIci ? p.id === ici : dansLaZone(d, p.zoneId, ici))));
  if (o.espece === null && d.plantables.planches.some((p) => (o.zone === null ? p.id === ici || p.zoneId === ici : zones.some((z) => dansLaZone(d, p.zoneId, z))) && surPlantation(d, p.id))) return null;
  const nom = o.espece ?? dite ?? 'Culture';
  const garder = (ids: ReadonlySet<string>): readonly Recoltable[] => toutes.map(({ culture, emplacements }) => ({ culture, emplacements: emplacements.filter((e) => ids.has(e.id)) })).filter((x) => x.emplacements.length > 0);
  const base = { objet: o, date, possibles, especeId: o.espece === null ? null : (toutes[0]?.culture.especeId ?? espece), varieteId: toutes[0]?.v ?? varietes[0] ?? null, nullePart: o.espece !== null && toutes.length === 0, dite, note, aDemander: plusieurs !== null };
  const rien = (pourquoi: string): Designee => ({ ...base, trouvees: [], pourquoi });
  const trouver = (ids: ReadonlySet<string>): Designee => {
    const trouvees = garder(ids);
    return { ...base, trouvees, pourquoi: trouvees.length > 1 ? `${o.espece === null && plusieurs === null ? 'Plusieurs cultures' : `${nom} : plusieurs cultures`} en place là.` : plusieurs === null ? '' : `${nom} : laquelle ?` };
  };
  // Aucune culture, aucun lieu : tout est possible.
  if (plusieurs === null && o.espece === null && o.zone === null && ici === null) return rien('La culture n’est pas dite.');
  if (la.length === 0) return rien(o.espece === null ? 'Rien en place là.' : `${nom} : rien en place là.`);
  if (o.cote !== null) {
    const [zoneId, ...autres] = new Set(la.map((p) => p.zoneId));
    if (zoneId === undefined || autres.length > 0) return rien(`${nom} : à plusieurs endroits.`);
    const [partie] = repartir([{ zoneId, groupe: { sorte: 'cote', ...o.cote }, sorte: 'recolter', porteuses: la.map((p) => p.id) }], d.plantables.planches);
    return partie?.probleme !== null ? rien('Le côté ne se compte pas ici.') : trouver(new Set(partie.emplacementIds));
  }
  if (o.compte !== null && o.compte !== la.length) return rien(`${nom} : ${String(la.length)} en place, pas ${String(o.compte)}.`);
  if (o.numeros === null) return trouver(new Set(la.map((p) => p.id)));
  const parNumero = o.numeros.map((n) => ({ n, siennes: la.filter((p) => numeroPlanche(p.code) === n) }));
  const absentes = parNumero.filter((x) => x.siennes.length === 0).map((x) => x.n);
  if (absentes.length > 0) return rien(`${nom} : pas en place au numéro ${absentes.join(', ')}.`);
  // « Tomates planche 1 » : une seule zone a des tomates sur une planche 1.
  if (parNumero.some((x) => x.siennes.length > 1)) return rien(`${nom} : plusieurs planches portent ce numéro.`);
  return trouver(new Set(parNumero.flatMap((x) => x.siennes.map((p) => p.id))));
}

// ── Ce que l'assistant avait compris d'autre ─────────────────────────────────────────────────

export const enClair = (date: string, jour: string): string => (date === jour ? 'aujourd’hui' : date.slice(0, 4) === jour.slice(0, 4) ? `le ${date.slice(8)}/${date.slice(5, 7)}` : `le ${date.slice(8)}/${date.slice(5, 7)}/${date.slice(0, 4)}`);
const quantiteDite = (q: number | null, u: UniteRecolte | null): string => (q === null ? 'pas de quantité' : u === null ? `${String(q).replace('.', ',')} sans unité` : quantiteAvecUnite(q, u));

interface Lieu {
  readonly ids: readonly string[];
  readonly zone: string | null;
}
/** Les planches rendues ; une zone entière désigne ce que la culture y occupe. */
const lieuRendu = (l: Ligne, siennes: ReadonlySet<string>): Lieu => ({ ids: l.action.planchesNommees === true || l.action.groupe !== undefined ? l.emplacementIds : l.emplacementIds.filter((id) => siennes.has(id)), zone: l.action.dit.zone });

/** Ce que l'assistant avait rendu et que la phrase ne dit pas ; [] : il a dit pareil. */
function ecartsDe(d: DonneesDictee, l: Ligne, x: Designee, unite: UniteRecolte | null, jourDicte: string, sansQuantite = false): readonly string[] {
  const { action } = l;
  const [seule] = x.trouvees;
  const ids: readonly string[] = seule?.emplacements.map((e) => e.id) ?? [];
  const nommees = action.numerosRendus ?? [];
  const rendu: string[] = [];
  const espece = nomEspece(d, l.especeId) ?? action.dit.espece ?? undefined;
  // « 3 kilos à la serre 1 » : la culture n'est pas dite, celle qui y pousse est prise.
  const voulue = x.objet.espece ?? (espece === undefined || x.trouvees.length !== 1 ? undefined : seule?.culture.espece);
  // « Laitue » pour Salade, « tomate cerise » pour Tomate : la même.
  const pareilles = [voulue, x.dite, x.objet.qualificatif === null ? null : `${x.objet.espece ?? ''} ${x.objet.qualificatif}`].flatMap((n) => (n == null ? [] : [cleNom(n)]));
  if (voulue !== undefined && (espece === undefined || !pareilles.includes(cleNom(espece)))) rendu.push(espece ?? 'pas de culture');
  const variete = nomVariete(d, l.varieteId) ?? action.dit.variete ?? undefined;
  if (x.objet.variete === null ? variete !== undefined && !(x.objet.qualificatif !== null && cleNom(variete) === cleNom(x.objet.qualificatif)) : variete === undefined || cleNom(variete) !== cleNom(x.objet.variete)) rendu.push(variete ?? 'pas de variété');
  const lieu = lieuRendu(l, new Set(x.trouvees.flatMap((c) => c.culture.emplacements.map((e) => e.id as string))));
  if (ids.length > 0 && x.trouvees.length === 1) {
    if (lieu.ids.length > 0 ? !memes(lieu.ids, ids) : l.emplacementIds.length > 0) rendu.push(codesDe(d, lieu.ids.length > 0 ? lieu.ids : l.emplacementIds).join(', '));
    else if (l.emplacementIds.length === 0 && lieu.zone !== null && !d.plantables.planches.some((p) => ids.includes(p.id) && [...d.bib.zones].some(([z, nom]) => cleNom(nom) === cleNom(lieu.zone ?? '') && dansLaZone(d, p.zoneId, z)))) rendu.push(lieu.zone);
    else if (l.emplacementIds.length === 0 && lieu.zone === null && action.problemes.every((p) => p === 'emplacement_manquant' || !DU_LIEU.has(p)) && (x.objet.zone !== null || x.objet.numeros !== null)) rendu.push('pas de lieu');
    else if (l.emplacementIds.length === 0 && nommees.length > 0 && !memes([...new Set(nommees.map((n) => String(numeroPlanche(n) ?? n)))], [...new Set((x.objet.numeros ?? []).map(String))])) rendu.push(`planche ${nommees.join(', ')}`);
  }
  if ((!sansQuantite && action.quantite !== x.objet.quantite) || (x.objet.unite === null ? action.unite !== null && action.unite !== unite : action.unite !== x.objet.unite)) rendu.push(quantiteDite(action.quantite, action.unite));
  const jourRendu = action.jourRendu ?? action.date;
  if (x.possibles === null && jourRendu !== x.date) rendu.push(enClair(jourRendu, jourDicte));
  if (action.temps === 'futur') rendu.push('à venir');
  return rendu;
}

// ── Les lignes ───────────────────────────────────────────────────────────────────────────────

const NEUVE: RecolteLigne = { lieu: 'planches', uniteADire: false, pasDit: [], relue: false, cultureJetee: false, texte: '' };
export const sansCle = (a: ActionProposee, ...cles: readonly string[]): ActionProposee => Object.fromEntries(Object.entries(a).filter(([k]) => !cles.includes(k))) as unknown as ActionProposee;
const toutesLesPlanches = (d: DonneesDictee): readonly string[] => [...d.enPlace.keys()];

/** Une ligne qui suit la phrase. Une seule culture possible : elle est prise ; sinon elle se choisit, rien n'est coché. */
function suivre(d: DonneesDictee, l: Ligne, x: Designee, { incertain, relue, auChoix }: { readonly incertain: boolean; readonly relue: boolean; readonly auChoix: RecolteLigne['auChoix'] }, annonce: string | null): Ligne {
  const { objet: o, trouvees } = x;
  const [seule, ...autres] = trouvees;
  const sure = seule !== undefined && autres.length === 0 && !x.aDemander;
  const culture = sure ? seule.culture : undefined;
  const ids = sure ? d.plantables.planches.filter((p) => seule.emplacements.some((e) => e.id === p.id)).map((p) => p.id) : [];
  // « 30 salades » : en pièces, si elles se comptent ainsi.
  const uniteLue = uniteDe(o, x);
  const problemes: readonly ProblemeDictee[] = [
    ...l.aCorriger.filter((p) => !REPONDUS.has(p) && !DU_JOUR.has(p)),
    ...(o.quantite === null ? (['quantite_manquante'] as const) : []),
    ...(x.possibles === null ? [] : (['date_ambigue'] as const)),
  ];
  const quoi = { especeId: culture?.especeId ?? x.especeId, varieteId: x.varieteId, emplacementIds: ids, quantite: o.quantite, unite: uniteLue, date: x.date };
  const zone = o.zone;
  // Rien de cette culture nulle part : la planche se demande, comme avant.
  const nullePart = !sure && trouvees.length === 0 && x.nullePart && o.zone === null && o.numeros === null;
  return {
    ...l,
    ...quoi,
    ...(auChoix === undefined ? {} : { quantite: null }),
    groupe: null,
    planchesEnCause: [],
    anneeDite: null,
    cible: null,
    aCorriger: nullePart ? [...problemes, 'emplacement_manquant'] : problemes,
    recolte: {
      ...NEUVE,
      lieu: nullePart ? 'planches' : sure ? (o.numeros === null && o.cote === null ? 'zone' : 'planches') : 'a_choisir',
      uniteADire: o.quantite !== null && uniteLue === null,
      cultureDAbord: !sure && trouvees.length === 0 && x.especeId === null,
      parmi: sure ? [] : trouvees.length > 0 ? trouvees.flatMap((c) => c.emplacements.map((e) => e.id)) : toutesLesPlanches(d),
      comprise: true,
      relue,
      ...(auChoix === undefined ? {} : { auChoix }),
      ...(sure && x.note !== null ? { note: x.note } : {}),
      annonce: [annonce, sure || x.pourquoi === '' ? null : `${x.pourquoi} Choisissez ce qui est récolté.`].filter((t) => t !== null).join(' '),
    },
    action: {
      ...sansCle(l.action, 'groupe', 'planchesNommees', 'nombreDit', 'planchesEnCause', 'annee', 'datesPossibles', 'jourRendu'),
      ...quoi,
      dit: { ...l.action.dit, espece: o.espece, variete: o.variete, zone },
      temps: incertain ? null : 'passe',
      problemes,
      ...(sure && o.numeros !== null ? { planchesNommees: true as const } : {}),
      ...(x.possibles === null ? {} : { datesPossibles: x.possibles }),
    },
  };
}
const uniteDe = (o: ObjetRecolte, x: Designee): UniteRecolte | null => (o.unite !== null || o.quantite === null ? o.unite : x.trouvees.length > 0 && x.trouvees.every((c) => c.culture.unite === 'piece') ? 'piece' : null);

/** Un nombre, ou une part (« quart », « douzaine »), qui n'est ni une quantité, ni une planche, ni un jour, ni un nom de lieu. */
function autreNombre(d: DonneesDictee, texte: string, quantites: readonly { readonly debut: number; readonly fin: number }[]): boolean {
  const zones = [...d.bib.zones.values()];
  const colles = motsDe(texte).join('');
  const codes = d.plantables.planches.map((p) => p.code).filter((c) => colles.includes(motsDe(c).join('')));
  const connus = [...quantites, ...planchesDansPhrase(texte, zones), ...dateDeLaPhrase(texte, '2026-01-01' as DateCalendaire).dits, ...new Lecture(texte).nomsDits([...zones, ...codes])];
  return new Lecture(texte).mots.some((m) => !/^une?$/.test(m.mot) && new RegExp(`^(?:\\d+|${MOT_NOMBRE}|quarts?|tiers|moitie|demie?s?|(?:diz|douz|quinz|vingt|trent|quarant|cinquant|soixant|cent)aines?)$`).test(m.mot) && !connus.some((c) => m.debut >= c.debut && m.fin <= c.fin));
}

/** Un endroit dont on n'a pas tout compris. */
const LIEU_PAS_COMPRIS = /(?<!\p{L})(?:planches?|rangs?|gouttieres?|sauf|droite?|gauche|moitie)(?!\p{L})/u;
/** Une négation, un « si », un futur : fait, ou pas ? */
export const PAS_AFFIRME = /(?<!\p{L})(?:n'|(?:ne|pas|jamais|rien|aucune?|si|va|vais|vont|allons|faut|faudra|doit|dois|veut|voulait|commande|commandes)(?!\p{L}))/u;

/** Un mot pas compris : la fiche garde la culture et la quantité si la phrase les dit, rien de coché. */
function demander(d: DonneesDictee, l: Ligne, texte: string, combien: number, jourDicte: string): Ligne {
  const seule = combien === 1;
  const lesDites = new Lecture(texte);
  const especes = new Set(lesDites.nomsDits([...new Set(d.bib.especes.map((e) => e.nom))]).map((x) => cleNom(x.nom)));
  const dite = (id: string | null): boolean => especes.has(cleNom(nomEspece(d, id) ?? '')) || d.bib.varietes.some((v) => v.id === l.varieteId && v.especeId === id && lesDites.nomsDits([v.nom]).length > 0);
  const culture = dite(l.especeId) && !(seule && especes.size > 1) ? l.especeId : seule && especes.size === 1 ? (d.bib.especes.find((e) => especes.has(cleNom(e.nom)))?.id ?? null) : null;
  const variete = culture === l.especeId && l.varieteId !== null && lesDites.nomsDits([nomVariete(d, l.varieteId) ?? '']).length > 0 ? l.varieteId : null;
  const quantites = recoltesDites(texte).filter((q) => q.valeur !== null);
  const rendue = quantites.find((q) => q.valeur === l.quantite && (q.unite === l.unite || q.unite === null));
  // « 5 à 6 kilos », « 12 euh 15 kilos » : un autre nombre à côté, la quantité se tape.
  // « 12 kilos de tomates et de haricots » : à chacune, ou au total ?
  const partagee = quantites.length < especes.size || quantites.length < combien;
  const quantite = partagee || autreNombre(d, texte, quantites) ? undefined : (rendue ?? (seule && quantites.length === 1 ? quantites[0] : undefined));
  // « Sur la dernière planche », « sauf la 2 » : toute la culture ne se propose pas, les planches se cochent.
  const lieuDit = culture !== null && LIEU_PAS_COMPRIS.test(plate(texte));
  // « Lundi et mardi » : lequel ?
  const jours = [...new Set(datesDites(texte).map((x) => dateDeLaPhrase(`j’ai ${texte.slice(x.debut, x.fin)}`, jourDicte as DateCalendaire).date))].filter((x) => x <= jourDicte);
  const deuxJours = seule && jours.length > 1 && !l.aCorriger.some((p) => DU_JOUR.has(p));
  const problemes: readonly ProblemeDictee[] = [...l.aCorriger.filter((p) => !REPONDUS.has(p)), ...(quantite === undefined ? (['quantite_manquante'] as const) : []), ...(deuxJours ? (['date_ambigue'] as const) : []), ...(lieuDit ? (['emplacement_manquant'] as const) : [])];
  const quoi = { especeId: culture, varieteId: variete, emplacementIds: [], quantite: quantite?.valeur ?? null, unite: quantite?.unite ?? null };
  const extrait = texte.replace(/[\s,;.’']*ø+[\s,;.’']*/gu, ' ').trim().replace(/^(?:et|puis|ensuite) /u, '');
  return {
    ...l,
    ...quoi,
    groupe: null,
    planchesEnCause: [],
    cible: null,
    aCorriger: problemes,
    recolte: { ...NEUVE, lieu: lieuDit ? 'planches' : 'a_choisir', uniteADire: quantite?.unite === null, relue: true, texte, cultureDAbord: true, parmi: toutesLesPlanches(d), annonce: `« ${extrait} » : pas tout compris. Si c’est une récolte, choisissez ${lieuDit ? 'les planches' : 'la culture'} ; sinon, retirez la ligne.` },
    action: { ...sansCle(l.action, 'groupe', 'planchesNommees', 'nombreDit', 'planchesEnCause'), ...quoi, dit: { ...l.action.dit, zone: null, ...(culture === null ? { espece: null } : {}), ...(variete === null ? { variete: null } : {}) }, problemes, ...(deuxJours ? { datesPossibles: jours } : {}), ...(PAS_AFFIRME.test(plate(texte)) && l.action.temps !== 'futur' ? { temps: null } : {}) },
  };
}

/** Une récolte sans culture ni lieu, à côté d'un autre geste : la seule culture et le seul lieu de la phrase. null : rien de tel, ou plusieurs. */
function ditAvant(d: DonneesDictee, phrase: string, noms: NomsRecolte, o: ObjetRecolte): ObjetRecolte | null {
  if (o.espece !== null || o.zone !== null || o.numeros !== null || o.cote !== null || o.compte !== null) return null;
  const nomsZones = [...d.bib.zones.values()];
  const cultures = new Map(new Lecture(phrase).nomsDits([...noms.especes, ...noms.varietes.map((v) => v.nom)]).map((x) => [cleNom(x.nom), x.nom]));
  const [espece, ...autres] = cultures.values();
  const [zone, ...ailleurs] = zonesEntendues(phrase, nomsZones);
  const planches = planchesDansPhrase(phrase, nomsZones);
  if (espece === undefined || autres.length + ailleurs.length > 0 || !noms.especes.includes(espece) || planches.some((p) => p.exclue === true)) return null;
  return { ...o, espece, zone: zone ?? null, numeros: planches.length === 0 ? null : [...new Set(planches.map((p) => p.numero))] };
}

/** Chaque ligne à la récolte qui lui ressemble le plus : sa culture, puis sa quantité, son lieu, son jour. */
function apparier(d: DonneesDictee, lignes: readonly Ligne[], designees: readonly Designee[]): ReadonlyMap<Designee, Ligne> {
  const paires = designees.flatMap((x, i) => lignes.map((l, j) => {
    const espece = nomEspece(d, l.especeId) ?? l.action.dit.espece;
    const ids = x.trouvees[0]?.emplacements.map((e) => e.id) ?? [];
    const points = (espece != null && x.objet.espece !== null && cleNom(espece) === cleNom(x.objet.espece) ? 8 : 0) + (l.action.quantite === x.objet.quantite ? 4 : 0) + (ids.length > 0 && ids.every((id) => l.emplacementIds.includes(id)) ? 2 : 0) + ((l.action.jourRendu ?? l.date) === x.date ? 1 : 0);
    return { x, l, points, ordre: Math.abs(i - j) };
  })).sort((a, b) => b.points - a.points || a.ordre - b.ordre);
  const prises = new Map<Designee, Ligne>();
  for (const { x, l } of paires) if (!prises.has(x) && ![...prises.values()].includes(l)) prises.set(x, l);
  return prises;
}

/** Les récoltes d'une réponse, relues dans la phrase ; les autres lignes intactes. */
export function entendreToutes(contexte: ContexteArrachage, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] {
  const suivies = suivreRecoltes(contexte, lignes, nouvelleCle);
  if (suivies !== null) return suivies;
  const { d, phrase, lecture, presents, aujourdhui, jourDicte, ici } = contexte;
  const partie = lecture.partieDe('recolter', presents);
  const entendues = entendreRecoltes(d, phrase, partie, lignes, aujourdhui, ici);
  // Une pérenne dite ou possible, et rien relu : la réponse ne vaut pas preuve.
  return entendues.map((l) => (l.recolte === null || l.recolte.relue ? l : demander(d, l, partie, entendues.length, jourDicte)));
}

/** null : une pérenne est en jeu, la règle de T182 juge. */
function suivreRecoltes(contexte: ContexteArrachage, lignes: readonly Ligne[], nouvelleCle: () => number): readonly Ligne[] | null {
  const { d, phrase, lecture, presents, jourDicte } = contexte;
  const siennes = lignes.filter((l) => l.recolte !== null);
  const [premiere] = siennes;
  if (premiere === undefined || d.perennes === null) return lignes;
  const noms = nomsDe(d);
  // Sa partie avec l'en-tête ; ou sans, si elle dit elle-même son jour et son lieu.
  const teteSimple = enTeteRecolte(phrase.slice(0, lecture.finEnTete()), noms);
  const lire = (tus: boolean): { readonly texte: string; readonly lue: PhraseRecolte } | null => {
    for (const enTete of [true, false]) {
      const texte = lecture.partieDe('recolter', presents, enTete, tus);
      const lue = enTete || teteSimple ? comprendreRecolte(texte, noms) : null;
      if (lue !== null) return { texte, lue };
    }
    return null;
  };
  // Le geste qu'aucune ligne ne porte (« …, traité au Success 4 ») ne se tait pas : ses mots restent à relire.
  const entiere = lire(true);
  const { lue, texte } = entiere ?? lire(false) ?? { lue: null, texte: lecture.partieDe('recolter', presents, true, true) };
  const perennes = [...new Set([...d.perennes.values()].flat().flatMap((c) => [c.espece, ...(c.variete === null ? [] : [c.variete])]))];
  const enJeu = nomsNonRepris(phrase, [], perennes).length > 0 || siennes.some((l) => especePerenne(d, l.especeId) || l.emplacementIds.some((id) => surPlantation(d, id)));

  if (lue === null) {
    return enJeu ? null : lignes.map((l) => (l.recolte === null ? l : demander(d, l, texte, siennes.length, jourDicte)));
  }

  // Un jour dit pour un autre geste, et aucun pour la récolte : lequel ? Entre deux gestes, on ne sait pas duquel il est.
  const ailleurs = [...new Set(datesDites(phrase).map((x) => dateDeLaPhrase(`j’ai ${phrase.slice(x.debut, x.fin)}`, jourDicte as DateCalendaire).date))].filter((x) => x < jourDicte);
  const doute = (lue.jours === 0 && ailleurs.length > 0) || lecture.jourDouteux('recolter') ? [jourDicte, ...ailleurs] : null;
  // « Traité les tomates de E1…, puis récolté 5 kg » : la culture vient d'être dite. Gardée si l'assistant l'a compris pareil.
  const [seul] = lue.objets;
  const redit = seul !== undefined && lue.objets.length === 1 && siennes.length === 1 && contexte.ici === null ? ditAvant(d, phrase, noms, seul) : null;
  const objets = redit === null ? lue.objets : [redit];
  const designees = objets.map((o) => designer(contexte, texte, o, { dits: lue.jours, doute }, premiere));
  if (designees.includes(null)) return null;
  const sures = designees.flatMap((x) => x ?? []);
  if (enJeu && sures.some((x) => x.nullePart)) return null;
  if (redit !== null && sures.some((x) => x.trouvees.length !== 1 || ecartsDe(d, premiere, x, uniteDe(x.objet, x), jourDicte).length > 0)) return lignes.map((l) => (l === premiere ? demander(d, l, texte, siennes.length, jourDicte) : l));
  const cles = sures.map((x) => JSON.stringify([x.date, x.trouvees.map((c) => [c.culture.cibleId, c.emplacements.map((e) => e.id)]), x.objet.espece]));
  // « 3 kilos de tomates, 5 kilos de tomates » : deux récoltes, ou une correction ?
  if (new Set(cles).size < cles.length) return lignes.map((l) => (l.recolte === null ? l : demander(d, l, texte, siennes.length, jourDicte)));

  const prises = apparier(d, siennes, sures);
  const enTrop = siennes.filter((l) => ![...prises.values()].includes(l));
  const nom = (l: Ligne): string => [nomEspece(d, l.especeId) ?? l.action.dit.espece ?? 'sans culture', quantiteDite(l.action.quantite, l.action.unite)].join(', ');
  const suivies = sures.map((x, i) => {
    const l = prises.get(x);
    const unite = uniteDe(x.objet, x);
    const tous = l === undefined ? [] : ecartsDe(d, l, x, unite, jourDicte);
    // « 9 » ou « 90 » : la transcription peut avoir tort, l'assistant aussi.
    const auChoix = l !== undefined && tous.length > 0 && l.action.quantite !== null && x.objet.quantite !== null && ecartsDe(d, l, x, unite, jourDicte, true).length === 0 ? { phrase: x.objet.quantite, assistant: l.action.quantite } : undefined;
    const ecarts = auChoix === undefined ? tous : [];
    const annonces = [
      l === undefined ? 'L’assistant avait oublié cette récolte.' : null,
      ecarts.length === 0 ? null : `L’assistant avait compris autre chose : ${ecarts.join(' ; ')}. La ligne suit votre phrase, vérifiez-la.`,
      i === sures.length - 1 && enTrop.length > 0 ? `L’assistant avait ajouté ${enTrop.map(nom).join(' ; ')} : pas dit, pas gardé.` : null,
    ].filter((t) => t !== null);
    return { l, ligne: suivre(d, l ?? { ...premiere, cle: nouvelleCle() }, x, { incertain: lue.incertain, relue: entiere === null, auChoix }, annonces.length === 0 ? null : annonces.join(' ')) };
  });
  const derniere = siennes.at(-1);
  return lignes.flatMap((l) => [...suivies.filter((x) => x.l === l).map((x) => x.ligne), ...(l.recolte === null ? [l] : []), ...(l === derniere ? suivies.filter((x) => x.l === undefined).map((x) => x.ligne) : [])]);
}

/** Des approximations, liste fermée : la quantité se lit sur le bouton. Tout autre mot (« jeté », « pour le voisin ») reste à relire. */
const APPROXIMATIONS = /(?<!\p{L})(?:environ|a peu pres|presque|une bonne)(?!\p{L})/gu;
/** Le bouton touché, l'approximation est relue. */
export function cocherChoisies(lecture: Lecture, phrase: string, lignes: readonly Ligne[]): void {
  if (!lignes.some((l) => l.recolte?.parmi !== undefined && l.recolte.comprise !== true && l.cible !== null)) return;
  for (const m of plate(phrase).matchAll(APPROXIMATIONS)) lecture.etendue(m.index, m.index + m[0].length);
}

/** Coche les mots d'une récolte comprise : tous. */
export function cocherRecoltes(lecture: Lecture, presents: ContexteArrachage['presents'], lignes: readonly Ligne[]): void {
  if (!lignes.some((l) => l.recolte?.comprise === true)) return;
  // Un geste oublié garde ses mots à relire.
  for (const m of new Lecture(lecture.partieDe('recolter', presents)).mots) if (!/^ø+$/.test(m.mot)) lecture.etendue(m.debut, m.fin);
}
