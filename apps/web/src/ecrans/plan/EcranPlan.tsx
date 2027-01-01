/**
 * Écran « Planches » (T11, maquette Plan) : toutes les planches en lignes, les semaines en
 * colonnes, chaque culture en barre, les conflits de T03 en évidence. Lecture seule : toucher une
 * barre ouvre le détail. Contrat : ./test/contrat.ts (section « Écran (DOM) »).
 *
 * Chargé à la demande par App ; reçoit la porte (jamais PowerSync). Seules les lignes visibles
 * (plus une marge) sont dans le DOM : le défilement reste fluide sur 400 planches.
 */
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type PointerEvent as EvenementPointeur,
  type ReactNode,
} from 'react';
import type { PorteDonnees } from '@planif/sync';
import { phraseDUnite } from '../hors-sol/convertir.ts';
import type { DepartSerie, SaisieSerieAnnulable } from '../serie/index.ts';
import { chargerVue3d, MARQUE_MODULE_3D, webglDisponible } from '../plan3d/entree.ts';
import type { ProprietesVue3d } from '../plan3d/index.ts';
import type { EditeurPlacementCharge } from '../ferme/EcranFerme.tsx';
import { allerVers, Bandeau as BandeauDemarrer, EtatVide, useDemarrage } from '../demarrer/BandeauDemarrer.tsx';
import { avisSansSaison, demandeSansPasse } from './sans-saison.ts';
import { semaineDansLaSaison } from '../../ui/semaine-dans-la-saison.ts';
import { demandeEnAttente, prendreDemande, type CibleDemarrage } from '../demarrer/etapes.ts';
import './plan.css';
import { obtenirDebutDePlan, obtenirPlan, obtenirSaisons, planEnCache, saisonsEnCache, surChangement, type PlanLu } from './cache.ts';
import {
  HAUTEUR_LIGNE_BUREAU_PX,
  HAUTEUR_LIGNE_PX,
  LARGEUR_ETIQUETTE_PX,
  LARGEUR_SEMAINE_PX,
  LIBELLES_COURTS_CONFLITS,
  saisonParDefaut,
  type BarrePlan,
  type ConflitPlan,
  type LigneEmplacementPlan,
  type LignePlan,
  type SaisonPlan,
  type SemainePlan,
  type SorteConflit,
} from './calculs.ts';
import type { ArrachageNote as NoteFaite } from './arrachage-serie.ts';
import type { ProprietesPlantationJamaisNotee } from './PlantationJamaisNotee.tsx';
import { barreAMarquer, culturesFinies, type CultureFinie } from './finies.ts';
import { attribuerPlaces, surtitreZone, zonesDuPlan, type ZoneDuPlan } from './zones.ts';
import { enRetard, hautsDesLignes, ligneA, metresLibres, retards, voies, type LibreZone, type Retard, type Voie } from './dessin.ts';
import { debutPourInstantane, garderInstantanePlan, lireFermeMontree, lireInstantanePlan, stockageParDefaut, type StockageInstantane } from './instantane.ts';

export interface ProprietesEcranPlan {
  /** T11g : null tant que la base s'ouvre (l'instantané du début du plan est montré, en lecture seule). */
  readonly porte: PorteDonnees | null;
  /** T11g : null tant que la base s'ouvre (l'écran prend alors la dernière ferme montrée à cet utilisateur). */
  readonly fermeId: string | null;
  /** Jour affiché comme « aujourd'hui », 'AAAA-MM-JJ' ; par défaut, celui du téléphone. */
  readonly aujourdhui?: () => string;
  /**
   * T28f : l'utilisateur de la session ; sans lui, la vue 3D ne propose pas « Modifier le plan ».
   * T11g : sans lui, aucun instantané n'est lu ni gardé.
   */
  readonly utilisateurId?: string;
  /** T11g : où l'instantané est gardé ; par défaut localStorage. */
  readonly stockage?: StockageInstantane;
  /**
   * T49 : change d'onglet (App). Avec lui, une ferme sans série voit le bandeau « Démarrer votre
   * ferme », et les états vides (sans saison, sans planche) mènent à l'onglet Ferme ; sans lui,
   * comme avant.
   */
  readonly surOnglet?: (onglet: 'ferme' | 'planches') => void;
  /**
   * T61 : outil et planche d'une consigne (tap dans la fiche du jour) : non nul, la vue 3D s'ouvre
   * seule et surligne le lieu de rangement et la planche. `surFermerRangement` : la vue se ferme
   * (« Retour ») ou ferme le rangement.
   */
  readonly rangement?: { readonly outilId: string; readonly plancheId: string | null } | null;
  readonly surFermerRangement?: () => void;
  /** T105 : « Dicter ici » depuis la fiche d'une planche de la 3D : l'onglet Dicter, avec elle. */
  readonly surDicter?: ((ici: { readonly id: string; readonly nom: string }) => void) | undefined;
  /** T105 : planche à montrer dans la 3D (après une dictée) : l'écran l'ouvre seul, comme un rangement. */
  readonly aMontrer?: { readonly emplacementId: string; readonly date: string } | null;
}

/**
 * T11g : délai avant de garder le plan affiché comme instantané (rien ne retarde l'affichage) ;
 * l'écran quitté avant (retour à Aujourd'hui juste après le plan affiché), il est gardé en partant.
 */
const DELAI_INSTANTANE_MS = 300;

/**
 * Formulaire d'une série (T12), chargé à la demande : ni dans le JavaScript de démarrage, ni
 * dans le morceau de cet écran.
 */
const chargerFormulaire = () => import('../serie/index.ts');
const FormulaireSerie = lazy(chargerFormulaire);
/** T168 : récolté sur prévu, lu à l'ouverture du détail d'une série, pas avant. */
const RecolteSerie = lazy(() => import('./RecolteSerie.tsx'));
/** T142 : saisie d'une culture pérenne, chargée à la demande. */
const EcranPlantation = lazy(() => import('../plantation/index.ts'));
/** T157 : dater ou annuler un arrachage noté. */
const ArrachageNote = lazy(() => import('./ArrachageNote.tsx').then((m) => ({ default: m.ArrachageNote })));
/** T157 : la liste des cultures finies dont l'arrachage n'est pas noté. Pas `lazy` : React retient 300 ms ce qui suit une attente affichée (T174). */
type ListeFinies = typeof import('./CulturesFinies.tsx').CulturesFinies;
/** T174 : une culture retirée par « Jamais plantée », notée plantée par ailleurs. */
const PlanteesRetirees = lazy(() => import('./PlanteesRetirees.tsx').then((m) => ({ default: m.PlanteesRetirees })));
const SupprimerPlantation = lazy(() => import('../plantation/index.ts').then((m) => ({ default: m.SupprimerPlantation })));
const GererPlantation = lazy(() => import('../plantation/index.ts').then((m) => ({ default: m.GererPlantation })));
/** T157 : « Arraché ? » sur une culture que rien ne dit plantée. */
const PlantationJamaisNotee = lazy(() => import('./PlantationJamaisNotee.tsx').then((m) => ({ default: m.PlantationJamaisNotee })));
type ActionPlantation = 'corriger' | 'arracher' | 'annuler-arrachage' | 'dater-arrachage';

/** Appui long sur une case vide (T12) : durée, et déplacement toléré du doigt. */
const DELAI_APPUI_LONG_MS = 500;
const TOLERANCE_APPUI_PX = 10;
/** Durée du bandeau « Annuler » après l'enregistrement d'une série (comme T13). */
const DELAI_ANNULATION_MS = 10_000;

/** Vue 3D (T27) : messages du repli sur la 2D. */
const REPLI_SANS_WEBGL = 'La vue 3D n’est pas disponible sur cet appareil (WebGL absent ou désactivé) : le plan reste en 2D.';
const REPLI_CHARGEMENT = 'La vue 3D n’a pas pu se charger : le plan reste en 2D. Réessayez plus tard.';

/** Vue 3D : fermée, en cours de chargement (module), ou ouverte. */
type EtatVue3d = { readonly sorte: 'fermee' } | { readonly sorte: 'chargement' } | { readonly sorte: 'ouverte'; readonly Vue: ComponentType<ProprietesVue3d> };

/** Marque de performance posée quand les premières lignes sont dessinées (e2e/plan.e2e.ts). */
export const MARQUE_PLAN_AFFICHE = 'planif:plan-affiche';

/** Largeur d'une semaine et de la colonne des codes, en px (calculs.ts, partagées avec T12). */
const LARGEUR_SEMAINE = LARGEUR_SEMAINE_PX;
const LARGEUR_ETIQUETTE = LARGEUR_ETIQUETTE_PX;
const HAUTEUR_ENTETE = 40;
const PX_PAR_JOUR = LARGEUR_SEMAINE / 7;
/** En deçà (px), la marge intérieure de la barre (plan.css) la ferait plus large que ses dates. */
const LARGEUR_BARRE_ETROITE = 24;
/** T164 : place (px) que prend le dessin d'une culture dans sa barre. */
const DESSIN_PX = 34;
/**
 * T164 : défilement rapide (deux événements à moins de RAPIDE_MS, d'au moins RAPIDE_PX) : les lignes qui entrent sont
 * montées en version simple (tons, nom, contour), et leurs dessins viennent ARRET_MS après le dernier mouvement. Les lignes
 * déjà à l'écran ne changent pas, et aucune hauteur ne bouge.
 */
const RAPIDE_PX = 24;
const RAPIDE_MS = 100;
const ARRET_MS = 150;
const AUCUNE_SIMPLE: ReadonlySet<number> = new Set();
/** T164 : pas (px) auquel le défilement horizontal fait revoir les noms : une semaine. */
const PAS_NOMS_PX = 24;
/** T164 : largeur d'un caractère du nom (14 px gras), et de la coche. */
const CARACTERE_PX = 7.8;
const COCHE_PX = 14;
/** T164 : en deçà (px), le nom ne tient pas avant la récolte : il s'écrit sur le plateau, après le dessin. */
const NOM_PX = 56;
/** T164 : hauteur d'une ligne sur cet appareil : plus serrée à la souris sur un grand écran. */
const hauteurDeLigneDuPlan = (): number => (typeof matchMedia === 'function' && matchMedia('(min-width: 1100px) and (pointer: fine)').matches ? HAUTEUR_LIGNE_BUREAU_PX : HAUTEUR_LIGNE_PX);
/** Lignes dessinées au-delà de la vue, de chaque côté. */
const MARGE_LIGNES = 5;
/** Marge de la coquille de chaque côté du plan (.coquille-contenu), en px. */
const GOUTTIERE_PX = 14;

const deux = (n: number) => String(n).padStart(2, '0');

/** Jour du téléphone, 'AAAA-MM-JJ' (heure locale, pas UTC). */
export function jourDuTelephone(): string {
  const d = new Date();
  return `${String(d.getFullYear())}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** '2026-04-08' → '8 avril 2026', sans objet Date. */
function dateLisible(date: string): string {
  const [a, m, j] = date.split('-');
  return `${String(Number(j))} ${MOIS[Number(m) - 1] ?? ''} ${a ?? ''}`;
}

/**
 * T11e : position et taille de la vue, mémorisées (position lue dans l'événement de défilement,
 * taille donnée par un ResizeObserver après la mise en page) : le calcul des lignes à dessiner ne
 * lit jamais scrollTop ni clientHeight juste après une insertion de lignes (mise en page forcée).
 */
interface Mesure {
  haut: number;
  hauteur: number;
  largeur: number;
}

/** Dernière taille mesurée de la vue : à la réouverture de l'écran, la fenêtre est juste dès le premier rendu. */
let hauteurConnue = 0;
let largeurConnue = 0;

/** Lignes à dessiner [debut, fin[, et première ligne visible sous l'en-tête des semaines (zone active). */
interface Vue {
  readonly debut: number;
  readonly fin: number;
  readonly premiere: number;
}

function fenetre(m: Mesure, hauts: readonly number[], h: number): Vue {
  const total = hauts.length - 1;
  if (total <= 0) return { debut: 0, fin: 0, premiere: 0 };
  const defilement = Math.max(0, m.haut - HAUTEUR_ENTETE);
  // Taille pas encore mesurée : l'écran du téléphone, qui la majore (window.innerHeight
  // forcerait la mise en page, comme clientHeight) ; et autant de lignes que s'il n'y en avait aucune de haute.
  const bas = defilement + (m.hauteur > 0 ? m.hauteur : screen.height);
  const debut = Math.max(0, ligneA(hauts, defilement) - MARGE_LIGNES);
  const vues = ligneA(hauts, bas) + 1;
  const fin = Math.min(total, (m.hauteur > 0 ? vues : Math.max(vues, Math.ceil(bas / h))) + MARGE_LIGNES);
  return { debut, fin, premiere: ligneA(hauts, m.haut) };
}

/**
 * Fenêtre et place (clé React) de chaque ligne visible : une ligne garde sa place tant qu'elle
 * reste dans la fenêtre, celle qui entre reprend la place d'une ligne sortie (T11e : au
 * défilement, les nœuds sont réutilisés au lieu d'être retirés puis recréés).
 */
interface EtatVue extends Vue {
  /** Ligne qui contient le focus, dessinée même hors de la fenêtre (jamais recyclée), ou nulle. */
  readonly garde: number | null;
  readonly places: ReadonlyMap<number, number>;
  /** T164 : lignes montées pendant un défilement rapide, sans leurs dessins jusqu'à l'arrêt. */
  readonly simples: ReadonlySet<number>;
}

function avecPlaces(precedentes: ReadonlyMap<number, number>, f: Vue, garde: number | null, simples: ReadonlySet<number> = AUCUNE_SIMPLE): EtatVue {
  return { ...f, garde, places: attribuerPlaces(precedentes, f.debut, f.fin, garde), simples };
}

/** Celles qui entrent pendant un défilement rapide s'ajoutent ; celles qui sortent sont oubliées. */
function simplesDe(v: EtatVue, f: Vue, rapide: boolean): ReadonlySet<number> {
  if (!rapide && v.simples.size === 0) return AUCUNE_SIMPLE;
  const simples = new Set<number>();
  for (let i = f.debut; i < f.fin; i++) if (v.simples.has(i) || (rapide && (i < v.debut || i >= v.fin))) simples.add(i);
  return simples;
}

/**
 * Index de la ligne du plan qui contient le focus (clavier, ou rendu à la fermeture d'une
 * feuille), hors de [debut, fin[ ; nul sinon. Aucune mise en page : ni mesure, ni position.
 */
function ligneGardee(el: HTMLElement, f: Vue, total: number): number | null {
  const actif = document.activeElement;
  if (actif === null || !el.contains(actif)) return null;
  const index = Number(actif.closest<HTMLElement>('[data-testid="ligne-plan"]')?.dataset.index);
  if (!Number.isInteger(index) || index >= total || (index >= f.debut && index < f.fin)) return null;
  return index;
}

/** '2026-04-12' → '12 avril' (l'année en plus si elle n'est pas celle de `aujourdhui`). */
function jourEtMois(date: string, aujourdhui: string): string {
  const [a, m, j] = date.split('-');
  const jour = `${String(Number(j))} ${MOIS[Number(m) - 1] ?? ''}`;
  return a === aujourdhui.slice(0, 4) ? jour : `${jour} ${a ?? ''}`;
}

// ── Lignes et barres ─────────────────────────────────────────────────────────────────────────

interface ProprietesLigne {
  readonly ligne: LignePlan;
  readonly index: number;
  /** Haut de la ligne et sa hauteur (px) : plus haute quand des cultures s'y partagent la place. */
  readonly haut: number;
  readonly h: number;
  /** Jour d'aujourd'hui, pour « En retard ». */
  readonly jour: string;
  /** Zone : ses mètres libres de la semaine (absent tant que le plan n'est pas complet). */
  readonly libre: LibreZone | undefined;
  /** Zone : « Tunnel 2 · 6 planches · 30 m », pour le lecteur d'écran. */
  readonly resume: string | undefined;
  readonly surBarre: (ligne: LigneEmplacementPlan, barre: BarrePlan) => void;
  readonly surConflits: (ligne: LigneEmplacementPlan) => void;
  /** T164 : montée pendant un défilement rapide : sans dessins pour l'instant. */
  readonly simple: boolean;
  /** La partie du plan à l'écran, en px depuis le début de la saison. */
  readonly vueDe: number;
  readonly vueA: number;
  /** Planche vide : une série ici ; null en lecture seule. */
  readonly surPlanter: ((emplacementId: string) => void) | null;
}

/** Sortes distinctes des conflits, dans l'ordre de leur première apparition. */
function sortesDe(conflits: readonly ConflitPlan[]): SorteConflit[] {
  const sortes: SorteConflit[] = [];
  for (const c of conflits) if (!sortes.includes(c.sorte)) sortes.push(c.sorte);
  return sortes;
}

/**
 * T164 — une barre « pousse » : trait pointillé en pépinière (avant elle), forme qui monte de la mise en place à la
 * première récolte, plateau plein pendant la récolte avec le dessin de la culture. Ses bords gauche et droit restent ses
 * dates exactes ; la forme illustre, elle ne mesure rien. Un seul élément de forme : le défilement en dessine des
 * centaines.
 */
function Barre({ ligne, barre, marquee, voie, h, simple, vueDe, vueA, surBarre }: { readonly ligne: LigneEmplacementPlan; readonly barre: BarrePlan; readonly marquee: boolean; readonly voie: Voie; readonly h: number; readonly simple: boolean; readonly vueDe: number; readonly vueA: number; readonly surBarre: ProprietesLigne['surBarre'] }) {
  const largeur = Math.max(PX_PAR_JOUR, (barre.finJour - barre.debutJour) * PX_PAR_JOUR);
  // Barre étroite : sans marge intérieure ni dessin, sa largeur dessinée reste celle de ses dates.
  const etroite = largeur < LARGEUR_BARRE_ETROITE;
  const partagee = voie.sur > 1;
  const hauteur = (h - 4) / voie.sur;
  // Début du plateau (px depuis le bord gauche) ; sans date de récolte, la barre pousse sur toute sa largeur.
  const recolte = barre.recolteJour === undefined ? largeur : (barre.recolteJour - barre.debutJour) * PX_PAR_JOUR;
  let taille = Math.min(DESSIN_PX, Math.floor(hauteur) - 2);
  // Ce que le nom prend : entier, sinon l'espèce seule, sinon rien (le dessin, et le nom pour le lecteur d'écran).
  const prend = (texte: string) => texte.length * CARACTERE_PX + (marquee || barre.etat === 'reel' ? COCHE_PX : 0) + 8;
  const espece = barre.espece !== undefined && barre.libelle.startsWith(barre.espece) ? barre.espece : barre.libelle;
  let place = barre.recolteJour === undefined ? largeur - taille - 4 : recolte + 2;
  let dessine = barre.dessin !== undefined && place >= 0 && largeur - place >= taille && (barre.recolteJour !== undefined || largeur >= NOM_PX + taille * 2);
  // La partie de la barre à l'écran : le nom y tient entier, avant le dessin ou après lui, jamais dessus.
  const debutX = barre.debutJour * PX_PAR_JOUR;
  const vu = Math.max(0, vueDe - debutX);
  const fin = Math.min(largeur, vueA - debutX);
  const devant = { de: 0, a: barre.recolteJour === undefined ? (dessine ? place : largeur) : Math.min(recolte, largeur) };
  const derriere = { de: recolte + (dessine ? taille + 4 : 0), a: barre.recolteJour === undefined ? recolte : largeur };
  const tient = (zone: { readonly de: number; readonly a: number }, texte: string) => Math.min(zone.a, fin) - Math.max(zone.de, vu) >= prend(texte);
  const choix = tient(devant, barre.libelle)
    ? ({ zone: devant, nom: 'entier' } as const)
    : tient(derriere, barre.libelle)
      ? ({ zone: derriere, nom: 'entier' } as const)
      : tient(devant, espece)
        ? ({ zone: devant, nom: 'espece' } as const)
        : tient(derriere, espece)
          ? ({ zone: derriere, nom: 'espece' } as const)
          : ({ zone: devant, nom: 'aucun' } as const);
  const { nom } = choix;
  const { de, a: jusqua } = choix.zone;
  // Le dessin seul, au milieu de ce qui se voit.
  if (nom === 'aucun' && barre.dessin !== undefined && largeur >= LARGEUR_BARRE_ETROITE) {
    dessine = true;
    const libre = fin - vu;
    taille = Math.min(taille, Math.floor(libre >= LARGEUR_BARRE_ETROITE ? libre : largeur));
    place = libre >= taille ? vu + (libre - taille) / 2 : (largeur - taille) / 2;
  }
  const semis = barre.semisJour === undefined ? 0 : (barre.debutJour - barre.semisJour) * PX_PAR_JOUR;
  const style = {
    left: LARGEUR_ETIQUETTE + barre.debutJour * PX_PAR_JOUR,
    width: largeur,
    ...(partagee ? { top: 2 + voie.voie * hauteur, height: hauteur - 1 } : {}),
    '--r': `${String(Math.round(recolte))}px`,
    ...(semis > 0 ? { '--p': `${String(Math.round(semis))}px` } : {}),
  } as CSSProperties;
  // Version simple : le dessin garde sa place (le nom ne bougera pas à son arrivée), il n'est pas encore peint.
  const forme = dessine && !simple ? ({ '--dessin': `url(/cultures-plan/${barre.dessin ?? ''}.png)`, '--x': `${String(Math.round(place))}px`, '--t': `${String(taille)}px` } as CSSProperties) : undefined;
  const etat = barre.etat === 'reel' ? 'en place' : 'prévu';
  return (
    <button
      type="button"
      data-testid="barre"
      data-occupation={barre.occupationId}
      data-etat={barre.etat}
      data-famille={barre.cleFamille ?? ''}
      data-conflit={barre.enConflit ? 'oui' : undefined}
      data-a-verifier={marquee ? 'oui' : undefined}
      className={`barre barre-${barre.etat} famille-${barre.cleFamille ?? 'neutre'}${barre.enConflit ? ' barre-conflit' : ''}${marquee ? ' barre-a-verifier' : ''}${etroite ? ' barre-etroite' : ''}${partagee ? ' barre-partagee' : ''}${nom !== 'aucun' && de > 0 ? ' barre-sur-plein' : ''}${semis > 0 ? ' barre-pepiniere' : ''}${simple ? ' barre-simple' : ''}`}
      style={style}
      aria-label={`${barre.libelle}, ${etat}${barre.enConflit ? ', en conflit' : ''}${barre.aVerifier === true ? ', peut-être encore en place' : ''}`}
      onClick={() => {
        surBarre(ligne, barre);
      }}
    >
      <i className="barre-forme" aria-hidden="true" style={forme} />
      {/* Ce qui ne tient pas n'est pas montré, mais reste dans le texte de la barre. */}
      <span className={nom === 'aucun' ? 'plan-nom-cache' : undefined} style={nom === 'aucun' ? undefined : { marginLeft: de, marginRight: Math.max(0, largeur - jusqua), maxWidth: Math.max(0, jusqua - de - 6) }}>
        {nom === 'espece' && espece !== barre.libelle ? (
          <>
            {espece}
            <i className="plan-nom-cache">{barre.libelle.slice(espece.length)}</i>
          </>
        ) : (
          barre.libelle
        )}
        {marquee ? ' ?' : ''}
      </span>
    </button>
  );
}

const METRES_ENTIERS = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

const Ligne = memo(function Ligne({ ligne, index, haut, h, jour, libre, resume, simple, vueDe, vueA, surBarre, surConflits, surPlanter }: ProprietesLigne) {
  const style = { transform: `translateY(${String(HAUTEUR_ENTETE + haut)}px)`, height: h, '--ligne': `${String(h)}px` } as CSSProperties;
  if (ligne.sorte !== 'emplacement') {
    return (
      <div data-testid="ligne-plan" data-sorte={ligne.sorte} data-id={ligne.id} data-index={index} tabIndex={-1} className={`plan-ligne plan-ligne-${ligne.sorte}`} style={style}>
        <h2 className="plan-etiquette plan-etiquette-zone" aria-label={resume}>
          {ligne.nom}
        </h2>
        {libre !== undefined && (
          // La jauge montre la part occupée ; le nombre dit ce qui reste.
          <span data-testid="metres-libres" className="plan-libres">
            <i aria-hidden="true">
              <i style={{ width: `${String(100 - Math.round((100 * libre.libreM) / libre.totalM))}%` }} />
            </i>
            <span>
              <b>{METRES_ENTIERS.format(Math.floor(libre.libreM))} m</b> libres
            </span>
          </span>
        )}
      </div>
    );
  }
  const marquee = barreAMarquer(ligne);
  const sortes = sortesDe(ligne.conflits);
  const enConflit = sortes.length > 0;
  const retard = ligne.barres.some((b) => enRetard(b, jour));
  const classe = `plan-ligne${enConflit ? ' plan-ligne-conflit' : ''}${retard ? ' plan-ligne-retard' : ''}`;
  // T11b : plus de deux sortes, un seul libellé (« Chevauche +2 ») : l'étiquette tient dans sa ligne.
  const libelles: readonly (readonly [SorteConflit, string])[] =
    sortes.length > 2 && sortes[0] !== undefined
      ? [[sortes[0], `${LIBELLES_COURTS_CONFLITS[sortes[0]]} +${String(sortes.length - 1)}`]]
      : sortes.map((s) => [s, LIBELLES_COURTS_CONFLITS[s]] as const);
  const bandes = voies(ligne.barres);
  return (
    // tabIndex -1 : la ligne reçoit le focus rendu quand sa barre a disparu (T11b).
    <div data-testid="ligne-plan" data-sorte="emplacement" data-id={ligne.id} data-index={index} data-conflit={enConflit ? 'oui' : undefined} tabIndex={-1} className={classe} style={style}>
      {enConflit ? (
        <button
          type="button"
          data-testid="etiquette-conflit"
          aria-haspopup="dialog"
          className="plan-etiquette plan-etiquette-conflit"
          onClick={() => {
            surConflits(ligne);
          }}
        >
          <span className="plan-code">{ligne.code}</span>
          <span className="plan-conflits">
            {libelles.map(([s, texte]) => (
              <span key={s} data-testid="conflit" data-sorte={s} className="plan-conflit">
                {texte}
              </span>
            ))}
          </span>
        </button>
      ) : (
        <span className="plan-etiquette">
          <span className="plan-code">{ligne.code}</span>
          {retard && <span className="plan-retard">En retard</span>}
        </span>
      )}
      {ligne.barres.map((b, i) => (
        // T11e : clé par position, le bouton d'une ligne réutilisée au défilement est mis à jour, pas recréé.
        <Barre key={i} ligne={ligne} barre={b} marquee={b === marquee} voie={bandes[i] ?? { voie: 0, sur: 1 }} h={h} simple={simple} vueDe={vueDe} vueA={vueA} surBarre={surBarre} />
      ))}
      {ligne.barres.length === 0 && surPlanter !== null && (
        <button
          type="button"
          className="plan-planter"
          aria-label={`Planter ici, ${ligne.code}`}
          onClick={() => {
            surPlanter(ligne.id);
          }}
        >
          <span>+ Planter ici</span>
        </button>
      )}
    </div>
  );
});

// ── Feuilles de détail (lecture seule) ───────────────────────────────────────────────────────

type Detail =
  | { readonly sorte: 'serie'; readonly ligne: LigneEmplacementPlan; readonly barre: BarrePlan }
  | { readonly sorte: 'conflits'; readonly ligne: LigneEmplacementPlan };

/**
 * T11b : ce qui a ouvert la feuille, noté au toucher (jamais lu dans document.activeElement : un
 * tap ne focalise pas le bouton sous Safari). Retrouvé par son identité à la fermeture : la
 * virtualisation a pu retirer la ligne puis en dessiner une nouvelle.
 */
type OrigineFeuille =
  | { readonly sorte: 'plan'; readonly ligneId: string; readonly occupationId: string | null }
  /** T11e : la carte d'alerte ; le focus lui revient (la planche en retard est souvent hors de vue). */
  | { readonly sorte: 'alerte' };

/** Le même détail d'après ces lignes ; null : sa culture, ou son conflit, n'y est plus. */
function relireDetail(detail: Detail, lignes: readonly LignePlan[]): Detail | null {
  for (const ligne of lignes) {
    if (ligne.sorte !== 'emplacement') continue;
    if (detail.sorte === 'conflits') {
      if (ligne.id === detail.ligne.id) return ligne.conflits.length === 0 ? null : { sorte: 'conflits', ligne };
      continue;
    }
    const barre = ligne.barres.find((x) => x.occupationId === detail.barre.occupationId);
    if (barre !== undefined) return { sorte: 'serie', ligne, barre };
  }
  return null;
}

/** Élément qui reçoit le focus à la fermeture : la barre ou l'étiquette, sinon la ligne, sinon la grille. */
function cibleDuFocus(grille: HTMLElement, origine: OrigineFeuille): HTMLElement {
  if (origine.sorte === 'alerte') return grille.closest('.plan')?.querySelector<HTMLElement>('[data-testid="plan-alerte"]') ?? grille;
  const ligne = [...grille.querySelectorAll<HTMLElement>('[data-testid="ligne-plan"]')].find((l) => l.dataset.id === origine.ligneId);
  if (ligne === undefined) return grille;
  const cible =
    origine.occupationId === null
      ? ligne.querySelector<HTMLElement>('[data-testid="etiquette-conflit"]')
      : [...ligne.querySelectorAll<HTMLElement>('[data-testid="barre"]')].find((b) => b.dataset.occupation === origine.occupationId);
  return cible ?? ligne;
}

/** T144 : « En cause sur la planche : de 4 à 10 m. » */
const metresDits = (conflits: readonly ConflitPlan[]): string => {
  const metres = [...new Set(conflits.flatMap((c) => (c.metres === undefined || c.metres === '' ? [] : [c.metres])))];
  return metres.length === 0 ? '' : `En cause sur la planche : ${metres.join(', puis ')}.`;
};
const cleConflit = (c: ConflitPlan) => `${c.sorte}-${c.du}-${c.occupations.join('-')}`;

/** Feuille en bas de l'écran : titre, contenu, un seul bouton « Fermer » (Échap ferme aussi). */
/** `avis` : une phrase en tête, annoncée au lecteur d'écran quand elle arrive (sa zone est toujours là). */
function Feuille({ titre, avis = '', surFermer, actions, children }: { readonly titre: string; readonly avis?: string; readonly surFermer: () => void; readonly actions?: ReactNode; readonly children: ReactNode }) {
  const idTitre = useId();
  const fermer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    fermer.current?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') surFermer();
    };
    addEventListener('keydown', touche);
    return () => {
      removeEventListener('keydown', touche);
    };
  }, [surFermer]);
  return (
    <div className="plan-voile">
      <div role="dialog" aria-modal="true" aria-labelledby={idTitre} className="plan-detail">
        <h2 id={idTitre}>{titre}</h2>
        <p role="status" className="plan-avis">
          {avis}
        </p>
        {children}
        {actions}
        <button ref={fermer} type="button" className="plan-fermer" onClick={surFermer}>
          Fermer
        </button>
      </div>
    </div>
  );
}

/**
 * T160 : une action du détail. `surTap` null (instantané, lecture seule) : sa place reste vide, sans bouton. Quand le
 * plan relu arrive, le bouton y paraît sans rien déplacer sous le doigt.
 */
function Action({ surTap, genre = '', children }: { readonly surTap: (() => void) | null; readonly genre?: string; readonly children: string }) {
  const classe = `plan-modifier${genre}`;
  if (surTap === null)
    return (
      <span aria-hidden="true" className={classe} style={{ visibility: 'hidden' }}>
        {children}
      </span>
    );
  return (
    <button type="button" className={classe} onClick={surTap}>
      {children}
    </button>
  );
}

interface ProprietesDetailSerie {
  readonly ligne: LigneEmplacementPlan;
  readonly barre: BarrePlan;
  /** T160 : n'est plus au plan depuis l'ouverture du détail. */
  readonly disparue: boolean;
  readonly aujourdhui: string;
  readonly surFermer: () => void;
  /** T11g/T11h : null tant que l'instantané est affiché : pas de « Modifier ». */
  readonly surModifier: ((serieId: string) => void) | null;
  /** T154 : corriger ou arracher une plantation, défaire ou redater son arrachage ; null en lecture seule. */
  readonly surGerer: ((barre: BarrePlan, action: ActionPlantation) => void) | null;
  /** T157 : « Arraché ? », et la correction d'un arrachage noté ; null en lecture seule. */
  readonly arrachage: { readonly surArracher: (ligne: LigneEmplacementPlan, barre: BarrePlan) => void; readonly note: (ligne: LigneEmplacementPlan, barre: BarrePlan) => ReactNode } | null;
  /** T142 : confirmer « Supprimer cette plantation » ; null en lecture seule. */
  readonly confirmerSuppression: ((barre: BarrePlan, surGarder: () => void) => ReactNode) | null;
  /** T168 : récolté sur prévu de la série. */
  readonly recolte: (serieId: string) => ReactNode;
}

/**
 * Détail d'une barre. Une série se modifie (T12, « Modifier la série ») ; une plantation (T142 : saisie
 * par « Culture pérenne ») se corrige, s'arrache (T154) ou se supprime ; une couverture reste en lecture seule.
 */
function DetailSerie({ ligne, barre, disparue, aujourdhui, surFermer, surModifier, surGerer, arrachage, confirmerSuppression, recolte }: ProprietesDetailSerie) {
  const conflits = ligne.conflits.filter((c) => c.occupations.includes(barre.occupationId));
  const nature = barre.serieId !== null ? 'Série' : barre.plantationId !== null ? 'Plantation' : 'Couverture';
  const serieId = barre.serieId;
  // T157 : un arrachage daté d'après aujourd'hui n'est pas fait.
  const arrachee = barre.arracheeLe !== undefined && barre.arracheeLe <= aujourdhui;
  // T174 : arrachée pendant que la feuille est ouverte, « Arraché ? » n'a plus de sens ; sa place reste, rien ne bouge.
  const aArracher = !arrachee && barre.du <= aujourdhui;
  const [placeArrache, setPlaceArrache] = useState(aArracher);
  if (aArracher && !placeArrache) setPlaceArrache(true);
  const plantationEnPlace = barre.etat === 'reel' && barre.au === null;
  const [placeArracher, setPlaceArracher] = useState(plantationEnPlace);
  if (plantationEnPlace && !placeArracher) setPlaceArracher(true);
  const [aSupprimer, setASupprimer] = useState(false);
  const gerer = (action: ActionPlantation) =>
    surGerer === null
      ? null
      : () => {
          surGerer(barre, action);
        };
  const actions =
    serieId !== null ? (
      <div className="plan-actions">
        {placeArrache && (
          <Action
            genre=" plan-arrache"
            surTap={
              arrachage === null || !aArracher
                ? null
                : () => {
                    arrachage.surArracher(ligne, barre);
                  }
            }
          >
            Arraché ?
          </Action>
        )}
        <Action
          surTap={
            surModifier === null
              ? null
              : () => {
                  surModifier(serieId);
                }
          }
        >
          Modifier la série
        </Action>
        {arrachage !== null && (arrachee || barre.du <= aujourdhui) && arrachage.note(ligne, barre)}
      </div>
    ) : barre.plantationId === null ? undefined : aSupprimer && confirmerSuppression !== null ? (
      confirmerSuppression(barre, () => {
        setASupprimer(false);
      })
    ) : (
      <div className="plan-actions">
        <div className="plan-gerer">
          <Action surTap={gerer('corriger')}>Corriger</Action>
          {placeArracher && <Action surTap={plantationEnPlace ? gerer('arracher') : null}>Arracher</Action>}
        </div>
        {barre.au !== null && (
          <div className="plan-gerer plan-arrive">
            <Action surTap={gerer('annuler-arrachage')}>Annuler l’arrachage</Action>
            <Action surTap={gerer('dater-arrachage')}>Corriger la date d’arrachage</Action>
          </div>
        )}
        <Action
          surTap={
            confirmerSuppression === null
              ? null
              : () => {
                  setASupprimer(true);
                }
          }
        >
          Supprimer cette plantation
        </Action>
      </div>
    );
  return (
    <Feuille titre={barre.plantationId === null ? 'Détail de la série' : 'Détail de la plantation'} avis={disparue ? 'Cette culture n’est plus au plan : supprimée ou déplacée ailleurs.' : ''} surFermer={surFermer} actions={actions}>
      <p className="plan-detail-culture">{barre.libelle}</p>
      <dl>
        <dt>Emplacement</dt>
        <dd className="plan-code">{ligne.code}</dd>
        <dt>{nature}</dt>
        <dd>{barre.famille ?? 'Famille non renseignée'}</dd>
        <dt>{barre.etat === 'reel' ? 'En place' : 'Prévu'}</dt>
        {barre.plantee === undefined ? (
          <dd>
            du {dateLisible(barre.du)}
            {barre.au === null ? ', sans fin' : ` au ${dateLisible(barre.au)}`}
            {barre.arracheeLe !== undefined && ', jour de l’arrachage'}
          </dd>
        ) : (
          <dd>
            {barre.plantee}
            {barre.au !== null && `, arrachée le ${dateLisible(barre.au)}`}
          </dd>
        )}
        {barre.prevu !== undefined && (
          <>
            <dt>Prévu</dt>
            <dd>
              du {dateLisible(barre.prevu.du)} au {dateLisible(barre.prevu.au)}
            </dd>
          </>
        )}
      </dl>
      {barre.aVerifier === true && (
        <p data-testid="encore-occupee" className="plan-encore">
          <strong>Planche peut-être encore occupée</strong>
          <span>
            {`La fin prévue est passée, et aucun arrachage ne libère la planche. ${barre.serieId !== null && arrachage !== null ? 'Si elle est vide, touchez «\u00a0Arraché\u00a0?\u00a0».' : ''}`}
          </span>
        </p>
      )}
      {conflits.length > 0 && (
        <ul className="plan-detail-conflits">
          {conflits.map((c) => (
            <li key={cleConflit(c)}>{c.nom}</li>
          ))}
        </ul>
      )}
      {metresDits(conflits) !== '' && (
        <p data-testid="metres-en-cause">{metresDits(conflits)}</p>
      )}
      {serieId !== null && recolte(serieId)}
    </Feuille>
  );
}

/** « Asperge, plantée en 2019 ». */
const nomPlantation = (b: BarrePlan): string => (b.plantee === undefined ? b.libelle : `${b.libelle}, ${b.plantee}`);

/** Tous les conflits d'une planche, noms longs (cultures en cause), dans l'ordre de T03. */
function DetailConflits({ ligne, disparus, surFermer }: { readonly ligne: LigneEmplacementPlan; readonly disparus: boolean; readonly surFermer: () => void }) {
  const n = ligne.conflits.length;
  return (
    <Feuille titre={`Conflits de ${ligne.code}`} avis={disparus ? 'Plus aucun conflit sur cette planche.' : ''} surFermer={surFermer}>
      <p className="plan-detail-culture">
        {String(n)} conflit{n > 1 ? 's' : ''} sur cette planche
      </p>
      <ul className="plan-detail-conflits">
        {ligne.conflits.map((c) => (
          <li key={cleConflit(c)}>{c.nom}</li>
        ))}
      </ul>
      {metresDits(ligne.conflits) !== '' && <p data-testid="metres-en-cause">{metresDits(ligne.conflits)}</p>}
    </Feuille>
  );
}

// ── Écran ────────────────────────────────────────────────────────────────────────────────────

/** T28i : build de la démo en ligne (constante du build, éliminée en production) : l'éditeur et la 3D y invitent à essayer. */
const DEMO = import.meta.env.MODE === 'demo';

const AUCUNE_FINIE: readonly CultureFinie[] = [];
const AUCUNE_SEMAINE: readonly SemainePlan[] = [];

/** T164 : la couleur dit la famille ; la légende dit les tons, qui disent le moment. */
const LEGENDE: readonly (readonly [string, string])[] = [
  ['pepiniere', 'Pépinière'],
  ['pousse', 'Pousse'],
  ['recolte', 'Récolte'],
  ['prevu', 'Prévu'],
];

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** En-tête des semaines : redessiné seulement quand la saison change, pas au défilement. */
const EnteteSemaines = memo(function EnteteSemaines({
  semaines,
  courante,
  largeur,
}: {
  readonly semaines: readonly SemainePlan[];
  readonly courante: number | null;
  readonly largeur: number;
}) {
  // Le mois au-dessus de la semaine qui le commence (celui de son jeudi).
  const moisDe = semaines.map((s) => MOIS_COURTS[new Date(Date.parse(s.lundi) + 3 * 86_400_000).getUTCMonth()] ?? '');
  return (
    <div className="plan-semaines" style={{ width: largeur }}>
      <span className="plan-coin" />
      {semaines.map((s, i) => {
        const nom = moisDe[i];
        const nouveau = nom !== moisDe[i - 1];
        // Une semaine sur deux écrit son numéro (la courante toujours) ; toutes le disent au lecteur d'écran.
        const muette = i !== courante && (courante === null ? i % 2 === 1 : (i - courante) % 2 !== 0);
        return (
          <span key={s.lundi} data-testid="semaine" data-courante={i === courante ? 'oui' : undefined} data-mois={nouveau ? nom : undefined} className={muette ? 'plan-semaine plan-semaine-muette' : 'plan-semaine'}>
            <span>
              <i>S</i>
              {s.libelle.slice(1)}
            </span>
          </span>
        );
      })}
    </div>
  );
});

/** `aVerifier` : planches de la saison qu'une culture finie occupe peut-être encore (T157). */
const Legende = memo(function Legende({ aVerifier }: { readonly aVerifier: boolean }) {
  return (
    <ul className="plan-legende" aria-label="Légende">
      {LEGENDE.map(([cle, nom]) => (
        <li key={cle}>
          <i className={`plan-legende-${cle} famille-salades`} />
          {nom}
        </li>
      ))}
      {aVerifier && (
        <li data-testid="legende-a-verifier">
          <i className="plan-legende-a-verifier" />
          Peut-être encore occupée
        </li>
      )}
    </ul>
  );
});

/**
 * T11e, puis T164 : les puces de zone, sur le paysage de l'en-tête.
 * Les puces NAVIGUENT (toucher amène la zone en haut du plan), elles ne filtrent pas ; la puce
 * active suit la première ligne visible. Redessiné seulement quand la zone active change.
 */
const BandeZones = memo(function BandeZones({
  zones,
  actif,
  surPuce,
}: {
  readonly zones: readonly ZoneDuPlan[];
  readonly actif: number;
  readonly surPuce: (index: number) => void;
}) {
  const rangee = useRef<HTMLDivElement>(null);
  // Puce active gardée dans la rangée. Lue et placée dans la première observation d'un
  // ResizeObserver : après la mise en page de l'image, rien n'est forcé.
  useEffect(() => {
    const r = rangee.current;
    if (r === null || typeof ResizeObserver === 'undefined') return undefined;
    const observateur = new ResizeObserver(() => {
      observateur.disconnect();
      const b = r.children[actif];
      if (!(b instanceof HTMLElement)) return;
      const gauche = b.offsetLeft - GOUTTIERE_PX;
      const droite = b.offsetLeft + b.offsetWidth + GOUTTIERE_PX - r.clientWidth;
      if (gauche < r.scrollLeft) r.scrollLeft = gauche;
      else if (droite > r.scrollLeft) r.scrollLeft = droite;
    });
    observateur.observe(r);
    return () => {
      observateur.disconnect();
    };
  }, [actif]);
  return (
    <div className="plan-zones">
      <div ref={rangee} role="group" aria-label="Zones" className="plan-puces">
        {zones.map((z, i) => (
          <button
            key={z.id}
            type="button"
            aria-pressed={i === actif}
            className="plan-puce"
            onClick={() => {
              surPuce(i);
            }}
          >
            <span>{z.nom}</span>
          </button>
        ))}
      </div>
    </div>
  );
});

/**
 * T157 : une seule ligne en tête de Planches, au lieu d'une alerte par planche : les cultures finies dont l'arrachage
 * n'est pas noté, de la zone affichée s'il y en a, et de la ferme. Toucher ouvre la liste à cocher.
 */
const LigneFinies = memo(function LigneFinies({ finies, zone, compte, surOuvrir }: { readonly finies: readonly CultureFinie[]; readonly zone: string | null; readonly compte: boolean; readonly surOuvrir: () => void }) {
  const ici = finies.filter((f) => f.zoneId === zone).length;
  const n = ici > 0 ? ici : finies.length;
  const s = n > 1 ? 's' : '';
  const nom = ici > 0 && ici < finies.length ? finies.find((f) => f.zoneId === zone)?.zone : undefined;
  return (
    <button type="button" data-testid="cultures-finies" className="plan-finies" disabled={!compte} onClick={surOuvrir}>
      <span>{compte ? `${nom === undefined ? '' : `${nom} : `}${String(n)} culture${s} finie${s}, arrachage pas noté` : 'Cultures finies, arrachage pas noté'}</span>
      {compte && nom !== undefined && <small>{String(finies.length)} sur la ferme</small>}
    </button>
  );
});

/** T164 : la liste des cultures dont la mise en place est passée ; en toucher une ouvre son détail. */
function ListeRetards({ liste, aujourdhui, surOuvrir }: { readonly liste: readonly Retard[]; readonly aujourdhui: string; readonly surOuvrir: (ligne: LigneEmplacementPlan, barre: BarrePlan) => void }) {
  return (
    <ul className="plan-retards">
      {liste.map(({ ligne, barre }) => (
        <li key={barre.occupationId}>
          <button
            type="button"
            onClick={() => {
              surOuvrir(ligne, barre);
            }}
          >
            <span className="plan-code">{ligne.code}</span>
            <strong>{barre.libelle}</strong>
            <span>prévue le {jourEtMois(barre.du, aujourdhui)}, pas encore faite</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * T11g : l'écran sur la ferme ouverte ; tant que la base s'ouvre (`porte` null), sur la dernière
 * ferme montrée à cet utilisateur sur ce téléphone, avec l'instantané du début de son plan (sans
 * lui, rien n'est montré). Un écran par utilisateur et par ferme (`key`) : l'instantané ne passe
 * jamais de l'un à l'autre, et l'arrivée de la base sur la même ferme ne redessine pas l'écran.
 */
/** T49 : demande « serie » prise avant la base : on le dit (rien ne s'ouvre ensuite par surprise). */
const AVIS_SERIE_AVANT_BASE = 'Les données de ce téléphone s’ouvrent : touchez « Nouvelle série » dans un instant pour planifier la série.';

export function EcranPlan(p: ProprietesEcranPlan) {
  const { porte, utilisateurId } = p;
  // T49 : « Planifier une première série » depuis Aujourd'hui : lue à l'ouverture, prise aussitôt.
  const [serieDemandee] = useState(() => (demandeEnAttente() === 'serie' ? { porteLa: porte !== null } : null));
  useEffect(() => {
    if (serieDemandee !== null) prendreDemande('serie');
  }, [serieDemandee]);
  const avis = serieDemandee !== null && !serieDemandee.porteLa && porte === null ? <p role="status" className="attente">{AVIS_SERIE_AVANT_BASE}</p> : null;
  const [stockageDonne] = useState(() => p.stockage ?? stockageParDefaut());
  const stockage = utilisateurId === undefined ? null : stockageDonne;
  const fermeId = porte !== null ? p.fermeId : utilisateurId === undefined || stockage === null ? null : lireFermeMontree(stockage, utilisateurId);
  if (fermeId === null) return avis ?? <p className="attente">Ouverture des données de ce téléphone…</p>;
  return (
    <>
      {avis}
      <Ecran key={`${utilisateurId ?? ''}|${fermeId}`} {...p} porte={porte} fermeId={fermeId} stockage={stockage} serieAuDepart={serieDemandee?.porteLa === true} />
    </>
  );
}

interface ProprietesEcran extends Omit<ProprietesEcranPlan, 'fermeId' | 'stockage'> {
  readonly fermeId: string;
  readonly stockage: StockageInstantane | null;
  /** T49 : ouvrir « Nouvelle série » dès l'ouverture (demande du parcours guidé, base prête). */
  readonly serieAuDepart: boolean;
}

function Ecran({ porte, fermeId, aujourdhui = jourDuTelephone, utilisateurId, stockage, surOnglet, serieAuDepart, rangement = null, surFermerRangement, surDicter, aMontrer = null }: ProprietesEcran) {
  const [jour] = useState(aujourdhui);
  const [version, setVersion] = useState(0);
  const [saisons, setSaisons] = useState<SaisonPlan[] | null>(() => (porte === null ? null : saisonsEnCache(porte, fermeId)));
  const [saisonId, setSaisonId] = useState<string | null>(() => (saisons === null ? null : (saisonParDefaut(saisons, jour)?.id ?? null)));
  const saison = saisons?.find((s) => s.id === saisonId) ?? null;
  const [lu, setLu] = useState<PlanLu | null>(() => (saison === null || porte === null ? null : planEnCache(porte, fermeId, saison, jour)));
  // T11g : l'instantané du début du plan, lu au premier rendu (synchrone), montré en lecture
  // seule tant qu'aucun plan relu n'est là.
  const [instantane] = useState(() => (lu !== null || utilisateurId === undefined || stockage === null ? null : lireInstantanePlan(stockage, { utilisateurId, fermeId })));
  const surInstantane = lu === null && instantane !== null;
  /** Lecture seule : base pas encore ouverte, ou instantané encore affiché. */
  const lectureSeule = porte === null || surInstantane;
  const montre: PlanLu | null = lu ?? (instantane === null ? null : { plan: instantane.plan, complet: false, totalLignes: instantane.totalLignes });
  const plan = montre?.plan ?? null;
  const [echec, setEchec] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  // T49 : « Planifier une première série » depuis Aujourd'hui : le formulaire s'ouvre à l'arrivée.
  const [formulaire, setFormulaire] = useState<DepartSerie | null>(() => (serieAuDepart && porte !== null ? { sorte: 'creation' } : null));
  const [plantation, setPlantation] = useState(false);
  const [listeFinies, setListeFinies] = useState(false);
  const [CulturesFinies, setCulturesFinies] = useState<ListeFinies | null>(null);
  const [aGerer, setAGerer] = useState<{ readonly plantationId: string; readonly action: ActionPlantation } | null>(null);
  const [annulable, setAnnulable] = useState<(SaisieSerieAnnulable & { readonly titre?: string; readonly numero: number }) | null>(null);
  const numeroAnnulable = useRef(0);
  /** Annulation par le bandeau refusée : ce qui n'a pas pu être défait (message affiché). */
  const [echecAnnulation, setEchecAnnulation] = useState<{ readonly titre: string; readonly texte: string } | null>(null);
  const [vue3d, setVue3d] = useState<EtatVue3d>({ sorte: 'fermee' });
  const [repli3d, setRepli3d] = useState<string | null>(null);
  const defilement = useRef<HTMLDivElement>(null);
  const total = plan?.lignes.length ?? 0;
  const [h] = useState(hauteurDeLigneDuPlan);
  const hauts = useMemo(() => hautsDesLignes(plan?.lignes ?? [], h), [plan, h]);
  const [listeRetards, setListeRetards] = useState(false);
  // T164 : le paysage de l'en-tête vient après le plan.
  const [decor, setDecor] = useState(false);
  /** T164 : la partie du plan à l'écran (px), au pas d'une semaine : les noms des barres y tiennent entiers. */
  const [bords, setBords] = useState<{ readonly de: number; readonly a: number }>({ de: 0, a: Number.MAX_SAFE_INTEGER });
  /** Largeur (px) de la vue du plan, pour ce qui colle à son bord droit ; nulle tant qu'elle n'est pas mesurée. */
  const [largeurVue, setLargeurVue] = useState(largeurConnue);
  const mesure = useRef<Mesure>({ haut: 0, hauteur: hauteurConnue, largeur: largeurConnue });
  // Fenêtre vide au premier rendu : l'effet ci-dessous la remplit aussitôt, avant la peinture.
  const [vue, setVue] = useState<EtatVue>(() => avecPlaces(new Map(), { debut: 0, fin: 0, premiere: 0 }, null));
  /** Puce touchée et position où elle a mené : active tant que le plan n'a pas bougé (fin du plan atteinte). */
  const [touchee, setTouchee] = useState<{ readonly zoneId: string; readonly haut: number } | null>(null);
  const idSaison = useId();

  // Plan complet déjà affiché : une relecture ne repasse jamais par le début (retour en haut).
  // Tenu à jour avant les effets de lecture ci-dessous (les effets passent dans l'ordre).
  const completAffiche = useRef(false);
  useEffect(() => {
    completAffiche.current = lu?.complet === true;
  }, [lu]);

  // Données changées (saisie, synchro) et ferme relue par le cache : on prend le plan relu.
  useEffect(
    () =>
      porte === null
        ? undefined
        : surChangement(porte, fermeId, () => {
            setVersion((v) => v + 1);
          }),
    [porte, fermeId],
  );

  useEffect(() => {
    if (porte === null) return undefined;
    let actif = true;
    obtenirSaisons(porte, fermeId).then(
      (s) => {
        if (!actif) return;
        setSaisons(s);
        setSaisonId((id) => (id !== null && s.some((x) => x.id === id) ? id : (saisonParDefaut(s, jour)?.id ?? null)));
      },
      (erreur: unknown) => {
        console.error('Saisons illisibles', erreur);
        if (actif) setEchec(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, version]);

  // Saison choisie : le plan en cache, sinon son début (premiers emplacements), vite lu ; si le
  // plan complet est déjà à l'écran, il y reste jusqu'à ce que le plan complet relu le remplace.
  useEffect(() => {
    if (saison === null || porte === null) return undefined;
    const enCache = planEnCache(porte, fermeId, saison, jour);
    let actif = true;
    const lecture =
      enCache !== null
        ? Promise.resolve(enCache)
        : completAffiche.current
          ? obtenirPlan(porte, fermeId, saison, jour)
          : obtenirDebutDePlan(porte, fermeId, saison, jour);
    lecture.then(
      (p) => {
        if (actif) setLu(p);
      },
      (erreur: unknown) => {
        console.error('Plan illisible', erreur);
        if (actif) setEchec(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, saison, jour, version]);

  // Début affiché : le plan complet se lit ensuite et le remplace.
  const debutAffiche = lu !== null && !lu.complet && saison !== null && lu.plan.saison.id === saison.id;
  useEffect(() => {
    if (!debutAffiche || porte === null) return undefined;
    let actif = true;
    obtenirPlan(porte, fermeId, saison, jour).then(
      (p) => {
        if (actif) setLu(p);
      },
      (erreur: unknown) => {
        console.error('Plan illisible', erreur);
        if (actif) setEchec(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [debutAffiche, porte, fermeId, saison, jour, version]);

  // T11g : chaque plan relu affiché (saison par défaut) devient l'instantané du prochain
  // lancement : son début seulement, un peu plus tard (rien ne retarde l'affichage).
  const saisonDefaut = saisons === null ? null : (saisonParDefaut(saisons, jour)?.id ?? null);
  // T190 : aucune saison ne couvre aujourd'hui. Dit à l'écran ; une saison finie ne reçoit aucune série d'office.
  const avis = saisons === null ? null : avisSansSaison(saisons, saisons.find((s) => s.id === saisonId) ?? null, jour);
  const finie = avis?.finie === true;
  const texteAvis = avis?.texte;
  /** Instantané pas encore gardé : gardé au démontage s'il n'a pas eu le temps de l'être. */
  const aGarder = useRef<(() => void) | null>(null);
  useEffect(() => {
    aGarder.current = null;
    if (lu === null || utilisateurId === undefined || stockage === null || lu.plan.saison.id !== saisonDefaut) return undefined;
    const garder = () => {
      aGarder.current = null;
      garderInstantanePlan(stockage, { utilisateurId, fermeId }, debutPourInstantane(lu.plan, lu.totalLignes));
    };
    aGarder.current = garder;
    const minuterie = setTimeout(garder, DELAI_INSTANTANE_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [lu, saisonDefaut, utilisateurId, fermeId, stockage]);
  useEffect(
    () => () => {
      aGarder.current?.();
    },
    [],
  );

  // Lignes à dessiner : recalculées au défilement, et quand le plan ou la vue change. T11e :
  // position mémorisée dans l'événement de défilement, taille par un ResizeObserver ; rien n'est
  // lu dans le DOM juste après l'insertion des lignes.
  useLayoutEffect(() => {
    const el = defilement.current;
    const m = mesure.current;
    const maj = (agrandirSeulement: boolean, rapide = false) => {
      const f = fenetre(m, hauts, h);
      const garde = el === null ? null : ligneGardee(el, f, total);
      setVue((v) =>
        v.garde === garde &&
        ((v.debut === f.debut && v.fin === f.fin && v.premiere === f.premiere) ||
          // Taille mesurée plus petite que l'estimation : les lignes en trop restent jusqu'au prochain défilement.
          (agrandirSeulement && v.premiere === f.premiere && f.debut >= v.debut && f.fin <= v.fin))
          ? v
          : avecPlaces(v.places, f, garde, simplesDe(v, f, rapide)),
      );
    };
    maj(false);
    if (el === null) return undefined;
    // Bornes prises au plus étroit : jamais un nom qui dépasse de l'écran.
    const majBords = () => {
      if (m.largeur <= 0) return;
      const x = el.scrollLeft;
      const de = Math.ceil(x / PAS_NOMS_PX) * PAS_NOMS_PX;
      const a = Math.floor(x / PAS_NOMS_PX) * PAS_NOMS_PX + m.largeur - LARGEUR_ETIQUETTE;
      setBords((b) => (b.de === de && b.a === a ? b : { de, a }));
    };
    let arret: ReturnType<typeof setTimeout> | undefined;
    let dernier = -Infinity;
    const completer = () => {
      setVue((v) => (v.simples.size === 0 ? v : { ...v, simples: AUCUNE_SIMPLE }));
    };
    const surDefilement = (e: Event) => {
      const rapide = e.timeStamp - dernier < RAPIDE_MS && Math.abs(el.scrollTop - m.haut) >= RAPIDE_PX;
      dernier = e.timeStamp;
      m.haut = el.scrollTop;
      if (rapide) {
        clearTimeout(arret);
        arret = setTimeout(completer, ARRET_MS);
      }
      maj(false, rapide);
      majBords();
      setTouchee((t) => (t !== null && Math.abs(t.haut - m.haut) > 1 ? null : t));
    };
    el.addEventListener('scroll', surDefilement, { passive: true });
    const surTaille = (hauteur: number, largeur: number) => {
      // Vue cachée (3D ouverte) : taille nulle, on garde la dernière.
      if (hauteur <= 0) return;
      m.hauteur = hauteurConnue = hauteur;
      m.largeur = largeurConnue = largeur;
      setLargeurVue(largeur);
      maj(true);
      majBords();
    };
    const observateur =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entrees) => {
            const r = entrees[entrees.length - 1]?.contentRect;
            if (r !== undefined) surTaille(r.height, r.width);
          });
    observateur?.observe(el);
    const surFenetre = () => {
      maj(false);
    };
    if (observateur === null) addEventListener('resize', surFenetre);
    return () => {
      el.removeEventListener('scroll', surDefilement);
      clearTimeout(arret);
      completer();
      observateur?.disconnect();
      removeEventListener('resize', surFenetre);
    };
  }, [total, hauts, h]);

  // Nouvelle saison affichée : la semaine courante dans la vue, au tiers de la largeur. T11e :
  // écrire scrollLeft juste après le rendu forcerait la mise en page ; on l'écrit dans la
  // première observation d'un ResizeObserver, qui arrive après la mise en page et avant la
  // peinture de la même image (pas de saut visible), avec la largeur qu'il vient de mesurer.
  const saisonAffichee = plan?.saison.id;
  const semaineCourante = plan?.semaineCourante ?? null;
  const nombreSemaines = plan?.semaines.length ?? 0;
  useLayoutEffect(() => {
    const el = defilement.current;
    if (el === null || saisonAffichee === undefined) return undefined;
    const placer = (largeur: number) => {
      // Vue cachée (3D) : largeur nulle, celle de l'écran moins les marges de la coquille.
      const largeurVue = largeur > 0 ? largeur : screen.width - 2 * GOUTTIERE_PX;
      const utile = Math.max(0, largeurVue - LARGEUR_ETIQUETTE);
      // T190 : une saison finie se montre par sa fin (le navigateur borne).
      el.scrollLeft = semaineCourante === null ? (finie ? nombreSemaines * LARGEUR_SEMAINE : 0) : Math.max(0, semaineCourante * LARGEUR_SEMAINE - utile / 3);
    };
    if (typeof ResizeObserver === 'undefined') {
      placer(mesure.current.largeur);
      return undefined;
    }
    const observateur = new ResizeObserver((entrees) => {
      observateur.disconnect();
      placer(entrees[entrees.length - 1]?.contentRect.width ?? 0);
    });
    observateur.observe(el);
    return () => {
      observateur.disconnect();
    };
  }, [saisonAffichee, semaineCourante, finie, nombreSemaines]);

  // Une marque par ouverture de l'écran, quand les premières lignes sont dessinées ; le
  // formulaire d'une série se charge ensuite, au calme (T12 : il s'ouvre alors tout de suite).
  const marquee = useRef(false);
  useEffect(() => {
    if (plan === null || marquee.current) return;
    marquee.current = true;
    performance.mark(MARQUE_PLAN_AFFICHE);
    setTimeout(() => {
      setDecor(true);
    }, 0);
    const precharger = () => {
      chargerFormulaire().catch((erreur: unknown) => {
        console.warn('Formulaire de série non préchargé', erreur);
      });
    };
    const minuterie = setTimeout(precharger, 1_000);
    return () => {
      clearTimeout(minuterie);
    };
  }, [plan]);

  // Message d'échec d'une annulation : affiché DELAI_ANNULATION_MS, ou jusqu'à « OK ».
  useEffect(() => {
    if (echecAnnulation === null) return undefined;
    const minuterie = setTimeout(() => {
      setEchecAnnulation(null);
    }, DELAI_ANNULATION_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [echecAnnulation]);

  // « Annuler » : DELAI_ANNULATION_MS après l'enregistrement d'une série.
  useEffect(() => {
    if (annulable === null) return undefined;
    const minuterie = setTimeout(() => {
      setAnnulable((a) => (a?.numero === annulable.numero ? null : a));
    }, DELAI_ANNULATION_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [annulable]);

  // Appui long sur une case vide (T12) : planche et semaine sous le doigt.
  const appui = useRef<{ readonly x: number; readonly y: number; readonly minuterie: ReturnType<typeof setTimeout> } | null>(null);
  const lacherAppui = useCallback(() => {
    if (appui.current !== null) clearTimeout(appui.current.minuterie);
    appui.current = null;
  }, []);
  useEffect(() => lacherAppui, [lacherAppui]);
  const semainesDuPlan = plan?.semaines ?? AUCUNE_SEMAINE;
  const saisonDuPlan = finie ? null : (plan?.saison.id ?? null);
  const debutDuPlan = plan?.saison.debut ?? '';
  const surPointeurBas = useCallback(
    (e: EvenementPointeur<HTMLDivElement>) => {
      lacherAppui();
      // T11g : instantané (lecture seule) : pas de création.
      if (lectureSeule || !e.isPrimary || e.button > 0 || !(e.target instanceof Element)) return;
      // Sur une barre ou sur l'étiquette (code de la planche) : pas de création.
      if (e.target.closest('[data-testid="barre"], .plan-etiquette') !== null) return;
      const ligne = e.target.closest<HTMLElement>('[data-testid="ligne-plan"][data-sorte="emplacement"]');
      const emplacementId = ligne?.dataset.id;
      if (ligne === null || emplacementId === undefined) return;
      const dx = e.clientX - ligne.getBoundingClientRect().left - LARGEUR_ETIQUETTE_PX;
      if (dx < 0) return;
      const semaine = semainesDuPlan[Math.floor(dx / LARGEUR_SEMAINE_PX)];
      if (semaine === undefined) return;
      const x = e.clientX;
      const y = e.clientY;
      const minuterie = setTimeout(() => {
        appui.current = null;
        setDetail(null);
        setFormulaire({
          sorte: 'creation',
          emplacementId,
          // T190 : la colonne à cheval sur le début de la saison affichée y reste.
          semaine: semaineDansLaSaison(`${String(semaine.annee)}-W${String(semaine.semaine).padStart(2, '0')}`, debutDuPlan),
          ...(saisonDuPlan === null ? {} : { saisonId: saisonDuPlan }),
        });
      }, DELAI_APPUI_LONG_MS);
      appui.current = { x, y, minuterie };
    },
    [lacherAppui, semainesDuPlan, saisonDuPlan, debutDuPlan, lectureSeule],
  );
  const surPointeurBouge = useCallback(
    (e: EvenementPointeur<HTMLDivElement>) => {
      const a = appui.current;
      if (a !== null && Math.hypot(e.clientX - a.x, e.clientY - a.y) > TOLERANCE_APPUI_PX) lacherAppui();
    },
    [lacherAppui],
  );

  const origine = useRef<OrigineFeuille | null>(null);
  const focusARendre = useRef(false);
  const grille = useRef<HTMLDivElement>(null);
  const surBarre = useCallback((ligne: LigneEmplacementPlan, barre: BarrePlan) => {
    origine.current = { sorte: 'plan', ligneId: ligne.id, occupationId: barre.occupationId };
    setDetail({ sorte: 'serie', ligne, barre });
  }, []);
  const surConflits = useCallback((ligne: LigneEmplacementPlan) => {
    origine.current = { sorte: 'plan', ligneId: ligne.id, occupationId: null };
    setDetail({ sorte: 'conflits', ligne });
  }, []);
  const fermerRetards = useCallback(() => {
    setListeRetards(false);
  }, []);
  const surAlerte = useCallback((ligne: LigneEmplacementPlan, barre: BarrePlan) => {
    origine.current = { sorte: 'alerte' };
    setListeRetards(false);
    setDetail({ sorte: 'serie', ligne, barre });
  }, []);
  const fermerDetail = useCallback(() => {
    focusARendre.current = true;
    setDetail(null);
  }, []);
  // Feuille fermée (« Fermer » ou Échap) : le focus revient à ce qui l'a ouverte (T11b).
  useLayoutEffect(() => {
    if (detail !== null || !focusARendre.current) return;
    focusARendre.current = false;
    const o = origine.current;
    origine.current = null;
    if (o !== null && grille.current !== null) cibleDuFocus(grille.current, o).focus({ preventScroll: true });
  }, [detail]);
  /** T160 : le détail fermé de lui-même (sa culture a quitté le plan) : dit au lecteur d'écran, et le focus revient de même. */
  const [disparu, setDisparu] = useState<Detail | null>(null);
  useLayoutEffect(() => {
    if (disparu === null || grille.current === null || document.activeElement !== document.body) return;
    cibleDuFocus(grille.current, origine.current ?? { sorte: 'alerte' }).focus({ preventScroll: true });
    origine.current = null;
  }, [disparu]);
  const modifierSerie = useCallback((serieId: string) => {
    setDetail(null);
    setFormulaire({ sorte: 'modification', serieId });
  }, []);
  // T49 : parcours guidé (lu après l'affichage, seulement si l'appli sait changer d'onglet).
  const demarrage = useDemarrage(porte, fermeId, surOnglet !== undefined);
  const ouvrirPlantation = useCallback(() => {
    setPlantation(true);
  }, []);
  /** T157 : ce qu'un geste d'arrachage a fait : annulable, ou seulement dit. */
  const direNote = useCallback((note: NoteFaite | null, dejaNote: string) => {
    if (note === null) setEchecAnnulation({ titre: 'Déjà noté', texte: dejaNote });
    else if (note.rienDeNouveau === true) setEchecAnnulation({ titre: note.titre, texte: note.texte });
    else {
      setEchecAnnulation(null);
      numeroAnnulable.current++;
      setAnnulable({ ...note, numero: numeroAnnulable.current });
    }
  }, []);
  const direRetablie = useCallback((note: NoteFaite) => { direNote(note, ''); }, [direNote]);
  /** T174 : la ferme a des cultures abandonnées : le journal dira si l'une a été plantée. Regardé une fois le plan complet. */
  const [abandonnees, setAbandonnees] = useState(false);
  const planComplet = lu?.complet === true;
  useEffect(() => {
    if (porte === null || !planComplet) return undefined;
    return porte.surveiller({ sql: "SELECT 1 FROM serie WHERE ferme_id = ? AND statut = 'abandonnee' AND supprime_le IS NULL LIMIT 1", parametres: [fermeId], tables: ['serie'] }, (l) => {
      setAbandonnees(l.length > 0);
    });
  }, [porte, fermeId, planComplet]);
  /** T157 : culture finie que rien ne dit plantée : « Arraché ? » demande d'abord. */
  const [jamaisNotee, setJamaisNotee] = useState<ProprietesPlantationJamaisNotee['culture'] | null>(null);
  /** T157 : « Arraché ? » : un tap, daté du jour, dix secondes pour annuler ; la date se corrige ensuite dans le détail. */
  const arracher = useCallback(
    (p: { readonly serieId: string; readonly plancheId: string; readonly code: string; readonly libelle: string }) => {
      if (porte === null) return;
      setEchecAnnulation(null);
      // Finie d'après le plan : le journal seul dit si elle a été plantée, comme pour la liste ; sinon la question se pose.
      const ligne = plan?.lignes.find((l) => l.id === p.plancheId);
      const barre = ligne?.sorte !== 'emplacement' ? undefined : [...ligne.barres, ligne.encore, ...(ligne.encoreAussi ?? [])].find((b) => b?.serieId === p.serieId);
      const douteuse = barre?.aVerifier === true && barre.au !== null ? { ...p, du: barre.du, fin: barre.au } : null;
      const agir = async (): Promise<void> => {
        const journal = douteuse === null ? null : await import('./finies-journal.ts');
        if (douteuse !== null && (await journal?.jamaisPlantee(porte, fermeId, p.serieId, p.plancheId)) === true) {
          const indice = await journal?.indiceDe(porte, fermeId, aujourdhui(), p.serieId);
          setJamaisNotee({ ...douteuse, ...(indice === undefined ? {} : { indice }) });
        } else direNote(await (await import('./arrachage-serie.ts')).arracherPlanche(porte, fermeId, aujourdhui(), p), `${p.libelle} · ${p.code} : l’arrachage était déjà noté.`);
      };
      agir().catch((erreur: unknown) => {
        console.error('Arrachage non noté', erreur);
        setEchecAnnulation({ titre: 'Rien n’a été noté', texte: `${p.libelle} · ${p.code} : réessayez.` });
      });
    },
    [porte, fermeId, aujourdhui, plan, direNote],
  );
  const fermerJamaisNotee = useCallback(() => {
    setJamaisNotee(null);
  }, []);
  const ouvrirFinies = useCallback(() => {
    setListeFinies(true);
    import('./CulturesFinies.tsx').then(
      (m) => {
        setCulturesFinies(() => m.CulturesFinies);
      },
      (erreur: unknown) => {
        console.error('Liste des cultures finies non chargée', erreur);
        setListeFinies(false);
        setEchecAnnulation({ titre: 'La liste ne s’ouvre pas', texte: 'Réessayez avec du réseau.' });
      },
    );
  }, []);
  const fermerFinies = useCallback(() => {
    setListeFinies(false);
  }, []);
  const nouvelleSerie = useCallback(() => {
    setFormulaire({ sorte: 'creation', ...(saisonId === null || finie ? {} : { saisonId }) });
  }, [saisonId, finie]);
  /** Étape du parcours : la série s'ouvre ici, le reste dans l'onglet Ferme. */
  const allerA = (c: CibleDemarrage) => {
    if (c === 'serie') {
      if (!lectureSeule) nouvelleSerie();
    } else if (surOnglet !== undefined) allerVers(c, surOnglet);
  };
  const fermerFormulaire = useCallback(() => {
    setFormulaire(null);
  }, []);
  // T119 : « Planter ici » depuis la 3D : le même formulaire, prérempli ; la 3D reste montée dessous.
  const planterIci = useCallback((d: { readonly emplacementId: string; readonly semaine?: string; readonly saisonId: string; readonly quantite?: number; readonly positionM?: number }) => {
    // T190 : la semaine montrée d'une saison finie n'est pas un choix.
    const dite = d.semaine === undefined ? d : { ...d, semaine: semaineDansLaSaison(d.semaine, debutDuPlan) };
    setFormulaire({ sorte: 'creation', ...demandeSansPasse(dite, finie) });
  }, [finie, debutDuPlan]);
  const dicterIci = useCallback((id: string) => {
    const l = plan?.lignes.find((x) => x.sorte === 'emplacement' && x.id === id);
    if (l?.sorte !== 'emplacement') return;
    const zone = plan?.lignes.find((x) => x.sorte !== 'emplacement' && x.id === (l.chapelleId ?? l.zoneId));
    surDicter?.({ id, nom: zone === undefined || zone.sorte === 'emplacement' ? l.code : `${zone.nom} ${l.code}` });
  }, [plan, surDicter]);
  const surEnregistree = useCallback((saisie: SaisieSerieAnnulable) => {
    numeroAnnulable.current++;
    setAnnulable({ texte: saisie.texte, annuler: () => saisie.annuler(), numero: numeroAnnulable.current });
  }, []);
  const annuler = useCallback((a: SaisieSerieAnnulable & { readonly titre?: string; readonly numero: number }) => {
    setAnnulable((x) => (x?.numero === a.numero ? null : x));
    setEchecAnnulation(null);
    a.annuler().then(
      (laisse) => {
        if (laisse !== null && typeof laisse !== 'string') setEchecAnnulation({ titre: 'Annulé, compté autrement', texte: laisse.converti });
        else if (laisse !== null) setEchecAnnulation({ titre: 'Annulation incomplète', texte: `${a.texte} : ${laisse}.` });
      },
      (erreur: unknown) => {
        console.error('Annulation impossible', erreur);
        setEchecAnnulation({
          titre: 'Annulation impossible',
          // Avec un titre à elle : une plantation, sans historique à l'écran.
          texte: phraseDUnite(erreur) ?? (a.titre === undefined ? `${a.texte} reste enregistrée telle quelle. Réessaie depuis l’historique de la série.` : `${a.texte} : rien n’a été défait. Touchez la culture dans Planches pour la corriger.`),
        });
      },
    );
  }, []);

  // Vue 3D (T27) : sans WebGL, rien n'est téléchargé et la 2D reste, avec un message.
  const ouvrir3d = useCallback(() => {
    setRepli3d(null);
    if (!webglDisponible()) {
      setRepli3d(REPLI_SANS_WEBGL);
      return;
    }
    setVue3d((v) => (v.sorte === 'fermee' ? { sorte: 'chargement' } : v));
    chargerVue3d().then(
      (m) => {
        performance.mark(MARQUE_MODULE_3D);
        setVue3d((v) => (v.sorte === 'chargement' ? { sorte: 'ouverte', Vue: m.Vue3d } : v));
      },
      (erreur: unknown) => {
        console.error('Vue 3D non chargée', erreur);
        setVue3d({ sorte: 'fermee' });
        setRepli3d(REPLI_CHARGEMENT);
      },
    );
  }, []);
  // T28f : « Modifier le plan » (gérant) ouvre l'éditeur de placement, par le chargeur d'EcranFerme (une seule façon
  // de l'ouvrir), importé au tap, jamais au démarrage. Le plan se relit à chaque écriture (surChangement) : la 3D
  // montre le placement enregistré au retour.
  const [gerant, setGerant] = useState(false);
  useEffect(() => {
    if (utilisateurId === undefined || porte === null) return undefined;
    return porte.surveiller<string>(
      {
        sql: "SELECT role FROM membre WHERE ferme_id = ? AND utilisateur_id = ? AND etat = 'accepte' AND supprime_le IS NULL",
        parametres: [fermeId, utilisateurId],
        tables: ['membre'],
        convertir: (l) => (typeof l.role === 'string' ? l.role : ''),
      },
      (roles) => {
        setGerant(roles.includes('gerant'));
      },
    );
  }, [porte, fermeId, utilisateurId]);
  const [EditeurPlacement, setEditeurPlacement] = useState<EditeurPlacementCharge | null>(null);
  // T91 : « À placer » ouvre l'éditeur sur la zone, en modification (le gérant seul le voit).
  const [zoneOuverte, setZoneOuverte] = useState<string | undefined>(undefined);
  const modifierPlan = useCallback((zoneId?: string) => {
    setZoneOuverte(zoneId);
    import('../ferme/EcranFerme.tsx')
      .then((m) => m.chargerPlacement())
      .then(
        ({ EditeurPlacement: composant }) => {
          setEditeurPlacement(() => composant);
        },
        (erreur: unknown) => {
          console.error('Éditeur de placement introuvable', erreur);
        },
      );
  }, []);
  // Focus rendu à la fermeture de l'éditeur (T28g) : posé après le rendu, sur le « Modifier le plan » du moment, sinon la toile.
  const rendreFocus = useRef(false);
  useLayoutEffect(() => {
    if (EditeurPlacement !== null || !rendreFocus.current) return;
    rendreFocus.current = false;
    (document.querySelector<HTMLElement>('[data-testid="modifier-plan"]') ?? document.querySelector<HTMLElement>('[data-testid="toile-3d"]'))?.focus();
  }, [EditeurPlacement]);
  // T61 : un rangement à montrer ouvre la 3D sans attendre « Voir en 3D ».
  // Ouverture différée d'un tour (comme un tap) : l'effet ne pose aucun état lui-même.
  useEffect(() => {
    if (rangement === null && aMontrer === null) return undefined;
    const id = setTimeout(ouvrir3d, 0);
    return () => {
      clearTimeout(id);
    };
  }, [rangement, aMontrer, ouvrir3d]);
  const fermer3d = useCallback(() => {
    setVue3d({ sorte: 'fermee' });
    surFermerRangement?.();
  }, [surFermerRangement]);
  const echec3d = useCallback((message: string) => {
    setVue3d({ sorte: 'fermee' });
    setRepli3d(message);
  }, []);

  // T120 : la 3D passe d'une saison à l'autre et propose de créer celle qui manque.
  const temps3d = useMemo(
    () => ({ saisons: saisons ?? [], surVoirSaison: setSaisonId, ...(texteAvis === undefined ? {} : { avis: { texte: texteAvis, finie } }), ...(surOnglet === undefined ? {} : { surCreerSaison: () => { allerVers('saisons', surOnglet); } }) }),
    [saisons, surOnglet, texteAvis, finie],
  );

  const lignesVisibles = useMemo(() => {
    if (plan === null) return [];
    const r: { ligne: LignePlan; index: number; place: number }[] = [];
    const ajouter = (i: number) => {
      const ligne = plan.lignes[i];
      // Place négative en secours : jamais celle d'une autre ligne.
      if (ligne !== undefined) r.push({ ligne, index: i, place: vue.places.get(i) ?? -1 - i });
    };
    // Ligne focalisée sortie de la fenêtre : dessinée à sa place dans l'ordre du plan.
    const garde = vue.garde;
    if (garde !== null && garde < vue.debut) ajouter(garde);
    for (let i = vue.debut; i < Math.min(vue.fin, plan.lignes.length); i++) ajouter(i);
    if (garde !== null && garde >= vue.fin) ajouter(garde);
    return r;
  }, [plan, vue]);

  // Maquette (T11e) : zones du plan, zone active, culture la plus en retard.
  const zonesPlan = useMemo(() => (plan === null ? null : zonesDuPlan(plan.lignes)), [plan]);
  // Plan complet seulement : le compte des retards et les mètres libres ne sont jamais ceux du début.
  const aRetard = useMemo(() => (plan === null || lu?.complet !== true ? null : retards(plan.lignes, jour)), [plan, lu, jour]);
  const libres = useMemo(() => (plan === null || lu?.complet !== true ? null : metresLibres(plan.lignes)), [plan, lu]);
  const resumes = useMemo(() => new Map(lu?.complet === true ? (zonesPlan?.zones ?? []).map((z) => [z.id, surtitreZone(z)] as const) : []), [zonesPlan, lu]);
  const planterSurPlanche = useCallback(
    (emplacementId: string) => {
      // T190 : saison finie, le formulaire choisit ; sinon la semaine en cours, ramenée dans la saison affichée.
      const s = finie || semaineCourante === null ? undefined : semainesDuPlan[semaineCourante];
      setFormulaire({ sorte: 'creation', emplacementId, ...(s === undefined ? {} : { semaine: semaineDansLaSaison(`${String(s.annee)}-W${String(s.semaine).padStart(2, '0')}`, debutDuPlan) }), ...(saisonDuPlan === null ? {} : { saisonId: saisonDuPlan }) });
    },
    [finie, semaineCourante, semainesDuPlan, saisonDuPlan, debutDuPlan],
  );
  // Montrée dès l'instantané (elle ne pousse pas le plan sous le doigt) ; comptée une fois le plan complet.
  const finies = useMemo(() => (plan === null ? AUCUNE_FINIE : culturesFinies(plan.lignes)), [plan]);
  const zoneVue = Math.max(0, zonesPlan?.zoneDeLigne[vue.premiere] ?? 0);
  const indexTouchee = touchee === null ? -1 : (zonesPlan?.zones.findIndex((z) => z.id === touchee.zoneId) ?? -1);
  const zoneActive = indexTouchee >= 0 ? indexTouchee : zoneVue;
  const allerAZone = useCallback((index: number) => {
    const el = defilement.current;
    const zone = zonesPlan?.zones[index];
    if (el === null || zone === undefined) return;
    el.scrollTop = hauts[zone.ligne] ?? 0;
    // Fin du plan : la zone ne peut pas monter tout en haut ; sa puce reste active là où le plan s'arrête.
    setTouchee({ zoneId: zone.id, haut: el.scrollTop });
  }, [zonesPlan, hauts]);

  // T154 : le détail ouvert suit le plan relu (une correction à l'instant, une synchro), jamais une barre d'avant.
  // T160 : une culture se suit par son identifiant : déplacée sur une autre planche, son détail l'y suit.
  const detailRelu = useMemo(() => (detail === null || plan === null ? null : relireDetail(detail, plan.lignes)), [detail, plan]);
  const detailMontre = detailRelu ?? detail;
  // T11h, T160 : ouvert sur l'instantané, le détail reste ouvert quand le plan relu arrive, et le suit. Il ne se ferme
  // que si la culture (ou le conflit) n'y est plus : le début du plan ne le dit que pour ses planches, le plan complet tranche.
  const [departInstantane, setDepartInstantane] = useState(surInstantane);
  if (departInstantane && lu?.complet === true) {
    setDepartInstantane(false);
    if (detail !== null && detailRelu === null) {
      setDetail(null);
      setDisparu(detail);
    }
  }
  // Disparue ensuite (synchro), elle ne se ferme pas sous les yeux de qui la lit : la feuille le dit (T11b, T160).
  const plusAuPlan = detail !== null && detailRelu === null && lu?.complet === true;
  /** Rien ne s'écrit d'après une barre de l'instantané pas encore relue, ou qui n'est plus au plan. */
  const detailFige = lectureSeule || detailRelu === null;
  const gerer = (barre: BarrePlan, action: ActionPlantation): void => {
    if (barre.plantationId !== null) setAGerer({ plantationId: barre.plantationId, action });
  };
  /** T168 : « Annuler » au bandeau, qui reste après la fiche. */
  const rendementGarde = (garde: { readonly texte: string; annuler(): Promise<string | null> }): void => {
    fermerDetail();
    numeroAnnulable.current++;
    setAnnulable({ titre: 'Rendement gardé', texte: garde.texte, annuler: () => garde.annuler(), numero: numeroAnnulable.current });
  };
  const arrachage: ProprietesDetailSerie['arrachage'] =
    porte === null || lectureSeule
      ? null
      : {
          surArracher: (ligne, barre) => {
            if (barre.serieId === null) return;
            fermerDetail();
            arracher({ serieId: barre.serieId, plancheId: ligne.id, code: ligne.code, libelle: barre.libelle });
          },
          note: (ligne, barre) =>
            barre.serieId !== null && (
              <Suspense fallback={null}>
                <ArrachageNote key={barre.occupationId} porte={porte} fermeId={fermeId} aujourdhui={aujourdhui()} serieId={barre.serieId} plancheId={ligne.id} date={barre.arracheeLe ?? null} depuis={barre.du} surFait={fermerDetail} />
              </Suspense>
            ),
        };
  /** T142 : la confirmation nomme les planches (chargée à la demande) ; null en lecture seule. */
  const confirmerSuppression =
    porte === null || lectureSeule
      ? null
      : (barre: BarrePlan, surGarder: () => void) =>
          barre.plantationId !== null && (
            <Suspense fallback={null}>
              <SupprimerPlantation
                porte={porte}
                fermeId={fermeId}
                plantationId={barre.plantationId}
                nom={nomPlantation(barre)}
                aujourdhui={jour}
                surGarder={surGarder}
                surSupprimee={(defaire) => {
                  fermerDetail();
                  numeroAnnulable.current++;
                  setAnnulable({ titre: 'Plantation supprimée', texte: nomPlantation(barre), annuler: defaire, numero: numeroAnnulable.current });
                }}
              />
            </Suspense>
          );

  if (echec) {
    return (
      <p role="alert" className="attente">
        Le plan n’a pas pu se lire sur ce téléphone. Rechargez l’appli ; si cela recommence, signalez-le.
      </p>
    );
  }
  // T11g : base pas encore ouverte et aucun instantané de cette ferme : on le dit.
  if (porte === null && !surInstantane) return <p className="attente">Ouverture des données de ce téléphone…</p>;
  if (saisons !== null && saisons.length === 0) {
    if (surOnglet === undefined) return <p className="attente">Aucune saison dans cette ferme pour l’instant : le plan s’affichera dès qu’il y en aura une.</p>;
    // T49 : le dire, et y mener.
    return (
      <div className="plan plan-demarrage">
        {demarrage !== null && <BandeauDemarrer etat={demarrage} fermeId={fermeId} surAller={allerA} />}
        <EtatVide
          texte="Aucune saison dans cette ferme pour l’instant. Une saison regroupe les séries d’une année : créez-la, le plan des planches s’affichera ici."
          bouton="Créer la saison"
          surTap={() => {
            allerVers('saisons', surOnglet);
          }}
        />
        {formulaire !== null && porte !== null && (
          <Suspense fallback={null}>
            <FormulaireSerie porte={porte} fermeId={fermeId} utilisateurId={utilisateurId} depart={formulaire} aujourdhui={() => jour} surFermer={fermerFormulaire} surEnregistree={surEnregistree} />
          </Suspense>
        )}
      </div>
    );
  }
  const sansPlanche = surOnglet !== undefined && lu?.complet === true && !lu.plan.lignes.some((l) => l.sorte === 'emplacement');

  const semaines = plan?.semaines ?? AUCUNE_SEMAINE;
  const largeur = LARGEUR_ETIQUETTE + semaines.length * LARGEUR_SEMAINE;
  // Début du plan affiché : une ligne de plus dit que la suite arrive, et la hauteur du plan
  // complet est réservée (le défilement ne bute pas sur la fin du début).
  const suite = montre !== null && !montre.complet;
  /** Hauteur des lignes lues ; les autres sont réservées à leur hauteur courante. */
  const lues = hauts[total] ?? 0;
  const hauteur = HAUTEUR_ENTETE + lues + Math.max((suite ? 1 : 0), (montre?.totalLignes ?? 0) - total) * h;
  // La 2D reste montée sous la 3D (défilement et lignes visibles intacts au retour).
  const en3d = vue3d.sorte === 'ouverte' && plan !== null;
  return (
    <div className={en3d ? 'plan plan-en-3d' : 'plan'}>
      <div aria-hidden="true" className="plan-decor" data-decor={decor && !en3d ? 'oui' : undefined} />
      {!en3d && demarrage !== null && surOnglet !== undefined && <BandeauDemarrer etat={demarrage} fermeId={fermeId} surAller={allerA} />}
      {!en3d && avis !== null && surOnglet !== undefined && (
        <div data-testid="sans-saison" className="plan-sans-saison">
          <EtatVide
            texte={avis.texte}
            bouton="Créer la saison"
            surTap={() => {
              allerVers('saisons', surOnglet);
            }}
          />
        </div>
      )}
      {!en3d && sansPlanche && (
        <EtatVide
          texte="Aucune planche dans cette ferme pour l’instant : ajoutez une zone et ses planches, elles s’afficheront ici."
          bouton="Ajouter des planches"
          surTap={() => {
            allerA('zones');
          }}
        />
      )}
      <div className="plan-tete zone-entete">
        <div className="plan-outils">
          <label htmlFor={idSaison}>Saison</label>
          <select
            id={idSaison}
            disabled={lectureSeule}
            value={surInstantane ? instantane.plan.saison.id : (saisonId ?? '')}
            onChange={(e) => {
              setSaisonId(e.target.value);
            }}
          >
            {(surInstantane ? [instantane.plan.saison] : (saisons ?? [])).map((s) => (
              <option key={s.id} value={s.id}>
                {s.nom}
              </option>
            ))}
          </select>
          {!en3d && (
            <button type="button" className="plan-perenne" aria-label="Culture pérenne" disabled={lectureSeule} onClick={ouvrirPlantation}>
              Pérenne
            </button>
          )}
          {!en3d && (
            <button
              type="button"
              data-testid="voir-en-3d"
              className="plan-voir-3d"
              disabled={plan === null || lectureSeule}
              aria-busy={vue3d.sorte === 'chargement'}
              onClick={ouvrir3d}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9" />
              </svg>
              <span className="plan-outil-texte">Voir en 3D</span>
            </button>
          )}
        </div>
        {!en3d && zonesPlan !== null && zonesPlan.zones.length > 0 && (
          <BandeZones zones={zonesPlan.zones} actif={Math.min(zoneActive, zonesPlan.zones.length - 1)} surPuce={allerAZone} />
        )}
      </div>
      {!en3d && finies.length > 0 && (
        <LigneFinies
          finies={finies}
          zone={zonesPlan?.zones[Math.min(zoneActive, zonesPlan.zones.length - 1)]?.id ?? null}
          compte={lu?.complet === true && !lectureSeule}
          surOuvrir={ouvrirFinies}
        />
      )}
      {repli3d !== null && (
        <p data-testid="repli-2d" role="status" className="plan-repli-3d">
          {repli3d}
        </p>
      )}
      {en3d && porte !== null && <vue3d.Vue plan={plan} surRetour={fermer3d} surEchec={echec3d} gerant={gerant} surModifierPlan={modifierPlan} porte={porte} fermeId={fermeId} utilisateurId={utilisateurId} rangement={rangement} surPlanter={gerant && !lectureSeule ? planterIci : undefined} surArracher={lectureSeule ? undefined : arracher} surDicter={surDicter === undefined ? undefined : dicterIci} aMontrer={aMontrer} temps={temps3d} {...(surFermerRangement === undefined ? {} : { surFermerRangement })} />}
      {EditeurPlacement !== null && utilisateurId !== undefined && porte !== null && (
        <EditeurPlacement
          key={fermeId}
          porte={porte}
          fermeId={fermeId}
          utilisateurId={utilisateurId}
          invitationDemo={DEMO}
          {...(zoneOuverte === undefined ? {} : { zoneInitiale: zoneOuverte, modificationInitiale: true })}
          surFermer={() => {
            rendreFocus.current = true;
            setZoneOuverte(undefined);
            setEditeurPlacement(null);
          }}
        />
      )}
      <div data-testid="plan-defilement" ref={defilement} className="plan-defilement" hidden={en3d}>
        <div
          ref={grille}
          tabIndex={-1}
          className="plan-grille"
          style={{ width: largeur, height: hauteur, '--ligne': `${String(h)}px`, ...(largeurVue > 0 ? { '--vue': `${String(largeurVue)}px` } : {}) } as CSSProperties}
          onPointerDown={surPointeurBas}
          onPointerMove={surPointeurBouge}
          onPointerUp={lacherAppui}
          onPointerCancel={lacherAppui}
          onPointerLeave={lacherAppui}
          onContextMenu={(e) => {
            // L'appui long crée une série : pas de menu du navigateur sur les lignes.
            if (e.target instanceof Element && e.target.closest('[data-testid="ligne-plan"]') !== null) e.preventDefault();
          }}
        >
          <EnteteSemaines semaines={semaines} courante={semaineCourante} largeur={largeur} />
          {semaineCourante !== null && (
            <div
              data-testid="semaine-courante"
              aria-hidden="true"
              className="plan-repere"
              style={{ left: LARGEUR_ETIQUETTE + (semaineCourante + 0.5) * LARGEUR_SEMAINE - 1, height: hauteur - HAUTEUR_ENTETE }}
            />
          )}
          {lignesVisibles.map(({ ligne, index, place }) => (
            <Ligne
              key={place}
              ligne={ligne}
              index={index}
              haut={hauts[index] ?? 0}
              h={(hauts[index + 1] ?? 0) - (hauts[index] ?? 0)}
              jour={jour}
              libre={ligne.sorte === 'zone' ? libres?.get(ligne.id) : undefined}
              resume={ligne.sorte === 'zone' ? resumes.get(ligne.id) : undefined}
              simple={vue.simples.has(index)}
              vueDe={bords.de}
              vueA={bords.a}
              surBarre={surBarre}
              surConflits={surConflits}
              surPlanter={lectureSeule ? null : planterSurPlanche}
            />
          ))}
          {suite && (
            <p className="plan-suite" style={{ transform: `translateY(${String(HAUTEUR_ENTETE + lues)}px)` }}>
              Lecture des autres planches…
            </p>
          )}
        </div>
      </div>
      {/* T174 : lu après le plan, il prend sa hauteur au bas du plan : au-dessus, il pousserait les boutons sous le doigt. */}
      {!en3d && abandonnees && porte !== null && !lectureSeule && (
        <Suspense fallback={null}>
          <PlanteesRetirees porte={porte} fermeId={fermeId} aujourdhui={jour} surNote={direRetablie} />
        </Suspense>
      )}
      <div className="plan-bas">
        {!en3d && <Legende aVerifier={finies.length > 0} />}
        <div className="plan-bas-actions">
          {/* T164 : « jamais un faux zéro » : le bouton garde sa place pendant la lecture, et disparaît s'il n'y a rien. */}
          {!en3d && (aRetard === null || aRetard.length > 0) && (
            <button
              type="button"
              data-testid="plan-alerte"
              className="plan-retards-bouton"
              disabled={aRetard === null}
              style={aRetard === null ? { visibility: 'hidden' } : undefined}
              onClick={() => {
                setListeRetards(true);
              }}
            >
              {String(aRetard?.length ?? 0)} en retard
            </button>
          )}
          <button type="button" className="plan-nouvelle" disabled={lectureSeule} onClick={nouvelleSerie}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Nouvelle série
          </button>
        </div>
      </div>
      {listeRetards && aRetard !== null && (
        <Feuille titre="Cultures en retard" surFermer={fermerRetards}>
          <ListeRetards liste={aRetard} aujourdhui={jour} surOuvrir={surAlerte} />
        </Feuille>
      )}
      <p aria-live="polite" className="plan-annonce">
        {disparu === null ? '' : disparu.sorte === 'serie' ? `${disparu.barre.libelle}, ${disparu.ligne.code} : cette culture n’est plus au plan.` : `${disparu.ligne.code} : plus aucun conflit.`}
      </p>
      {detailMontre?.sorte === 'serie' && <DetailSerie ligne={detailMontre.ligne} barre={detailMontre.barre} disparue={plusAuPlan} aujourdhui={jour} surFermer={fermerDetail} surModifier={detailFige ? null : modifierSerie} surGerer={detailFige ? null : gerer} arrachage={detailFige ? null : arrachage} confirmerSuppression={detailFige ? null : confirmerSuppression} recolte={(serieId) =>
        porte === null ? null : (
          <Suspense fallback={null}>
            <RecolteSerie porte={porte} fermeId={fermeId} serieId={serieId} aujourdhui={jour} surGarde={detailFige ? null : rendementGarde} />
          </Suspense>
        )} />}
      {detailMontre?.sorte === 'conflits' && <DetailConflits ligne={detailMontre.ligne} disparus={plusAuPlan} surFermer={fermerDetail} />}
      {listeFinies && porte !== null && !lectureSeule && (
        <Feuille titre="Cultures finies, arrachage pas noté" surFermer={fermerFinies}>
          {CulturesFinies === null ? (
            <p role="status">Lecture de vos saisies…</p>
          ) : (
            <CulturesFinies
              porte={porte}
              fermeId={fermeId}
              aujourdhui={aujourdhui()}
              finies={finies}
              zoneId={zonesPlan?.zones[zoneActive]?.id ?? null}
              surNote={(note) => {
                fermerFinies();
                direNote(note, 'Ces arrachages l’étaient déjà. Une récolte notée après ? Touchez la culture pour corriger la date.');
              }}
            />
          )}
        </Feuille>
      )}
      {jamaisNotee !== null && porte !== null && (
        <Feuille titre="Plantation jamais notée" surFermer={fermerJamaisNotee}>
          <Suspense fallback={null}>
            <PlantationJamaisNotee
              porte={porte}
              fermeId={fermeId}
              aujourdhui={aujourdhui()}
              culture={jamaisNotee}
              surNote={(note) => {
                fermerJamaisNotee();
                direNote(note, `${jamaisNotee.libelle} · ${jamaisNotee.code} : une saisie vient d’être notée ailleurs.`);
              }}
            />
          </Suspense>
        </Feuille>
      )}
      {formulaire !== null && porte !== null && (
        <Suspense fallback={null}>
          <FormulaireSerie porte={porte} fermeId={fermeId} utilisateurId={utilisateurId} depart={formulaire} aujourdhui={() => jour} surFermer={fermerFormulaire} surEnregistree={surEnregistree} />
        </Suspense>
      )}
      {aGerer !== null && porte !== null && (
        <Suspense fallback={null}>
          <GererPlantation
            porte={porte}
            plantationId={aGerer.plantationId}
            action={aGerer.action}
            aujourdhui={jour}
            surFermer={() => {
              setAGerer(null);
            }}
            surFait={(f) => {
              setAGerer(null);
              fermerDetail();
              numeroAnnulable.current++;
              setAnnulable({ ...f, numero: numeroAnnulable.current });
            }}
          />
        </Suspense>
      )}
      {plantation && porte !== null && (
        <Suspense fallback={null}>
          <EcranPlantation
            porte={porte}
            fermeId={fermeId}
            aujourdhui={() => jour}
            surFermer={() => {
              setPlantation(false);
            }}
          />
        </Suspense>
      )}
      {annulable !== null && (
        <div key={annulable.numero} data-testid="saisie-annulable" data-saisie-en-cours="oui" role="status" className="plan-bandeau">
          <span className="plan-bandeau-texte">
            <strong>{annulable.titre ?? 'Série enregistrée'}</strong>
            <span>{annulable.texte}</span>
          </span>
          <button
            type="button"
            className="plan-bandeau-annuler"
            onClick={() => {
              annuler(annulable);
            }}
          >
            Annuler
          </button>
          <span aria-hidden="true" className="plan-bandeau-temps" />
        </div>
      )}
      {echecAnnulation !== null && annulable === null && (
        <div role="alert" className="plan-bandeau plan-bandeau-echec">
          <span className="plan-bandeau-texte">
            <strong>{echecAnnulation.titre}</strong>
            <span>{echecAnnulation.texte}</span>
          </span>
          <button
            type="button"
            className="plan-bandeau-annuler"
            onClick={() => {
              setEchecAnnulation(null);
            }}
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}
