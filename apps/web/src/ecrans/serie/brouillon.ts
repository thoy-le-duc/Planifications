/**
 * T163 — le brouillon d'une nouvelle série : ce qui est saisi se garde sur ce téléphone, un seul par
 * compte et par ferme, 7 jours. Rien n'entre dans le plan ni dans la synchro. À la reprise, seuls les
 * choix sont repris : dates, places, conflits et rotation sont recalculés sur la ferme d'aujourd'hui,
 * et ce qui en a disparu est retiré et nommé. Stockage plein ou refusé : rien n'est gardé, sans erreur.
 */
import type { TypeAncreSerie } from '@planif/core';
import { cleBrouillonSerie } from '../../donnees/cles-par-ferme.ts';
import type { TexteDensite } from './ApercuRemplissage.tsx';
import { ancreParDefaut, itinerairePropose, itinerairesDe, libelleCulture, modeDe, objetJson, type Bibliotheque, type ChoixCulture, type EmplacementSaisi, type Saisie } from './calculs.ts';

export type StockageBrouillon = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const DUREE_MS = 7 * 24 * 60 * 60 * 1000;

export interface Brouillon {
  /** La saisie dont il vient : un autre onglet qui l'a planifiée ou remplacée ne se fait pas écraser. */
  readonly id: string;
  /** Instant de la dernière frappe (ms). */
  readonly le: number;
  readonly culture: ChoixCulture | null;
  readonly itineraireId: string | null;
  readonly nomItineraire: string | null;
  readonly ancre: TypeAncreSerie;
  readonly semaine: string;
  /** Le code est gardé pour nommer une planche disparue. */
  readonly planches: readonly (EmplacementSaisi & { readonly code: string })[];
  readonly plants: string;
  readonly densite: TexteDensite;
  /** Texte tapé dans « Culture », avant le choix. */
  readonly recherche: string;
}

/** Le localStorage, ou null quand le navigateur le refuse. */
export function stockageDuTelephone(): StockageBrouillon | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function effacerBrouillon(s: StockageBrouillon | null, utilisateurId: string, fermeId: string): void {
  try {
    s?.removeItem(cleBrouillonSerie(utilisateurId, fermeId));
  } catch {
    // Stockage refusé : rien de lisible à retirer.
  }
}

/** Faux quand rien n'a pu être gardé : l'ancien brouillon est alors retiré, il reviendrait périmé. */
export function garderBrouillon(s: StockageBrouillon | null, utilisateurId: string, fermeId: string, b: Brouillon): boolean {
  try {
    s?.setItem(cleBrouillonSerie(utilisateurId, fermeId), JSON.stringify({ version: 1, ...b }));
    return true;
  } catch {
    // Plein ou refusé : le formulaire marche sans.
    effacerBrouillon(s, utilisateurId, fermeId);
    return false;
  }
}

/** La saisie rangée en ce moment, ou null. */
export function idRange(s: StockageBrouillon | null, utilisateurId: string, fermeId: string): string | null {
  try {
    const lu: unknown = JSON.parse(s?.getItem(cleBrouillonSerie(utilisateurId, fermeId)) ?? 'null');
    return estObjet(lu) && typeof lu.id === 'string' ? lu.id : null;
  } catch {
    return null;
  }
}

const estObjet = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texteOuNul = (v: unknown): v is string | null => v === null || typeof v === 'string';

function estCulture(v: unknown): v is ChoixCulture | null {
  return v === null || (estObjet(v) && typeof v.especeId === 'string' && typeof v.nomEspece === 'string' && texteOuNul(v.varieteId) && texteOuNul(v.nomVariete));
}

function estPlanche(v: unknown): v is Brouillon['planches'][number] {
  return estObjet(v) && typeof v.id === 'string' && typeof v.code === 'string' && typeof v.longueur === 'string' && (v.positionM === undefined || v.positionM === null || typeof v.positionM === 'number');
}

function estBrouillon(v: unknown): v is Brouillon {
  return (
    estObjet(v) &&
    v.version === 1 &&
    typeof v.id === 'string' &&
    typeof v.le === 'number' &&
    estCulture(v.culture) &&
    texteOuNul(v.itineraireId) &&
    texteOuNul(v.nomItineraire) &&
    (v.ancre === 'semis' || v.ancre === 'plantation' || v.ancre === 'debut_recolte') &&
    typeof v.semaine === 'string' &&
    /^\d{4}-W\d{2}$/.test(v.semaine) &&
    Array.isArray(v.planches) &&
    v.planches.every(estPlanche) &&
    typeof v.plants === 'string' &&
    estObjet(v.densite) &&
    Object.values(v.densite).every((x) => typeof x === 'string') &&
    typeof v.recherche === 'string'
  );
}

/** Le brouillon gardé, ou null : absent, illisible, ou vieux de plus de 7 jours (alors effacé). */
export function lireBrouillon(s: StockageBrouillon | null, utilisateurId: string, fermeId: string, maintenant: Date): Brouillon | null {
  try {
    const brut = s?.getItem(cleBrouillonSerie(utilisateurId, fermeId)) ?? null;
    if (brut === null) return null;
    const lu: unknown = JSON.parse(brut);
    if (estBrouillon(lu) && maintenant.getTime() - lu.le <= DUREE_MS) return lu;
    effacerBrouillon(s, utilisateurId, fermeId);
    return null;
  } catch {
    return null;
  }
}

export interface Reprise {
  readonly saisie: Saisie;
  readonly densite: TexteDensite;
  readonly recherche: string;
  /** Ce que la ferme n'a plus, par son nom. */
  readonly retires: readonly string[];
}

/**
 * La saisie gardée, posée sur la ferme d'aujourd'hui. `depart` est ce que le formulaire montre sans
 * elle. Venu d'une planche (`surPlanche`), la planche du départ reste, avec sa semaine si le geste en
 * disait une (`semaineDite`) ; le brouillon apporte la culture, l'itinéraire et les plants.
 */
export function reprendre(bib: Bibliotheque, b: Brouillon, depart: Saisie, surPlanche: boolean, semaineDite: boolean): Reprise {
  const retires: string[] = [];
  let culture: ChoixCulture | null = null;
  if (b.culture !== null) {
    const { especeId, varieteId } = b.culture;
    const espece = bib.especes.find((e) => e.id === especeId);
    if (espece === undefined) retires.push(libelleCulture(b.culture));
    else {
      const variete = varieteId === null ? undefined : bib.varietes.find((v) => v.id === varieteId && v.especeId === especeId);
      if (varieteId !== null && variete === undefined) retires.push(b.culture.nomVariete ?? 'la variété');
      culture = { especeId, varieteId: variete?.id ?? null, nomEspece: espece.nom, nomVariete: variete?.nom ?? null };
    }
  }

  const itineraires = culture === null ? [] : itinerairesDe(bib, culture);
  const garde = itineraires.find((i) => i.id === b.itineraireId);
  if (culture !== null && b.itineraireId !== null && garde === undefined) retires.push(`l’itinéraire ${b.nomItineraire ?? ''}`.trim());
  const itineraire = garde ?? (culture === null ? undefined : itinerairePropose(itineraires, b.semaine));
  const parametresTexte = itineraire?.parametresTexte ?? null;
  const mode = modeDe(objetJson(parametresTexte));

  let emplacements = depart.emplacements;
  if (!surPlanche) {
    emplacements = b.planches.flatMap((p) => {
      if (bib.planches.some((x) => x.id === p.id && x.proposee)) return [{ id: p.id, longueur: p.longueur, positionM: p.positionM ?? null }];
      retires.push(p.code);
      return [];
    });
  }

  const semaine = surPlanche && semaineDite ? depart.semaine : b.semaine;
  const ancreVoulue = surPlanche && semaineDite ? ancreParDefaut(mode) : b.ancre;
  const ancre = ancreVoulue === 'semis' && mode === 'plant_achete' ? 'plantation' : ancreVoulue;
  return {
    saisie: { ...depart, culture, itineraireId: itineraire?.id ?? null, parametresTexte, ancre, semaine, emplacements, plants: b.plants },
    densite: b.densite,
    recherche: culture === null ? b.recherche : '',
    retires: [...new Set(retires)],
  };
}
