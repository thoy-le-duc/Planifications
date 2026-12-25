/**
 * T143 — les cinq réponses. Pures : tout ce qu'elles savent de la ferme est dans `DonneesOutils`, lu avant
 * par le téléphone ou par MCP. Aucun chiffre ne vient du modèle de langage.
 */
import type { DateCalendaire } from '../dates/index.ts';
import type { Emplacement, EtapeRealisee } from '../domaine/index.ts';
import { enVigueurDesTraitements } from '../phyto/index.ts';
import { periodeOccupation } from '../planification/occupations.ts';
import { enService, placeLibre, presente, type PlaceLibre } from '../planification/place-libre.ts';
import type { TacheSemainier } from '../planification/semainier.ts';
import { avecUnite, comparerNoms, enumerer, incomprise, jourCourt, nomCulture, nomPlanche, parleDeTraitement, plafonner, quandDit, type ContexteOutil, type Demande, type PlanLu, type ReponseOutil } from './demande.ts';
import { listeTextes, maillonDeLigne, nombreOuNul, occupationDeLigne, texte, texteOuNul, traitementNote, type LigneOutil, type LignesTaches, type OccupationNotee } from './donnees.ts';
import { recoltePossible, type ReponseRecolte } from './recolte-possible.ts';
import { tachesDeLaPeriode } from './taches.ts';

export interface DonneesOutils {
  readonly plan: PlanLu;
  readonly occupations?: readonly LigneOutil[];
  readonly campagnes?: readonly LigneOutil[];
  readonly realises?: readonly LigneOutil[];
  /** Les cultures traitées sans planche, demandées pour un lieu, qui ont une planche ailleurs : leurs occupations. */
  readonly placees?: readonly LigneOutil[];
  readonly recoltes?: readonly LigneOutil[];
  readonly traitements?: readonly LigneOutil[];
  readonly taches?: LignesTaches;
}

const pluriel = (n: number, un: string, plusieurs: string): string => `${String(n)} ${n > 1 ? plusieurs : un}`;
const metres = (cm: number): string => avecUnite(cm / 100, 'm');
const pains = (n: number): string => avecUnite(n, n > 1 ? 'pains' : 'pain');

/** Plantée plus tôt que prévu : le plan garde sa date, mais la place est prise dès la mise en place notée. */
function avancee(o: OccupationNotee, etats: ReadonlyMap<string, EtatSerie>): OccupationNotee {
  const { occupant, reel, prevuDu } = o.occupation;
  const depuis = occupant.sorte === 'serie' ? etats.get(occupant.serieId)?.depuis : undefined;
  return depuis === undefined || reel !== null || depuis >= prevuDu ? o : { ...o, occupation: { ...o.occupation, reel: { du: depuis as DateCalendaire, au: null } } };
}

function occupationsPar(donnees: DonneesOutils): ReadonlyMap<string, readonly OccupationNotee[]> {
  const etats = etatsDesSeries(donnees.realises ?? []);
  const par = new Map<string, OccupationNotee[]>();
  for (const l of donnees.occupations ?? []) {
    const e = donnees.plan.parId.get(texte(l.emplacement_id));
    if (e === undefined) continue;
    const siennes = par.get(e.id) ?? [];
    siennes.push(avancee(occupationDeLigne(l, e), etats));
    par.set(e.id, siennes);
  }
  return par;
}

// ── Cultures qui dépassent leur fin prévue ───────────────────────────────────────────────────

interface EtatSerie {
  readonly enTerre: boolean;
  /** Première mise en place (ou récolte) notée. */
  readonly depuis: string;
  readonly arracheeLe: string | null;
}

/** Ce que le journal dit d'une série : mise en place notée (ou une étape d'après), arrachage noté. */
function etatsDesSeries(lignes: readonly LigneOutil[]): ReadonlyMap<string, EtatSerie> {
  const etats = new Map<string, EtatSerie>();
  for (const e of enVigueurDesTraitements(lignes.map((l) => ({ ...maillonDeLigne(l), serieId: texte(l.serie_id), etape: texteOuNul(l.etape) as EtapeRealisee | null })))) {
    if (e.etape === 'semis_pepiniere') continue;
    const avant = etats.get(e.serieId);
    etats.set(e.serieId, { enTerre: true, depuis: avant === undefined || e.date < avant.depuis ? e.date : avant.depuis, arracheeLe: e.etape === 'arrachage' ? e.date : (avant?.arracheeLe ?? null) });
  }
  return etats;
}

const premier = (a: string, b: string): string => (a < b ? a : b);

/**
 * Les séries finies d'après le plan à la date demandée (et aujourd'hui), sans arrachage noté : elles sont
 * peut-être encore en terre. Une pérenne, elle, ne finit que par son arrachage. `limite` : 'AAAA-MM-JJ'.
 */
const finieSansArrachage = (o: OccupationNotee, etats: ReadonlyMap<string, EtatSerie>, limite: string): boolean => {
  const { occupant } = o.occupation;
  const { au } = periodeOccupation(o.occupation);
  return occupant.sorte === 'serie' && au !== null && au <= limite && etats.get(occupant.serieId)?.arracheeLe == null;
};

/** Sauf si une autre culture a pris la suite sur la planche (mise en place notée, ou finie elle aussi), ou si la série est close. */
function peutEtreEnPlace(siennes: readonly OccupationNotee[], etats: ReadonlyMap<string, EtatSerie>, limite: string): readonly OccupationNotee[] {
  return siennes.filter((o) => {
    if (!finieSansArrachage(o, etats, limite) || o.statutSerie === 'terminee' || o.statutSerie === 'abandonnee') return false;
    const fin = periodeOccupation(o.occupation).au ?? '';
    return !siennes.some((x) => {
      const { occupant } = x.occupation;
      const p = periodeOccupation(x.occupation);
      return x !== o && p.du >= fin && p.du <= limite && (occupant.sorte !== 'serie' || (p.au !== null && p.au <= limite) || etats.get(occupant.serieId)?.enTerre === true);
    });
  });
}

const direFinie = (plan: PlanLu, o: OccupationNotee, jour: string): string => `${nomCulture(plan, o.especeId, o.varieteId)} peut-être encore en place (fin prévue le ${jourCourt(periodeOccupation(o.occupation).au ?? '', jour)}, arrachage pas noté)`;

// ── Place libre ──────────────────────────────────────────────────────────────────────────────

const INCONNUES = { en_metres: 'culture notée en mètres, pas en pains : place libre pas connue', illisible: 'quantité ou dates mal notées : place libre pas connue' } as const;

function detailPlace(p: PlaceLibre): string {
  if (p.unite === 'places') return `${pains(p.libre)} ${p.libre > 1 ? 'libres' : 'libre'}`;
  const trou = p.plusGrandTrouCm === null ? ' (d’un seul tenant ou non : position des cultures pas notée)' : p.plusGrandTrouCm < p.libreCm ? `, dont ${metres(p.plusGrandTrouCm)} d’un seul tenant` : '';
  return `${metres(p.libreCm)} ${p.libreCm >= 200 ? 'libres' : 'libre'}${trou}`;
}

export function placeLibreDite(d: Demande, donnees: DonneesOutils): ReponseOutil {
  const { plan } = donnees;
  const ou = d.lieu?.nom ?? 'Toute la ferme';
  const planches = (d.lieu?.emplacements ?? plan.emplacements).filter((e) => enService(e, d.periode));
  const base = { compris: true, date: d.periode.du };
  if (planches.length === 0) return { ...base, phrase: `${ou} : aucune planche en service ${quandDit(d)}.`, detail: [], emplacementIds: [] };

  const par = occupationsPar(donnees);
  const seuleZone = new Set(planches.map((e) => e.zoneId)).size === 1;
  const nom = (e: Emplacement) => (seuleZone ? e.code : nomPlanche(plan, e));
  const places = planches.map((e) => ({ e, place: placeLibre(e, (par.get(e.id) ?? []).map((o) => o.occupation), d.periode) }));
  const reste = (p: PlaceLibre): number => (p.unite === 'cm' ? p.libreCm : p.libre);
  const libres = places.filter((p) => reste(p.place) > 0);
  const inconnues = places.filter((p) => p.place.inconnue !== undefined);
  const pleines = places.filter((p) => reste(p.place) === 0 && p.place.inconnue === undefined);
  // Comptées libres, mais une culture y est peut-être encore : dit, planche par planche.
  const etats = etatsDesSeries(donnees.realises ?? []);
  const encore = libres.flatMap((p) => peutEtreEnPlace(par.get(p.e.id) ?? [], etats, premier(d.periode.du, d.aujourdhui)).map((o) => `${nom(p.e)} : ${direFinie(plan, o, d.aujourdhui)}`));
  const superposees = places.filter((p) => p.place.superposees === true).map((p) => nom(p.e));
  const total = (unite: PlaceLibre['unite']) => libres.reduce((s, p) => s + (p.place.unite === unite ? reste(p.place) : 0), 0);
  const totaux = [...(total('cm') > 0 ? [metres(total('cm'))] : []), ...(total('places') > 0 ? [pains(total('places'))] : [])];
  const accord = total('cm') + total('places') > (total('places') > 0 ? 1 : 199) ? 'libres' : 'libre';

  const [seule] = places;
  const phrase =
    totaux.length > 0
      ? `${ou} : ${totaux.join(' et ')} ${accord} ${quandDit(d)}${encore.length > 0 ? ', à vérifier' : inconnues.length > 0 ? ', au moins' : ''}.`
      : inconnues.length > 0
        ? `${ou} : place libre pas connue ${quandDit(d)}, rien de sûr.`
        : `${ou} : plus de place ${quandDit(d)}.`;
  const lignesLibres = libres.map((p) => `${nom(p.e)} : ${detailPlace(p.place)}`);
  return {
    ...base,
    phrase,
    detail: [
      // Une planche seule, vide : la phrase a déjà tout dit.
      ...(places.length === 1 && seule?.place.unite === 'cm' && seule.place.plusGrandTrouCm === seule.place.libreCm ? [] : plafonner(lignesLibres, 'planches avec de la place')),
      ...plafonner(encore, 'planches à vérifier', 6),
      ...(superposees.length === 0 ? [] : [`Deux cultures se superposent sur ${enumerer(superposees)} : association voulue, ou erreur de saisie ?`]),
      ...plafonner(inconnues.map((p) => `${nom(p.e)} : ${INCONNUES[p.place.inconnue ?? 'illisible']}`), 'planches à vérifier', 4),
      ...(pleines.length > 0 && places.length > 1 ? [`Sans place : ${enumerer(pleines.map((p) => nom(p.e)))}`] : []),
    ],
    emplacementIds: libres.map((p) => p.e.id),
  };
}

// ── Ce qu'il y a ─────────────────────────────────────────────────────────────────────────────

export function ceQuIlYA(d: Demande, donnees: DonneesOutils): ReponseOutil {
  const { plan } = donnees;
  const jour = d.aujourdhui;
  const quand = quandDit(d);
  const par = occupationsPar(donnees);
  const etats = etatsDesSeries(donnees.realises ?? []);
  const planches = d.lieu?.emplacements ?? plan.emplacements;
  const vues = planches.flatMap((e) => (par.get(e.id) ?? []).filter((o) => d.culture?.correspond(o.especeId, o.varieteId) ?? true).map((o) => ({ e, o })));
  const etatDe = ({ occupant }: OccupationNotee['occupation']): EtatSerie | undefined => (occupant.sorte === 'serie' ? etats.get(occupant.serieId) : undefined);
  const arrachee = (o: OccupationNotee) => {
    const le = etatDe(o.occupation)?.arracheeLe;
    return le != null && le <= d.periode.du;
  };
  const nom = (o: OccupationNotee) => (o.occupation.occupant.sorte === 'couverture' ? 'Bâche ou couverture' : nomCulture(plan, o.especeId, o.varieteId));
  const ici = vues.filter((v) => presente(v.o.occupation, d.periode));
  const enPlace = ici.filter((v) => !arrachee(v.o));
  const finies = planches.flatMap((e) => peutEtreEnPlace(par.get(e.id) ?? [], etats, premier(d.periode.du, jour)).filter((o) => d.culture?.correspond(o.especeId, o.varieteId) ?? true).map((o) => ({ e, o })));
  const apres = vues.filter((v) => periodeOccupation(v.o.occupation).du > d.periode.au && !arrachee(v.o)).sort((a, b) => (periodeOccupation(a.o.occupation).du < periodeOccupation(b.o.occupation).du ? -1 : 1));

  const decrire = ({ occupation }: OccupationNotee): string => {
    const { au } = periodeOccupation(occupation);
    const pasNotee = occupation.occupant.sorte === 'serie' && occupation.reel === null && etatDe(occupation)?.enTerre !== true;
    const { place } = occupation;
    const quantite = place.unite === 'longueur' ? (place.longueurM > 0 ? avecUnite(Math.round(place.longueurM * 100) / 100, 'm') : null) : place.nombrePlaces > 0 ? pains(place.nombrePlaces) : null;
    return [quantite, au === null ? null : `jusqu’au ${jourCourt(au, jour)}`, pasNotee ? 'mise en place pas encore notée' : null].filter((x) => x !== null).join(', ');
  };
  const avecDetail = (quoi: string, o: OccupationNotee): string => [quoi, decrire(o)].filter((x) => x !== '').join(' : ');
  const seuleZone = d.lieu !== null && new Set(planches.map((e) => e.zoneId)).size === 1;
  const code = (e: Emplacement) => (seuleZone ? e.code : nomPlanche(plan, e));
  const arrachees = ici.filter((v) => arrachee(v.o)).map((v) => `${code(v.e)} : ${nom(v.o)}, arrachage noté le ${jourCourt(etatDe(v.o.occupation)?.arracheeLe ?? jour, jour)}`);
  const suite = apres.slice(0, d.lieu?.seule === true || d.culture !== null ? 3 : 0).map((v) => `Ensuite${d.lieu?.seule === true ? '' : `, ${code(v.e)}`} : ${nom(v.o)}, à partir du ${jourCourt(periodeOccupation(v.o.occupation).du, jour)}`);
  // Une pérenne plantée sans dire sur quelles planches (kiwis).
  const sansPlanche = d.culture !== null && d.lieu === null && (donnees.campagnes ?? []).some((c) => d.culture?.correspond(texteOuNul(c.espece_id), texteOuNul(c.variete_id)) === true);

  const noms = [...new Set(enPlace.map((v) => nom(v.o)))];
  const ids = [...new Set(enPlace.map((v) => v.e.id))];
  const aVerifier = plafonner(finies.map((v) => `${code(v.e)} : ${direFinie(plan, v.o, jour)}`), 'cultures à vérifier', 6);
  const base = { compris: true, date: d.periode.du, emplacementIds: [...new Set([...ids, ...finies.map((v) => v.e.id)])] };
  const ou = d.lieu?.nom ?? 'Toute la ferme';
  if (enPlace.length === 0) {
    const sujet = d.culture === null ? ou : [d.culture.nom, ou === 'Toute la ferme' ? 'toute la ferme' : ou].join(', ');
    const etat = finies.length > 0 ? `${d.culture === null ? `${enumerer([...new Set(finies.map((v) => nom(v.o)))], 'et', 4)}, ` : ''}peut-être encore en place` : sansPlanche ? 'en place, mais aucune planche n’est notée' : 'rien en place';
    return { ...base, phrase: `${sujet}, ${quand} : ${etat}.`, detail: [...aVerifier, ...plafonner(arrachees, 'arrachages', 4), ...suite] };
  }
  if (d.culture !== null) {
    const zones = [...new Set(enPlace.map((v) => plan.zones.get(v.e.zoneId)?.nom ?? ''))];
    const lieux = ids.length <= 3 ? enumerer(enPlace.filter((v, i) => enPlace.findIndex((x) => x.e.id === v.e.id) === i).map((v) => nomPlanche(plan, v.e))) : `${pluriel(ids.length, 'planche', 'planches')}, ${enumerer(zones, 'et', 4)}`;
    const quoi = (o: OccupationNotee) => (o.varieteId === null || nom(o) === d.culture?.nom ? '' : ` ${plan.varietes.get(o.varieteId)?.nom ?? ''}`);
    return { ...base, phrase: `${d.culture.nom}, ${quand} : ${lieux}.`, detail: [...plafonner(enPlace.map((v) => avecDetail(`${nomPlanche(plan, v.e)}${quoi(v.o)}`, v.o)), 'planches'), ...aVerifier, ...plafonner(arrachees, 'arrachages', 4), ...suite] };
  }
  const phrase = `${ou}, ${quand} : ${enumerer(noms, 'et', 4)}.`;
  if (d.lieu?.seule === true) return { ...base, phrase, detail: [...enPlace.map((v) => avecDetail(nom(v.o), v.o)), ...aVerifier, ...arrachees, ...suite] };
  const occupees = new Set(base.emplacementIds);
  const vides = planches.filter((e) => enService(e, d.periode) && !occupees.has(e.id));
  return {
    ...base,
    phrase,
    detail: [...plafonner(enPlace.map((v) => avecDetail(`${code(v.e)}, ${nom(v.o)}`, v.o)), 'cultures'), ...aVerifier, ...plafonner(arrachees, 'arrachages', 4), ...(vides.length === 0 ? [] : [`Rien en place : ${enumerer(vides.map(code))}`])],
  };
}

// ── À faire ──────────────────────────────────────────────────────────────────────────────────

const VERBES: Readonly<Record<Exclude<TacheSemainier['etape'], 'travail'>, string>> = { semis_pepiniere: 'Semer en pépinière', semis_direct: 'Semer', plantation: 'Planter', arrachage: 'Arracher', debut_recolte: 'Récolter' };
const capitale = (t: string): string => `${t.charAt(0).toLocaleUpperCase('fr')}${t.slice(1)}`;

export function aFaire(d: Demande, donnees: DonneesOutils): ReponseOutil {
  const { plan, taches: lignes } = donnees;
  const vises = d.lieu === null ? null : new Set<string>(d.lieu.emplacements.map((e) => e.id));
  const taches = lignes === undefined ? [] : tachesDeLaPeriode(lignes, d.periode, d.aujourdhui).filter((t) => vises === null || t.emplacements.some((e) => vises.has(e.id)));
  const dansPeriode = d.periode.du <= d.aujourdhui && d.aujourdhui <= d.periode.au;
  const base = { compris: true, date: dansPeriode ? d.aujourdhui : d.periode.du };
  const ou = d.lieu?.nom ?? 'Toute la ferme';
  if (taches.length === 0) return { ...base, phrase: `${ou} : rien de prévu ${quandDit(d)}.`, detail: [], emplacementIds: [] };
  const retards = dansPeriode ? taches.filter((t) => t.enRetard).length : 0;
  const dire = (t: TacheSemainier): string => {
    const quoi = `${t.etape === 'travail' ? capitale(t.travail.type) : VERBES[t.etape]} ${[t.culture, t.variete].filter((x) => x !== null).join(' ')}`;
    const planches = t.emplacements.map((e) => {
      const connue = plan.parId.get(e.id);
      return connue === undefined ? `${e.zone} ${e.code}`.trim() : nomPlanche(plan, connue);
    });
    const quand = t.enRetard ? `en retard de ${pluriel(t.joursDeRetard, 'jour', 'jours')}` : d.periode.du === d.periode.au ? null : `le ${jourCourt(t.datePrevue, d.aujourdhui)}`;
    return [quoi, planches.length === 0 ? null : enumerer(planches, 'et', 4), quand].filter((x) => x !== null).join(', ');
  };
  return {
    ...base,
    phrase: `${ou} : ${pluriel(taches.length, 'travail', 'travaux')} ${quandDit(d)}${retards === 0 ? '' : retards === taches.length ? ', en retard' : `, dont ${String(retards)} en retard`}.`,
    detail: plafonner(taches.map(dire), 'travaux'),
    emplacementIds: [...new Set(taches.flatMap((t) => t.emplacements.map((e): string => e.id)))].filter((id) => plan.parId.has(id) && (vises === null || vises.has(id))),
  };
}

// ── Récolté ──────────────────────────────────────────────────────────────────────────────────

const UNITES: Readonly<Record<string, readonly [string, string]>> = { kg: ['kg', 'kg'], botte: ['botte', 'bottes'], piece: ['pièce', 'pièces'], barquette: ['barquette', 'barquettes'] };

interface RecolteLue {
  readonly date: string;
  readonly culture: string;
  readonly unite: string;
  readonly quantite: number;
}

/** « 24,5 kg et 3 barquettes » : une somme par unité, en millièmes entiers (pas de 0,30000000000000004). */
function sommes(recoltes: readonly RecolteLue[]): string {
  const par = new Map<string, number>();
  for (const r of recoltes) par.set(r.unite, (par.get(r.unite) ?? 0) + Math.round(r.quantite * 1000));
  return enumerer(
    Object.entries(UNITES).flatMap(([unite, [un, plusieurs]]) => {
      const n = (par.get(unite) ?? 0) / 1000;
      return par.has(unite) ? [avecUnite(n, n >= 2 ? plusieurs : un)] : [];
    }),
  );
}

export function totalRecolte(d: Demande, donnees: DonneesOutils): ReponseOutil {
  const { plan } = donnees;
  const enVigueur = enVigueurDesTraitements((donnees.recoltes ?? []).map((l) => ({ ...maillonDeLigne(l), l }))).filter(
    (r) => r.date >= d.periode.du && r.date <= d.periode.au && (d.culture?.correspond(texteOuNul(r.l.espece_id), texteOuNul(r.l.variete_id)) ?? true),
  );
  const lues: RecolteLue[] = [];
  let illisibles = 0;
  /** Pour une zone : récolté en partie ailleurs, ou sans planche notée. Pas partagé au hasard : dit à part. */
  const aCheval: RecolteLue[] = [];
  const sansPlanche: RecolteLue[] = [];
  const vises = d.lieu === null ? null : new Set<string>(d.lieu.emplacements.map((e) => e.id));
  for (const { date, l } of enVigueur) {
    const ou = listeTextes(l.emplacement_ids);
    if (vises !== null && ou.length > 0 && !ou.some((id) => vises.has(id))) continue;
    const dans = vises === null || (ou.length > 0 && ou.every((id) => vises.has(id))) ? lues : ou.length === 0 ? sansPlanche : aCheval;
    const quantite = nombreOuNul(l.quantite);
    const unite = texte(l.unite);
    if (quantite === null || !Number.isFinite(quantite) || !Object.hasOwn(UNITES, unite)) illisibles += 1;
    else dans.push({ date, unite, quantite, culture: nomCulture(plan, texteOuNul(l.espece_id), texteOuNul(l.variete_id)) });
  }
  const quoi = `${d.culture?.nom ?? 'Toutes cultures'}, ${d.lieu?.nom ?? 'toute la ferme'}, ${quandDit(d)}`;
  const signaler = [
    ...(aCheval.length === 0 ? [] : [`${sommes(aCheval)} en partie ailleurs : pas dans ce total.`]),
    ...(sansPlanche.length === 0 ? [] : [`${sommes(sansPlanche)} sans planche notée : pas dans ce total.`]),
    ...(illisibles === 0 ? [] : [`${pluriel(illisibles, 'récolte n’a', 'récoltes n’ont')} pas de quantité lisible : pas dans ce total.`]),
  ];
  const base = { compris: true, date: d.periode.du };
  const planches = new Set(enVigueur.flatMap((r) => listeTextes(r.l.emplacement_ids)));
  const emplacementIds = plan.emplacements.filter((e) => planches.has(e.id) && (vises === null || vises.has(e.id))).map((e) => e.id);
  if (lues.length === 0) return { ...base, phrase: `${quoi} : aucune récolte notée.`, detail: signaler, emplacementIds };
  const grouper = (cle: (r: RecolteLue) => string) => {
    const groupes = new Map<string, RecolteLue[]>();
    for (const r of lues) groupes.set(cle(r), [...(groupes.get(cle(r)) ?? []), r]);
    return groupes;
  };
  const parCulture = [...grouper((r) => r.culture)].sort(([a], [b]) => comparerNoms(a, b)).map(([c, l]) => `${c} : ${sommes(l)}`);
  const parJour = [...grouper((r) => r.date)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([jour, l]) => `Le ${jourCourt(jour, d.aujourdhui)} : ${sommes(l)}`);
  return {
    ...base,
    phrase: `${quoi} : ${sommes(lues)}.`,
    detail: [...(parCulture.length > 1 ? plafonner(parCulture, 'cultures') : []), ...(parJour.length > 1 && (d.culture !== null || parCulture.length === 1) ? plafonner(parJour, 'jours de récolte') : []), ...signaler],
    emplacementIds,
  };
}

// ── Récolte possible ─────────────────────────────────────────────────────────────────────────

/** Une planche et ce qu'on veut y récolter ; `emplacement` null : une culture sans planche notée. */
interface ARecolter {
  readonly emplacement: Emplacement | null;
  readonly cultureIds: readonly string[];
  /**
   * 'finie' : fin prévue passée, arrachage pas noté ; 'traitee' : trouvée par un traitement, rien d'autre ne la
   * désigne. Ces deux-là ne comptent que si un délai les touche ('finie' : ou si rien d'autre n'est en place).
   */
  readonly origine: 'en_place' | 'finie' | 'traitee';
}

/** Les planches et cultures qu'une demande de récolte peut concerner, d'après le plan ET d'après les traitements. */
function aRecolter(d: Demande, donnees: DonneesOutils, date: string): readonly ARecolter[] {
  const { plan } = donnees;
  const correspond = (l: { readonly especeId: string | null; readonly varieteId: string | null }) => d.culture?.correspond(l.especeId, l.varieteId) ?? true;
  const cultureDe = (l: LigneOutil) => ({ especeId: texteOuNul(l.espece_id), varieteId: texteOuNul(l.variete_id) });
  const campagnes = donnees.campagnes ?? [];
  const ids = ({ occupation: { occupant: o } }: OccupationNotee): readonly string[] => (o.sorte === 'serie' ? [o.serieId] : o.sorte === 'plantation' ? campagnes.filter((c) => c.plantation_id === o.plantationId).map((c) => texte(c.id)) : []);
  const etats = etatsDesSeries(donnees.realises ?? []);
  const limite = premier(date, d.aujourdhui);
  const par = occupationsPar(donnees);
  const la = (o: OccupationNotee) => o.occupation.occupant.sorte !== 'couverture' && presente(o.occupation, { du: date, au: date });

  const planches = d.lieu?.emplacements ?? plan.emplacements;
  const trouvees: ARecolter[] = planches.flatMap((emplacement): ARecolter[] => {
    const siennes = (par.get(emplacement.id) ?? []).filter((o) => correspond(o));
    const enPlace = siennes.filter(la);
    const finies = siennes.filter((o) => finieSansArrachage(o, etats, limite));
    return enPlace.length + finies.length === 0 ? [] : [{ emplacement, cultureIds: [...enPlace, ...finies].flatMap(ids), origine: enPlace.length > 0 ? 'en_place' : 'finie' }];
  });

  const dansLeLieu = new Set<string>(planches.map((e) => e.id));
  const vues = new Set<string>(trouvees.flatMap((x) => (x.emplacement === null ? [] : [x.emplacement.id])));
  const cultures = new Set(trouvees.flatMap((x) => x.cultureIds));
  const sansPlanche: { readonly id: string; readonly origine: ARecolter['origine'] }[] = [];
  if (d.lieu === null) for (const c of campagnes) if (correspond(cultureDe(c)) && !cultures.has(texte(c.id))) sansPlanche.push({ id: texte(c.id), origine: 'en_place' });
  const ailleurs = new Set((donnees.placees ?? []).flatMap((o) => [texteOuNul(o.serie_id), ...campagnes.filter((c) => c.plantation_id === o.plantation_id).map((c) => texte(c.id))]));
  for (const l of donnees.traitements ?? []) {
    const t = traitementNote(l);
    const culture = cultureDe(l);
    const connues = t.emplacementIds.flatMap((id) => plan.parId.get(id.toLowerCase()) ?? plan.parId.get(id) ?? []);
    for (const emplacement of connues) {
      if (!dansLeLieu.has(emplacement.id) || vues.has(emplacement.id)) continue;
      if (culture.especeId !== null && !correspond(culture)) continue;
      // Traitée pendant une culture notée : si elle est encore là, elle est déjà trouvée ; sinon c'est une autre culture, ou elle est arrachée.
      // De même si une autre y est prévue à cette date.
      const dansUneCulture = (par.get(emplacement.id) ?? []).some((o) => {
        const { occupant } = o.occupation;
        const p = periodeOccupation(o.occupation);
        const fin = occupant.sorte === 'serie' ? (etats.get(occupant.serieId)?.arracheeLe ?? null) : p.au;
        return la(o) || (occupant.sorte !== 'couverture' && p.du <= t.date && (fin === null || fin >= t.date));
      });
      if (dansUneCulture) continue;
      vues.add(emplacement.id);
      trouvees.push({ emplacement, cultureIds: t.cultureId === null ? [] : [t.cultureId], origine: 'traitee' });
    }
    if (connues.length === 0 && t.cultureId !== null && !cultures.has(t.cultureId) && correspond(culture) && !(d.lieu !== null && ailleurs.has(t.cultureId))) sansPlanche.push({ id: t.cultureId, origine: 'traitee' });
  }
  for (const origine of ['en_place', 'traitee'] as const) {
    const siennes = [...new Set(sansPlanche.filter((x) => x.origine === origine).map((x) => x.id))].filter((id) => origine === 'en_place' || !sansPlanche.some((x) => x.id === id && x.origine === 'en_place'));
    if (siennes.length > 0) trouvees.push({ emplacement: null, cultureIds: siennes, origine });
  }
  return trouvees;
}

export function recolteDite(d: Demande, donnees: DonneesOutils, contexte: ContexteOutil): ReponseOutil {
  const { plan } = donnees;
  if (d.culture === null && d.lieu === null) return incomprise('Quelle culture voulez-vous récolter, ou sur quelle planche ?', d.periode.du);
  // Sur plusieurs jours, le premier encore devant nous : le délai ne fait que se terminer ensuite.
  const date = d.periode.du <= d.aujourdhui && d.aujourdhui <= d.periode.au ? d.aujourdhui : d.periode.du;
  const quand = quandDit({ periode: { du: date, au: date }, aujourdhui: d.aujourdhui });
  const lignes = donnees.traitements ?? [];
  const traitements = lignes.map(traitementNote);
  const noms = new Map(lignes.map((l) => [texte(l.produit).toLowerCase(), texteOuNul(l.nom_produit)]));
  // « J'ai traité ce matin, je peux récolter ? » : ce traitement-là n'est pas dans la base.
  const traitementDit = contexte.phrase !== undefined && parleDeTraitement(contexte.phrase, [...noms.values()].filter((n) => n !== null));

  const quoi = [d.culture?.nom, d.lieu?.nom ?? 'toute la ferme', quand].filter((x) => x !== undefined).join(', ');
  const toutes = aRecolter(d, donnees, date).map((x) => ({ x, r: recoltePossible({ traitements, emplacementIds: x.emplacement === null ? [] : [x.emplacement.id], cultureIds: x.cultureIds, date, donneesAJour: contexte.donneesAJour && !traitementDit }) }));
  const enPlace = toutes.some((j) => j.x.origine === 'en_place');
  const jugees = toutes.filter(({ x, r }) => x.origine === 'en_place' || r.verdict === 'interdite' || r.douteux !== null || (x.origine === 'finie' && !enPlace));
  const pasNote = traitementDit ? ['La phrase parle d’un traitement, qui n’est pas encore noté : notez-le, puis redemandez.'] : [];
  if (jugees.length === 0) return { compris: true, phrase: `${quoi} : rien en place, impossible de répondre.`, detail: pasNote, emplacementIds: [], date };

  const seule = d.lieu !== null && new Set(d.lieu.emplacements.map((e) => e.zoneId)).size === 1;
  const nom = (x: ARecolter) => (x.emplacement === null ? 'une culture sans planche notée' : seule ? x.emplacement.code : nomPlanche(plan, x.emplacement));
  const de = (v: ReponseRecolte['verdict']) => jugees.filter((j) => j.r.verdict === v);
  const interdites = de('interdite');
  const douteuses = de('doute');
  const sures = de('aucun_delai_note');
  const inconnus = jugees.filter((j) => j.r.douteux !== null);
  const produit = (id: string | null): string => (id === null ? null : noms.get(id)) ?? 'produit inconnu';
  const le = (x: string) => jourCourt(x, d.aujourdhui);

  const finies = jugees.filter((j) => j.x.origine === 'finie').map((j) => nom(j.x));
  const detail = [
    ...plafonner(interdites.flatMap(({ x, r: { interdiction: i } }) => (i === null ? [] : [`Récolte interdite sur ${nom(x)} jusqu’au ${le(i.recolteAutoriseeLe)} (${produit(i.produitPhytoId)}, traité le ${le(i.dateTraitement)})`])), 'planches interdites'),
    ...plafonner(inconnus.flatMap(({ x, r: { douteux } }) => (douteux === null ? [] : [`${capitale(nom(x))} : délai avant récolte inconnu (${produit(douteux.produitPhytoId)}, traité le ${le(douteux.date)}). Vérifiez avant de récolter.`])), 'planches à vérifier'),
    ...pasNote,
    ...(finies.length === 0 ? [] : [`Fin prévue passée, arrachage pas noté : ${enumerer(finies)}`]),
    ...(contexte.donneesAJour ? [] : ['Un traitement noté sur un autre téléphone peut manquer ici.']),
    ...(sures.length > 0 && sures.length < jugees.length ? [`Aucun délai noté : ${enumerer(sures.map((j) => nom(j.x)))}`] : []),
    ...(sures.length === jugees.length ? ['D’après les traitements notés dans l’appli, rien d’autre.'] : []),
  ];
  const plusTard = interdites.reduce((m, j) => ((j.r.recolteAutoriseeLe ?? '') > m ? (j.r.recolteAutoriseeLe ?? m) : m), '');
  const enPlus = inconnus.length > 0 ? ', et un autre délai inconnu' : '';
  const phrase =
    interdites.length === jugees.length
      ? `Non, ${quoi} : pas avant le ${le(plusTard)}${enPlus}.`
      : interdites.length > 0
        ? `Non pour ${enumerer(interdites.map((j) => nom(j.x)), 'et', 3)}, ${quand} : pas avant le ${le(plusTard)}${enPlus}.`
        : inconnus.length > 0
          ? `Pas sûr, ${quoi} : délai avant récolte inconnu.`
          : traitementDit
            ? `Pas sûr, ${quoi} : un traitement n’est pas encore noté.`
            : douteuses.length > 0
              ? `Pas sûr, ${quoi} : ce téléphone n’est pas à jour.`
              : `${quoi} : aucun délai avant récolte noté.`;
  // Les planches interdites d'abord : ce sont celles qu'il faut voir.
  return { compris: true, phrase, detail, emplacementIds: [...interdites, ...douteuses, ...sures].flatMap((j) => (j.x.emplacement === null ? [] : [j.x.emplacement.id])), date };
}
