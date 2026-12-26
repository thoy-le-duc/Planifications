/**
 * Saisir un traitement au champ (T52, règle 2), depuis Aujourd'hui : la culture, puis un seul
 * écran (emplacements cochés par défaut, produit, date du jour, dose, surface calculée, cible,
 * opérateur), « Enregistrer ». Chargé à la demande (morceau à part) ; reçoit la porte, tout marche
 * hors ligne. Saisie manuelle (principe 3) : écrite au tap, « Annuler ce traitement » reste
 * possible tant que le dialogue est ouvert, puis depuis le registre (onglet Ferme).
 *
 * La dose au-dessus de la dose maximale du produit est dite (avertissement), jamais bloquée.
 *
 * Délai avant récolte (T76) : un champ du formulaire, seule source du DAR figé dans le traitement.
 * Produit venu d'e-phy (son AMM est dans le catalogue) : prérempli du DAR de l'usage de LA culture
 * traitée s'il est unique ; usages de DAR différents : l'utilisateur choisit ; aucun usage :
 * avertissement « non homologué » (non bloquant), DAR à saisir ; DAR absent d'e-phy (Q47) : vide,
 * jamais deviné. Produit sans N° AMM : DAR de la fiche. Produit dont l'AMM n'est pas dans le
 * catalogue chargé (retiré d'un catalogue plus récent, ou tapé à la main) : DAR de la fiche et avis
 * « AMM inconnu d'e-phy » (non bloquant, T79) : il a pu être fixé pour une autre culture.
 * Produit avec N° AMM et catalogue en chargement : champ vide et avis « chargement d'e-phy… » ;
 * après un échec : champ vide, avis « e-phy indisponible » (non bloquant) et bouton « Réessayer »
 * (le dialogue ne retente pas seul, T79) ; jamais le DAR de la fiche, qui peut être celui d'une autre culture.
 *
 * Plusieurs cultures (T78) : cases « Cultures traitées » ; produit, date, dose, cible et opérateur
 * communs ; pour chaque culture cochée, ses emplacements, son DAR (règle ci-dessus appliquée à
 * CETTE culture) et sa surface. Le cœur (detailsLotTraitement) juge les DAR, tout ou rien ; un
 * événement par culture, en une transaction ; « Annuler ce traitement » annule tout le lot.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { avertissementDose, DAR_MAX_JOURS, detailsLotTraitement, jourMois, surfaceEmplacements } from '@planif/core';
import type { CatalogueEphy } from '@planif/core/ephy';
import { libelleUsage } from '../../ferme/phyto/RechercheEphy.tsx';
import type { PorteDonnees } from '@planif/sync';
import '../../parcellaire/parcellaire.css';
import { imageDeCulture } from '../../../ui/cultures.ts';
import { annoncerSaisie } from '../cache.ts';
import {
  annulerLotTraitement,
  ecrireLotTraitement,
  lireCulturesEnDeuxTemps,
  lireFiniesAnciennes,
  lireProduitsUtilisables,
  TraitementPlusEnVigueur,
  TraitementRefuse,
  type CultureEnPlace,
  type ProduitUtilisable,
  type SaisieDuTraitement,
  type TraitementEcrit,
} from './donnees.ts';
import { chargerCatalogueParDefaut, useCatalogueEphy } from './catalogue-ephy.ts';
import { darPropose, enFrancais, ephyInconnu as usageInconnu, lireJours, lireNombre, libelleProduit, sansSurface, unitePorteeParSurface, usageAChoisir, usagesCultures, type EtatCatalogue, type UsagesCulture } from './regles.ts';

export interface ProprietesSaisieTraitement {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** Jour du téléphone, 'AAAA-MM-JJ'. */
  readonly aujourdhui: string;
  readonly surFermer: () => void;
  /** Un traitement vient d'être écrit ou annulé : l'écran relit les délais avant récolte. */
  readonly surEcrit?: () => void;
  /**
   * Catalogue e-phy (T76) ; défaut : celui de l'appli, chargé à la demande (cache du navigateur,
   * hors ligne après un premier chargement). Un échec n'empêche rien : DAR à saisir, « Réessayer » relance (T79).
   */
  readonly chargerCatalogue?: () => Promise<CatalogueEphy>;
}

/**
 * DAR tapé pour le lot, même règle que `lireJours` (chiffres seuls) : vide → null (manquant) ;
 * tout autre texte (« 1e1 », « 0x5 », « 5. », « +3 », « 2,5 ») → NaN, que le cœur refuse (invalide).
 */
function joursDuLot(texte: string): number | null {
  const t = texte.trim();
  if (t === '') return null;
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
}

const UNITE_PAR_DEFAUT = 'L/ha';
/** Cartes dessinées avant le premier affichage : de quoi remplir l'écran. */
const PREMIERES_CARTES = 40;

function messageEchec(e: unknown): string {
  if (e instanceof TraitementRefuse) return `Traitement refusé : ${e.message}`;
  if (e instanceof TraitementPlusEnVigueur) return 'Ce traitement a déjà été annulé ou corrigé : rien de plus n’est enregistré.';
  return 'Le traitement n’a pas pu s’enregistrer sur ce téléphone. Réessayez ; si cela recommence, signalez-le.';
}

function IconeFermer() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Une culture traitée du lot, telle qu'enregistrée : la confirmation dit son DAR (T78). */
interface LigneDuLot {
  readonly culture: CultureEnPlace;
  readonly dar: number;
  readonly ecrit: TraitementEcrit;
}

interface ProprietesFormulaire {
  /** La culture choisie à l'étape 1. */
  readonly culture: CultureEnPlace;
  /** Toutes les cultures en place ce jour : on peut en cocher plusieurs (T78). */
  readonly cultures: readonly CultureEnPlace[];
  readonly produits: readonly ProduitUtilisable[];
  readonly etatCatalogue: EtatCatalogue;
  /** Relance le chargement du catalogue après un échec (bouton « Réessayer »). */
  readonly surReessayer: () => void;
  readonly aujourdhui: string;
  readonly occupe: boolean;
  /** T176 : les cultures à la fin passée se lisent (encore) : on n'enregistre pas avant. */
  readonly enLecture: boolean;
  /** T176 : leur lecture a échoué : des planches peuvent manquer. */
  readonly surRelire: (() => void) | null;
  readonly message: string | null;
  /** Une saisie par culture cochée, dans l'ordre ; `dar` : le DAR figé de chacune. */
  readonly surEnregistrer: (lot: readonly { readonly culture: CultureEnPlace; readonly dar: number; readonly saisie: SaisieDuTraitement }[]) => void;
  readonly surMessage: (m: string | null) => void;
}

type ParCulture<T> = Readonly<Record<string, T>>;

const sans = <T,>(r: ParCulture<T>, cle: string): ParCulture<T> => Object.fromEntries(Object.entries(r).filter(([k]) => k !== cle));

function Formulaire({ culture: initiale, cultures, produits, etatCatalogue, surReessayer, aujourdhui, occupe, enLecture, surRelire, message, surEnregistrer, surMessage }: ProprietesFormulaire): ReactElement {
  const id = useId();
  const [cochees, setCochees] = useState<ReadonlySet<string>>(() => new Set([initiale.cibleId]));
  /** Emplacements DÉCOCHÉS, par culture : une planche lue après coup (« Réessayer ») arrive cochée, jamais oubliée. */
  const [decoches, setDecoches] = useState<ParCulture<ReadonlySet<string>>>({});
  const [produitId, setProduitId] = useState('');
  const [date, setDate] = useState(aujourdhui);
  const [dose, setDose] = useState('');
  const [unite, setUnite] = useState(UNITE_PAR_DEFAUT);
  const [surfacesSaisies, setSurfacesSaisies] = useState<ParCulture<string>>({});
  const [cible, setCible] = useState('');
  const [operateur, setOperateur] = useState('');
  /** DAR tapé ou choisi, par culture ; absent : la proposition (e-phy de CETTE culture, ou fiche du produit). */
  const [darsSaisis, setDarsSaisis] = useState<ParCulture<string>>({});
  const [usagesChoisis, setUsagesChoisis] = useState<ParCulture<number>>({});

  /** Les cultures traitées, dans l'ordre de la liste ; la culture d'origine si rien d'autre (jamais vide). */
  const traitees = useMemo(() => {
    const t = cultures.filter((c) => cochees.has(c.cibleId));
    return t.length > 0 ? t : [initiale];
  }, [cultures, cochees, initiale]);
  const lot = traitees.length > 1;
  const produit = produits.find((p) => p.id === produitId) ?? null;
  const catalogue = etatCatalogue.sorte === 'lu' ? etatCatalogue.catalogue : null;
  const ephy = useMemo(() => usagesCultures(catalogue, produit, traitees), [catalogue, produit, traitees]);
  const ephyInconnu = usageInconnu(produit, etatCatalogue);
  /** Produit avec N° AMM, catalogue lu, AMM absent du catalogue : DAR de la fiche, avec un avis (T79). */
  const ammInconnu = produit !== null && produit.numeroAmm !== '' && catalogue !== null && ephy === null;
  const pourCulture = lot ? 'chaque culture' : 'cette culture';
  const avisEphy = useRef<HTMLDivElement>(null);
  /** « Réessayer » touché : si le catalogue est lu, le focus passe au DAR de la première culture (l'avis disparaît). */
  const reessaiEnCours = useRef(false);
  useEffect(() => {
    if (etatCatalogue.sorte === 'chargement' || !reessaiEnCours.current) return;
    reessaiEnCours.current = false;
    if (etatCatalogue.sorte === 'lu') document.getElementById(lot ? `${id}-dar-0` : `${id}-dar`)?.focus();
  }, [etatCatalogue.sorte, id, lot]);
  const valeurDose = lireNombre(dose);
  const avertissement = produit === null || valeurDose === null ? null : avertissementDose({ valeur: valeurDose, unite }, produit.doseMaximale);

  const cochesDe = (c: CultureEnPlace): ReadonlySet<string> => new Set(c.emplacements.map((e) => e.id).filter((e) => decoches[c.cibleId]?.has(e) !== true));
  const emplacementsDe = (c: CultureEnPlace) => c.emplacements.filter((e) => cochesDe(c).has(e.id));
  const surfaceDe = (c: CultureEnPlace): string => surfacesSaisies[c.cibleId] ?? enFrancais(surfaceEmplacements(emplacementsDe(c)));
  const ephyDe = (c: CultureEnPlace): UsagesCulture | null => ephy?.get(c.cibleId) ?? null;
  const darDe = (c: CultureEnPlace): string => {
    const saisi = darsSaisis[c.cibleId];
    return saisi ?? darPropose(produit, ephyInconnu, ephyDe(c));
  };
  const choixUsageDe = (c: CultureEnPlace): boolean => usageAChoisir(ephyDe(c));

  function basculerCulture(c: CultureEnPlace): void {
    setCochees((avant) => {
      const n = new Set(avant);
      if (n.has(c.cibleId)) n.delete(c.cibleId);
      else n.add(c.cibleId);
      return n.size === 0 ? avant : n;
    });
    // Recochée : tous ses emplacements, sa surface recalculée, son DAR proposé à nouveau.
    setDecoches((avant) => sans(avant, c.cibleId));
    setSurfacesSaisies((avant) => sans(avant, c.cibleId));
    setDarsSaisis((avant) => sans(avant, c.cibleId));
    setUsagesChoisis((avant) => sans(avant, c.cibleId));
  }

  function basculer(c: CultureEnPlace, e: string): void {
    setDecoches((avant) => {
      const n = new Set(avant[c.cibleId] ?? []);
      if (n.has(e)) n.delete(e);
      else n.add(e);
      return { ...avant, [c.cibleId]: n };
    });
    setSurfacesSaisies((avant) => sans(avant, c.cibleId));
  }

  function choisirProduit(v: string): void {
    setProduitId(v);
    setDarsSaisis({});
    setUsagesChoisis({});
    const p = produits.find((x) => x.id === v);
    if (p?.doseMaximale != null) setUnite(p.doseMaximale.unite);
  }

  /** Le problème commun à tout le lot (hors DAR), ou null. */
  function problemeCommun(): string | null {
    const sansEmplacement = traitees.find((c) => c.emplacements.length > 0 && emplacementsDe(c).length === 0);
    const sansSurface = traitees.find((c) => lireNombre(surfaceDe(c)) === null);
    return valeurDose === null
      ? 'Indiquez la dose (un nombre, virgule acceptée).'
      : unite.trim() === ''
        ? 'Indiquez l’unité de la dose.'
        : sansSurface !== undefined
          ? `Indiquez la surface traitée en m² (un nombre)${lot ? ` pour ${sansSurface.nom}` : ''}.`
          : cible.trim() === ''
            ? 'Indiquez la cible (ravageur ou maladie).'
            : date === '' || date > aujourdhui
              ? 'La date du traitement ne peut pas être après aujourd’hui.'
              : sansEmplacement !== undefined
                ? `Cochez au moins un emplacement traité${lot ? ` pour ${sansEmplacement.nom}` : ''}.`
                : null;
  }

  function enregistrer(): void {
    if (produit === null) {
      surMessage('Choisissez le produit.');
      return;
    }
    // Une seule culture : le DAR d'abord, comme avant T78.
    const seule = lot ? undefined : traitees[0];
    if (seule !== undefined && lireJours(darDe(seule)) === null) {
      surMessage(`Indiquez le délai avant récolte (jours entiers, ${String(DAR_MAX_JOURS)} au plus)${choixUsageDe(seule) ? ', ou choisissez l’usage e-phy' : ''}.`);
      return;
    }
    const commun = problemeCommun();
    if (commun !== null || valeurDose === null) {
      surMessage(commun);
      return;
    }
    // Le DAR de chaque culture est jugé par le cœur : tout ou rien, aucun deviné (T78).
    const r = detailsLotTraitement(
      produit,
      { dose: { valeur: valeurDose, unite: unite.trim() }, cible, operateur },
      date,
      traitees.map((c) => ({ cultureId: c.cibleId, surfaceTraiteeM2: lireNombre(surfaceDe(c)) ?? 0, delaiAvantRecolteJours: joursDuLot(darDe(c)) })),
    );
    if (!r.ok) {
      const fautive = traitees.find((c) => c.cibleId === r.erreur.champ);
      const nom = fautive?.nom ?? '';
      surMessage(
        r.erreur.code === 'dar_manquant'
          ? `Indiquez le délai avant récolte pour ${nom}${fautive !== undefined && choixUsageDe(fautive) ? ', ou choisissez son usage e-phy' : ''}.`
          : r.erreur.code === 'dar_invalide'
            ? `Délai avant récolte de ${nom} : jours entiers, de 0 à ${String(DAR_MAX_JOURS)}.`
            : 'Cochez au moins une culture traitée, une seule fois chacune.',
      );
      return;
    }
    surMessage(null);
    surEnregistrer(
      traitees.map((c) => {
        const dar = joursDuLot(darDe(c)) ?? 0;
        return {
          culture: c,
          dar,
          saisie: {
            culture: c.cible,
            emplacementIds: emplacementsDe(c).map((e) => e.id),
            // Le DAR figé est celui du champ de CETTE culture, pas forcément celui de la fiche (T76, T78).
            produit: { ...produit, delaiAvantRecolteJours: dar },
            date,
            dose: { valeur: valeurDose, unite: unite.trim() },
            surfaceTraiteeM2: lireNombre(surfaceDe(c)) ?? 0,
            cible,
            operateur,
          },
        };
      }),
    );
  }

  /** Emplacements d'une culture ; T69 : la dernière planche cochée le reste (un traitement sans planche bloquerait toute la culture). */
  const emplacements = (c: CultureEnPlace, legende: string) =>
    c.emplacements.length > 0 && (
      <fieldset className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="parc-etiquette">{legende}</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {c.emplacements.map((e) => (
            <label key={e.id} className="parc-bouton-secondaire" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={cochesDe(c).has(e.id)} disabled={cochesDe(c).has(e.id) && cochesDe(c).size === 1} style={{ width: 28, height: 28 }} onChange={() => { basculer(c, e.id); }} />
              {e.code}
            </label>
          ))}
        </div>
      </fieldset>
    );

  const avertissementCulture = (c: CultureEnPlace) => {
    const e = ephyDe(c);
    return (
      e !== null &&
      !e.homologue && (
        <p data-testid="avertissement-culture" data-cible={c.cibleId} role="status" className="parc-erreur">
          Produit non homologué sur cette culture dans e-phy ({c.espece}). Vérifiez avant de traiter ; le délai avant récolte est à saisir.
        </p>
      )
    );
  };

  /**
   * DAR tapé (par exemple pendant qu'e-phy manquait) gardé, mais e-phy propose autre chose : le DAR
   * proposé, sinon null (T79). Nombres comparés : « 01 » vaut 1 j ; un texte qui n'est pas un nombre diffère.
   */
  const autreDarDe = (c: CultureEnPlace): number | null => {
    const saisi = darsSaisis[c.cibleId]?.trim() ?? '';
    const propose = ephyDe(c)?.dar ?? null;
    return propose !== null && saisi !== '' && (!/^\d+$/.test(saisi) || Number(saisi) !== propose) ? propose : null;
  };

  const choixUsage = (c: CultureEnPlace, k: number) => {
    const e = ephyDe(c);
    if (e === null || !choixUsageDe(c)) return null;
    return (
      <div role="radiogroup" aria-label={lot ? `Usage e-phy pour ${c.nom}` : 'Usage e-phy pour cette culture'} className="parc-champ-bloc">
        <span className="parc-etiquette">Usage e-phy (le délai avant récolte en dépend)</span>
        <div className="parc-liste">
          {e.candidats.map((u, i) => (
            <label key={`${String(i)}-${libelleUsage(u)}`} className="parc-bouton-secondaire" style={{ display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left' }}>
              <input
                type="radio"
                name={`${id}-usage-${String(k)}`}
                checked={usagesChoisis[c.cibleId] === i}
                style={{ width: 24, height: 24, flex: 'none' }}
                onChange={() => {
                  setUsagesChoisis((avant) => ({ ...avant, [c.cibleId]: i }));
                  setDarsSaisis((avant) => ({ ...avant, [c.cibleId]: u.dar === null ? '' : String(u.dar) }));
                }}
              />
              {libelleUsage(u)}
            </label>
          ))}
        </div>
      </div>
    );
  };

  /** L'avis « e-phy propose N j » n'est pas une région live (relu à chaque frappe) : le champ le cite par aria-describedby. */
  const champDar = (c: CultureEnPlace, cle: string, suffixe: string) => {
    const autreDar = autreDarDe(c);
    const idAvis = `${id}-dar-propose${cle}`;
    return (
      <div className="parc-champ-bloc">
        <label className="parc-etiquette" htmlFor={`${id}-dar${cle}`}>
          Délai avant récolte (jours){suffixe}
        </label>
        <input
          id={`${id}-dar${cle}`}
          className="parc-champ"
          inputMode="numeric"
          autoComplete="off"
          aria-describedby={autreDar === null ? undefined : idAvis}
          value={darDe(c)}
          onChange={(e) => { const v = e.target.value; setDarsSaisis((avant) => ({ ...avant, [c.cibleId]: v })); }}
        />
        {autreDar !== null && (
          <p id={idAvis} data-testid="avertissement-dar-saisi" data-cible={c.cibleId} className="parc-aide">
            Délai saisi gardé : e-phy propose {String(autreDar)} j pour {lot ? c.nom : 'cette culture'}.
          </p>
        )}
      </div>
    );
  };

  const champSurface = (c: CultureEnPlace, cle: string, suffixe: string) => (
    <div className="parc-champ-bloc">
      <label className="parc-etiquette" htmlFor={`${id}-surface${cle}`}>
        Surface traitée (m²){suffixe}
      </label>
      <input id={`${id}-surface${cle}`} className="parc-champ" inputMode="decimal" autoComplete="off" value={surfaceDe(c)} onChange={(e) => { const v = e.target.value; setSurfacesSaisies((avant) => ({ ...avant, [c.cibleId]: v })); }} />
      {surfacesSaisies[c.cibleId] === undefined && sansSurface(emplacementsDe(c)).length > 0 && (
        <p data-testid="surface-incomplete" role="status" className="parc-erreur">
          Surface incomplète : largeur inconnue pour {sansSurface(emplacementsDe(c)).join(', ')}. Corrigez-la avant d’enregistrer.
        </p>
      )}
    </div>
  );

  const seule = traitees[0] ?? initiale;

  return (
    <div className="parc-carte">
      {surRelire !== null && (
        <div role="alert" className="parc-erreur">
          <p style={{ margin: 0 }}>Les cultures dont la fin est passée n’ont pas pu se lire : des planches peuvent manquer.</p>
          <button type="button" className="parc-bouton-secondaire" onClick={surRelire}>
            Réessayer
          </button>
        </div>
      )}
      {enLecture && (
        <p role="status" className="parc-aide">
          Lecture des planches…
        </p>
      )}
      {cultures.length > 1 && (
        <fieldset className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="parc-etiquette">Cultures traitées</legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {cultures.map((c, k) => {
              // Deux cultures de même nom : les planches et la fin les distinguent, à l'œil et au lecteur d'écran.
              const description = [c.emplacements.map((e) => e.code).join(' · '), c.mention ?? ''].filter((x) => x !== '').join(' · ');
              return (
                <label key={c.cibleId} className="parc-bouton-secondaire" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textAlign: 'left' }}>
                  {/* La dernière culture cochée le reste : un traitement vise au moins une culture. */}
                  <input type="checkbox" aria-label={c.nom} aria-describedby={description === '' ? undefined : `${id}-culture-${String(k)}`} checked={cochees.has(c.cibleId)} disabled={cochees.has(c.cibleId) && cochees.size === 1} style={{ width: 28, height: 28, flex: 'none' }} onChange={() => { basculerCulture(c); }} />
                  <span>
                    {c.nom}
                    {description !== '' && (
                      <span id={`${id}-culture-${String(k)}`} className="parc-aide" style={{ display: 'block', margin: 0 }}>
                        {description}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {!lot && emplacements(seule, 'Emplacements')}
      <div className="parc-champ-bloc">
        <label className="parc-etiquette" htmlFor={`${id}-produit`}>
          Produit
        </label>
        <select id={`${id}-produit`} className="parc-champ" value={produitId} onChange={(e) => { choisirProduit(e.target.value); }}>
          <option value="">Choisir…</option>
          {produits.map((p) => (
            <option key={p.id} value={p.id}>
              {libelleProduit(p, produits)}
            </option>
          ))}
        </select>
      </div>
      {(ephyInconnu || ammInconnu) && (
        // Un seul conteneur role="status", du chargement à l'échec et au nouvel essai : les lecteurs
        // d'écran suivent le même nœud ; il reçoit le focus quand « Réessayer » disparaît (T79).
        <div ref={avisEphy} tabIndex={-1} data-testid="avertissement-ephy" role="status" className={ephyInconnu && etatCatalogue.sorte !== 'echec' ? 'parc-aide' : 'parc-erreur'}>
          {ammInconnu ? (
            <p style={{ margin: 0 }}>AMM inconnu d’e-phy : vérifiez le DAR pour {pourCulture} (repris de la fiche du produit).</p>
          ) : etatCatalogue.sorte === 'echec' ? (
            <>
              <p style={{ margin: 0 }}>e-phy indisponible sur ce téléphone : vérifiez le DAR pour {pourCulture}, puis saisissez-le.</p>
              <button
                type="button"
                className="parc-bouton-secondaire"
                onClick={() => {
                  avisEphy.current?.focus();
                  reessaiEnCours.current = true;
                  surReessayer();
                }}
              >
                Réessayer
              </button>
            </>
          ) : (
            <p style={{ margin: 0 }}>Chargement d’e-phy… le DAR de {pourCulture} sera proposé dès qu’il est lu.</p>
          )}
        </div>
      )}
      {lot ? (
        traitees.map((c, k) => (
          <fieldset key={c.cibleId} className="parc-champ-bloc" style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="parc-etiquette">
              <strong>{c.nom}</strong>
            </legend>
            {emplacements(c, `Emplacements · ${c.nom}`)}
            {avertissementCulture(c)}
            {choixUsage(c, k)}
            <div className="parc-grille">
              {champDar(c, `-${String(k)}`, ` · ${c.nom}`)}
              {champSurface(c, `-${String(k)}`, ` · ${c.nom}`)}
            </div>
          </fieldset>
        ))
      ) : (
        <>
          {avertissementCulture(seule)}
          {choixUsage(seule, 0)}
        </>
      )}
      <div className="parc-grille">
        {!lot && champDar(seule, '', '')}
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-dose`}>
            Dose
          </label>
          <input id={`${id}-dose`} className="parc-champ" inputMode="decimal" autoComplete="off" value={dose} onChange={(e) => { setDose(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-unite`}>
            Unité
          </label>
          <input id={`${id}-unite`} className="parc-champ" autoComplete="off" value={unite} onChange={(e) => { setUnite(e.target.value); }} />
        </div>
        {!lot && champSurface(seule, '', '')}
        <div className="parc-champ-bloc">
          <label className="parc-etiquette" htmlFor={`${id}-date`}>
            Date
          </label>
          <input id={`${id}-date`} className="parc-champ" type="date" max={aujourdhui} value={date} onChange={(e) => { setDate(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc parc-large">
          <label className="parc-etiquette" htmlFor={`${id}-cible`}>
            Cible
          </label>
          <input id={`${id}-cible`} className="parc-champ" autoComplete="off" placeholder="mildiou, pucerons…" value={cible} onChange={(e) => { setCible(e.target.value); }} />
        </div>
        <div className="parc-champ-bloc parc-large">
          <label className="parc-etiquette" htmlFor={`${id}-operateur`}>
            Opérateur
          </label>
          <input id={`${id}-operateur`} className="parc-champ" autoComplete="name" placeholder="facultatif" value={operateur} onChange={(e) => { setOperateur(e.target.value); }} />
        </div>
      </div>
      {lot && unite.trim() !== '' && !unitePorteeParSurface(unite) && (
        <p data-testid="avertissement-unite-lot" role="status" className="parc-erreur">
          Unité « {unite.trim()} » : c’est une quantité totale, et elle sera notée telle quelle pour chaque culture. Préférez une dose par hectare (L/ha, kg/ha), ou saisissez chaque culture à part.
        </p>
      )}
      {avertissement !== null && (
        <p data-testid="avertissement-dose" role="status" className="parc-erreur">
          {avertissement}
        </p>
      )}
      {message !== null && (
        <p role="alert" className="parc-erreur">
          {message}
        </p>
      )}
      <div className="parc-actions">
        <button type="button" className="parc-bouton-principal" disabled={occupe || enLecture} onClick={enregistrer}>
          Enregistrer
        </button>
      </div>
    </div>
  );
}

type Etape =
  | { readonly sorte: 'culture' }
  | { readonly sorte: 'formulaire'; readonly culture: CultureEnPlace }
  | { readonly sorte: 'enregistre'; readonly culture: CultureEnPlace; readonly lot: readonly LigneDuLot[]; readonly annule: boolean };

export function SaisieTraitement({ porte, fermeId, aujourdhui, surFermer, surEcrit, chargerCatalogue = chargerCatalogueParDefaut }: ProprietesSaisieTraitement): ReactElement {
  const idTitre = useId();
  const titre = useRef<HTMLHeadingElement>(null);
  /** `premieres` : les cartes telles que montrées d'abord, qui ne changent plus. */
  const [lu, setLu] = useState<{ readonly cultures: readonly CultureEnPlace[]; readonly premieres: ReadonlyMap<string, CultureEnPlace>; readonly produits: readonly ProduitUtilisable[]; readonly complet: boolean } | null>(null);
  const [echecSuite, setEchecSuite] = useState(false);
  /** « Réessayer » : relit tout. */
  const [essai, setEssai] = useState(0);
  /** Carte touchée avant la fin des lectures : le formulaire s'ouvrira de lui-même, avec toutes ses planches. */
  const [touchee, setTouchee] = useState<string | null>(null);
  const [echecLecture, setEchecLecture] = useState(false);
  const [etape, setEtape] = useState<Etape>({ sorte: 'culture' });
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** T176 : une grande ferme a des centaines de cultures en place : les premières d'abord, le reste juste après. */
  const [toutesDessinees, setToutesDessinees] = useState(false);
  useEffect(() => {
    if (lu === null) return undefined;
    let t = 0;
    const r = requestAnimationFrame(() => {
      t = window.setTimeout(() => {
        setToutesDessinees(true);
      }, 0);
    });
    return () => {
      cancelAnimationFrame(r);
      window.clearTimeout(t);
    };
  }, [lu]);
  /** T176 : cultures finies depuis plus d'un an, pas proposées ; comptées après l'affichage de la liste. */
  const [anciennes, setAnciennes] = useState(0);
  const complet = lu?.complet === true;
  useEffect(() => {
    if (!complet) return undefined;
    let actif = true;
    lireFiniesAnciennes(porte, fermeId, aujourdhui).then(
      (l) => {
        if (actif) setAnciennes(l.length);
      },
      (e: unknown) => {
        console.error('Cultures finies illisibles', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [complet, porte, fermeId, aujourdhui]);
  const avecAmm = lu?.produits.some((p) => p.numeroAmm !== '') === true;

  // Le catalogue e-phy n'est chargé que si un produit de la ferme a un N° AMM.
  const { etat: etatCatalogue, reessayer } = useCatalogueEphy(avecAmm, chargerCatalogue);

  useEffect(() => {
    titre.current?.focus();
    let actif = true;
    Promise.all([lireCulturesEnDeuxTemps(porte, fermeId, aujourdhui), lireProduitsUtilisables(porte, fermeId)]).then(
      ([{ courantes, toutes }, produits]) => {
        const premieres = new Map(courantes.map((c) => [c.cibleId, c]));
        // Même arrêtée, la suite est attendue : son échec ne doit pas rester sans réponse.
        toutes.then(
          (cultures) => {
            if (actif) setLu({ cultures, premieres, produits, complet: true });
          },
          (e: unknown) => {
            console.error('Cultures à la fin passée illisibles', e);
            if (actif) setEchecSuite(true);
          },
        );
        if (actif) setLu((avant) => ({ cultures: courantes, premieres: avant?.premieres ?? premieres, produits, complet: false }));
      },
      (e: unknown) => {
        console.error('Cultures ou produits illisibles', e);
        if (actif) setEchecLecture(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, aujourdhui, essai]);

  function relire(): void {
    setEchecSuite(false);
    setLu((avant) => (avant === null ? null : { ...avant, complet: false }));
    setEssai((n) => n + 1);
  }

  // La carte touchée s'ouvre dès que ses planches sont sûres, ou que leur lecture a échoué.
  if (touchee !== null && lu !== null && (lu.complet || echecSuite)) {
    const culture = lu.cultures.find((c) => c.cibleId === touchee);
    setTouchee(null);
    if (culture !== undefined) setEtape({ sorte: 'formulaire', culture });
  }

  // La journée suivie ne relit que la culture touchée (un traitement ne change pas ses tâches).
  const annoncer = (c: Parameters<typeof annoncerSaisie>[2]) => annoncerSaisie(porte, fermeId, c, false);

  function enregistrer(culture: CultureEnPlace, lot: readonly { readonly culture: CultureEnPlace; readonly dar: number; readonly saisie: SaisieDuTraitement }[]): void {
    setOccupe(true);
    // Une culture ou plusieurs : un événement par culture, en une transaction (T78).
    ecrireLotTraitement(
      porte,
      lot.map((l) => l.saisie),
      annoncer,
      aujourdhui,
    ).then(
      (ecrits) => {
        setOccupe(false);
        setEtape({ sorte: 'enregistre', culture, lot: lot.flatMap((l, i) => { const ecrit = ecrits[i]; return ecrit === undefined ? [] : [{ culture: l.culture, dar: l.dar, ecrit }]; }), annule: false });
        surEcrit?.();
      },
      (e: unknown) => {
        console.error('Traitement non enregistré', e);
        setOccupe(false);
        setMessage(messageEchec(e));
      },
    );
  }

  function annuler(): void {
    if (etape.sorte !== 'enregistre' || etape.annule) return;
    setOccupe(true);
    // Tout le lot ou rien, en une transaction.
    annulerLotTraitement(
      porte,
      fermeId,
      etape.lot.map((l) => l.ecrit.id),
      aujourdhui,
      annoncer,
    ).then(
      () => {
        setOccupe(false);
        setMessage(null);
        setEtape({ ...etape, annule: true });
        surEcrit?.();
      },
      (e: unknown) => {
        console.error('Traitement non annulé', e);
        setOccupe(false);
        setMessage(messageEchec(e));
      },
    );
  }

  const surtitre = etape.sorte === 'culture' ? 'Quelle culture ?' : etape.culture.nom;

  return (
    <div className="parc-voile">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-saisie-en-cours="oui"
        className="parc-feuille"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            surFermer();
          }
        }}
      >
        <div className="parc-tete">
          <div className="parc-tete-textes">
            <span className="parc-surtitre">{surtitre}</span>
            <h2 id={idTitre} ref={titre} tabIndex={-1}>
              Traitement
            </h2>
          </div>
          <button type="button" aria-label="Fermer" className="parc-fermer" onClick={surFermer}>
            <IconeFermer />
          </button>
        </div>
        <div className="parc-corps">
          {echecLecture ? (
            <p role="alert" className="parc-erreur">
              Les cultures ou les produits n’ont pas pu se lire sur ce téléphone. Fermez et réessayez.
            </p>
          ) : lu === null ? (
            <p className="parc-aide">Lecture des cultures et des produits…</p>
          ) : lu.produits.length === 0 ? (
            <p className="parc-aide">Aucun produit phyto pour l’instant : ajoutez-les dans Ferme › Produits phyto.</p>
          ) : etape.sorte === 'culture' ? (
            <>
              {lu.cultures.length === 0 && !lu.complet && !echecSuite ? (
                <p className="parc-aide">Lecture des cultures…</p>
              ) : lu.cultures.length === 0 ? (
                <p className="parc-aide">Aucune culture en place aujourd’hui.</p>
              ) : (
                <ul className="parc-liste">
                  {(toutesDessinees ? lu.cultures : lu.cultures.slice(0, PREMIERES_CARTES)).map((x) => lu.premieres.get(x.cibleId) ?? x).map((c) => (
                    <li key={c.cibleId}>
                      <button
                        type="button"
                        data-testid="choix-traitement"
                        data-cible={c.cibleId}
                        className="parc-ligne"
                        aria-busy={touchee === c.cibleId || undefined}
                        onClick={() => {
                          setMessage(null);
                          setTouchee(c.cibleId);
                        }}
                      >
                        <img {...imageDeCulture(c.espece, c.famille)} loading="lazy" />
                        <span className="parc-ligne-textes">
                          <strong>{c.nom}</strong>
                          <span>{c.emplacements.map((e) => e.code).join(' · ')}</span>
                          {c.mention !== null && <span className="auj-choix-mention">{c.mention}</span>}
                        </span>
                        <span aria-hidden="true" className="parc-chevron">
                          ›
                        </span>
                        {touchee === c.cibleId && (
                          <span role="status" className="auj-traiter-attente">
                            Lecture des planches…
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {echecSuite && (
                <p role="alert" className="parc-erreur">
                  Les cultures dont la fin est passée n’ont pas pu se lire sur ce téléphone.
                </p>
              )}
              {anciennes > 0 && (
                <p data-testid="finies-anciennes" className="parc-aide">
                  {anciennes === 1 ? '1 culture finie depuis plus d’un an : notez son arrachage dans Planches.' : `${String(anciennes)} cultures finies depuis plus d’un an : notez leur arrachage dans Planches.`}
                </p>
              )}
            </>
          ) : etape.sorte === 'formulaire' ? (
            <Formulaire
              culture={etape.culture}
              cultures={lu.cultures}
              produits={lu.produits}
              etatCatalogue={etatCatalogue}
              surReessayer={reessayer}
              aujourdhui={aujourdhui}
              occupe={occupe}
              enLecture={!lu.complet && !echecSuite}
              surRelire={echecSuite ? relire : null}
              message={message}
              surMessage={setMessage}
              surEnregistrer={(lot) => {
                enregistrer(etape.culture, lot);
              }}
            />
          ) : (
            <div className="parc-carte" role="status">
              <strong style={{ fontSize: 20 }}>{etape.annule ? 'Traitement annulé' : 'Traitement noté'}</strong>
              {!etape.annule &&
                (etape.lot.length === 1 ? (
                  <span>Récolte autorisée le {jourMois(etape.lot[0]?.ecrit.recolteAutoriseeLe ?? '')}. Enregistré sur le téléphone, envoyé dès que le réseau revient.</span>
                ) : (
                  <>
                    <ul className="parc-liste">
                      {etape.lot.map((l) => (
                        <li key={l.culture.cibleId} data-testid="lot-culture" data-cible={l.culture.cibleId}>
                          <strong>{l.culture.nom}</strong> · DAR {String(l.dar)} j · Récolte autorisée le {jourMois(l.ecrit.recolteAutoriseeLe)}
                        </li>
                      ))}
                    </ul>
                    <span>Enregistré sur le téléphone, envoyé dès que le réseau revient.</span>
                  </>
                ))}
              {message !== null && (
                <p role="alert" className="parc-erreur">
                  {message}
                </p>
              )}
              <div className="parc-actions">
                {!etape.annule && (
                  <button type="button" className="parc-bouton-danger" disabled={occupe} onClick={annuler}>
                    Annuler ce traitement
                  </button>
                )}
                <button type="button" className="parc-bouton-principal" onClick={surFermer}>
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
