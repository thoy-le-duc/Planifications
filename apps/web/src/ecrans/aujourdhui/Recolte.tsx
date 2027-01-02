/**
 * Récolte en trois gestes (T13, maquette Saisie) : la culture parmi les récoltes en cours (ou,
 * T161, « Autre culture » : toute culture en place), la quantité au pavé géant, « Valider ». L'unité est préremplie depuis la culture
 * (espece.unite_recolte). Valider écrit tout de suite, sans confirmation (saisie manuelle,
 * principe 3) : « Annuler » reste possible 10 s, puis depuis l'historique.
 *
 * T52 : une culture dont un emplacement est sous délai avant récolte montre l'alerte
 * (« Récolte interdite jusqu’au… ») ; « Valider » demande alors une confirmation explicite. La
 * récolte reste possible (le maraîcher reste maître) et sa note garde l'avertissement.
 *
 * T69 : le délai ne bloque que les planches traitées. Une culture de plusieurs planches dont une
 * partie seulement est sous délai propose les « Planches récoltées » (toutes cochées) : l'alerte,
 * la confirmation et la récolte écrite suivent les planches cochées.
 *
 * T162 : une quantité étonnante (règle du cœur, lue à l'ouverture du pavé, jamais à « Valider »)
 * demande « c'est bien ça ? » ; sous délai avant récolte, dans la même confirmation, après lui.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { UniteRecolte } from '@planif/core';
import { AutreCulture } from './AutreCulture.tsx';
import type { CultureEnPlace } from './en-place.ts';
import { codesEmplacements, dateCourte, nomCulture, nomFamilleDe, noteMalgreAlerte, quantiteAvecUnite, type Culture, type CultureRecoltee, type DerniereRecolte } from './calculs.ts';
import { useFocusDuDialogue } from './dialogue.ts';
import { imageDeCulture } from '../../ui/cultures.ts';
import { appuyer, quantiteDe, type Touche } from './pave.ts';
import type { Juger } from './quantite.ts';

/** Unités proposées, dans l'ordre du sélecteur, et leur libellé. */
const UNITES: readonly { readonly id: UniteRecolte; readonly libelle: string }[] = [
  { id: 'kg', libelle: 'kg' },
  { id: 'botte', libelle: 'Bottes' },
  { id: 'piece', libelle: 'Pièces' },
  { id: 'barquette', libelle: 'Barquettes' },
];

const CHIFFRES: readonly Touche[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export interface ProprietesRecolte {
  /** Culture déjà choisie (tâche de début de récolte, planche de la 3D) : pas de première étape. */
  readonly culture: CultureRecoltee | null;
  readonly recoltesEnCours: readonly Culture[];
  readonly dernieres: ReadonlyMap<string, DerniereRecolte>;
  /** T161 : toutes les cultures en place, pour « Autre culture ». */
  readonly enPlace: () => Promise<readonly CultureEnPlace[]>;
  /** T185 : combien de séries, finies depuis plus d'un an, n'y sont pas. */
  readonly compterAnciennes?: (() => number) | undefined;
  /** `note` : l'avertissement d'une récolte confirmée sous délai avant récolte (T52), sinon null. */
  readonly surValider: (culture: CultureRecoltee, quantite: number, unite: UniteRecolte, note: string | null) => void;
  /** T52 : alerte de délai avant récolte de la culture (« Récolte interdite jusqu’au… »), ou null. */
  readonly interdiction?: (culture: CultureRecoltee) => string | null;
  /** T162 : de quoi juger les quantités de cette culture. */
  readonly lireQuantite?: (culture: CultureRecoltee) => Promise<Juger>;
  /**
   * T52 : présent tant que le suivi des délais n'est pas prêt : « Valider » l'attend (lecture des
   * traitements) avant d'écrire, puis demande la même confirmation qu'à l'habitude.
   */
  readonly verifierInterdiction?: ((culture: CultureRecoltee) => Promise<string | null>) | undefined;
  readonly surFermer: () => void;
  /** Échec de la dernière écriture, montré dans la récolte (l'écran est dessous). */
  readonly erreur?: string | null;
  /**
   * T13d : l'écran montre l'instantané, la journée n'est pas encore relue : les récoltes en cours
   * ne sont pas connues (l'instantané ne les garde pas), le choix de la culture les attend.
   */
  readonly enAttente?: boolean;
  /** T13l : des saisies s'écrivent encore : « Valider » attend, inactif, puis se réactive. */
  readonly occupe?: boolean;
  /** T13l : la raison dite sous « Valider » tant que `occupe`. */
  readonly texteOccupe?: string;
}

function IconeRetour() {
  return (
    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

function IconeEffacer() {
  return (
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z" />
      <path d="m16 9-5 6M11 9l5 6" />
    </svg>
  );
}

export function IconeCoche({ taille = 26 }: { readonly taille?: number }) {
  return (
    <svg aria-hidden="true" width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** Panier de la maquette (« Peser », « Noter une récolte »). */
export function IconePanier({ taille = 28 }: { readonly taille?: number }) {
  return (
    <svg aria-hidden="true" width={taille} height={taille} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16l-1.5 11a2 2 0 0 1-2 1.7H7.5a2 2 0 0 1-2-1.7L4 7Z" />
      <path d="M9 7V5a3 3 0 0 1 6 0v2" />
    </svg>
  );
}

/** Taille de la quantité : 84 px (maquette) tant qu'elle tient à 360 px de large. */
function classeQuantite(texte: string): string {
  return texte.length <= 4 ? 'auj-quantite' : texte.length <= 6 ? 'auj-quantite auj-quantite-longue' : 'auj-quantite auj-quantite-tres-longue';
}

/** Libellé de l'unité à côté de la quantité : « kg », « bottes », « barquette ». */
function uniteAffichee(quantite: number, u: UniteRecolte): string {
  return quantiteAvecUnite(quantite, u).replace(/^\S+ /, '');
}

export function Recolte({ culture: initiale, recoltesEnCours, dernieres, enPlace, compterAnciennes, surValider, surFermer, interdiction, verifierInterdiction, lireQuantite, erreur = null, enAttente = false, occupe = false, texteOccupe = 'Saisies précédentes en cours d’enregistrement…' }: ProprietesRecolte) {
  const [culture, setCulture] = useState<CultureRecoltee | null>(initiale);
  const [unite, setUnite] = useState<UniteRecolte>(initiale?.unite ?? 'kg');
  const [texte, setTexte] = useState('');
  /** T161 : « Autre culture » demandée ; sans récolte en cours, la liste s'ouvre directement. */
  const [autre, setAutre] = useState(false);
  const autres = culture === null && !enAttente && (autre || recoltesEnCours.length === 0);
  const retour = useRef<HTMLButtonElement>(null);
  const garderFocus = useFocusDuDialogue();
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const idOccupe = useId();

  useEffect(() => {
    retour.current?.focus();
  }, []);

  /** T69 : planches décochées de la culture (ids) ; la récolte porte sur les autres. */
  const [exclues, setExclues] = useState<ReadonlySet<string>>(() => new Set());
  const recoltee = useMemo(() => (culture === null || exclues.size === 0 ? culture : { ...culture, emplacements: culture.emplacements.filter((e) => !exclues.has(e.id)) }), [culture, exclues]);
  /** T69 : choix des planches seulement quand une partie de la culture est sous délai. */
  const choixPlanches =
    culture !== null && interdiction !== undefined && culture.emplacements.length > 1 && interdiction(culture) !== null && culture.emplacements.some((e) => interdiction({ ...culture, emplacements: [e] }) === null);
  const quantite = quantiteDe(texte);
  const valide = culture !== null && quantite > 0;
  const affichee = texte === '' ? '0' : texte;
  const libelleUnite = uniteAffichee(quantite === 0 ? 2 : quantite, unite);
  /** T52 : alerte lue à « Valider » quand le suivi n'était pas prêt (pour cette culture). */
  const [alerteLue, setAlerteLue] = useState<{ readonly culture: CultureRecoltee; readonly texte: string } | null>(null);
  const [verification, setVerification] = useState(false);
  const alerte = recoltee === null ? null : (interdiction?.(recoltee) ?? (alerteLue?.culture === recoltee ? alerteLue.texte : null));
  /** T52 : confirmation de la récolte sous délai avant récolte, en attente de réponse. */
  const [aConfirmer, setAConfirmer] = useState(false);
  /** T162 : la référence lue pour cette culture ; relue quand les saisies en file sont écrites. */
  const [reference, setReference] = useState<{ readonly culture: CultureRecoltee; readonly juger: Juger } | null>(null);
  useEffect(() => {
    if (recoltee === null || occupe || lireQuantite === undefined) return undefined;
    let actif = true;
    lireQuantite(recoltee).then(
      (juger) => {
        if (actif) setReference({ culture: recoltee, juger });
      },
      (e: unknown) => {
        // Illisible : la récolte s'écrit sans question.
        console.error('Quantité : références illisibles', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [recoltee, occupe, lireQuantite]);
  const juger = reference !== null && reference.culture === recoltee ? reference.juger : null;
  /** T162 : quantités déjà vues (« Corriger », « Oui ») : la même saisie ne se redemande pas. */
  const [vues, setVues] = useState<ReadonlySet<string>>(() => new Set());
  const cleSaisie = (q: number, u: UniteRecolte) => `${culture?.cibleId ?? ''}:${String(q)}:${u}`;
  const demander = (j: Juger | null, q: number, u: UniteRecolte) => (j === null || q <= 0 || vues.has(cleSaisie(q, u)) ? null : j(q, u));
  const etonnement = demander(juger, quantite, unite);
  const fermerConfirmation = () => {
    if (etonnement !== null) setVues((x) => new Set([...x, cleSaisie(quantite, unite)]));
    setAConfirmer(false);
  };
  const valider = () => {
    if (recoltee === null || quantite <= 0 || occupe || verification) return;
    if (alerte !== null) {
      setAConfirmer(true);
      return;
    }
    if (verifierInterdiction !== undefined) {
      const c = recoltee;
      const q = quantite;
      const u = unite;
      setVerification(true);
      const confirmer = (texte: string) => {
        setAlerteLue({ culture: c, texte });
        setAConfirmer(true);
      };
      verifierInterdiction(c).then(
        (a) => {
          setVerification(false);
          if (a !== null) confirmer(a);
          else if (demander(juger, q, u) !== null) setAConfirmer(true);
          else surValider(c, q, u, null);
        },
        (e: unknown) => {
          // Délai illisible : le maraîcher décide, averti (jamais une récolte écrite sans vérification).
          console.error('Délai avant récolte illisible', e);
          setVerification(false);
          confirmer('Délai avant récolte non vérifié sur ce téléphone');
        },
      );
      return;
    }
    if (etonnement !== null) {
      setAConfirmer(true);
      return;
    }
    surValider(recoltee, quantite, unite, null);
  };
  const ouiCEstCa = () => {
    fermerConfirmation();
    if (recoltee !== null && quantite > 0 && !occupe && alerte === null) surValider(recoltee, quantite, unite, null);
  };
  const recolterQuandMeme = () => {
    setAConfirmer(false);
    if (recoltee !== null && quantite > 0 && !occupe && alerte !== null) surValider(recoltee, quantite, unite, noteMalgreAlerte(alerte));
  };
  const toucher = (t: Touche) => {
    // La quantité change : la confirmation ouverte ne la concerne plus.
    setAConfirmer(false);
    setTexte((x) => appuyer(x, t));
  };

  function choisir(c: CultureRecoltee): void {
    setCulture(c);
    setUnite(c.unite);
    setTexte('');
    setExclues(new Set());
  }

  function basculer(emplacementId: string): void {
    setAConfirmer(false);
    setExclues((x) => {
      const y = new Set(x);
      if (!y.delete(emplacementId)) y.add(emplacementId);
      return y;
    });
  }

  // Clavier physique (tablette, ordinateur) : chiffres, virgule ou point, effacement, Entrée, Échap.
  function surTouche(e: KeyboardEvent<HTMLDivElement>): void {
    garderFocus(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      surFermer();
      return;
    }
    if (culture === null) return;
    const cible = e.target instanceof HTMLElement ? e.target : null;
    if (cible?.getAttribute('role') === 'radio' && e.key.startsWith('Arrow')) return;
    if (/^[0-9]$/.test(e.key)) toucher(e.key as Touche);
    else if (e.key === ',' || e.key === '.') toucher(',');
    else if (e.key === 'Backspace') toucher('effacer');
    else if (e.key === 'Enter' && cible?.tagName !== 'BUTTON') valider();
    else return;
    e.preventDefault();
  }

  function surFlecheUnite(e: KeyboardEvent<HTMLButtonElement>, i: number): void {
    const pas = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (pas === 0) return;
    e.preventDefault();
    const j = (i + pas + UNITES.length) % UNITES.length;
    const u = UNITES[j];
    if (u === undefined) return;
    setAConfirmer(false);
    setUnite(u.id);
    radios.current[j]?.focus();
  }

  const codes = recoltee === null ? null : codesEmplacements(recoltee.emplacements);
  const derniere = culture === null ? undefined : dernieres.get(culture.cibleId);

  return (
    <div className="auj-voile auj-voile-plein">
      {/* T11b : pavé de récolte, déjà une boîte de dialogue ; le marqueur data-saisie-en-cours le dit en plus, explicitement
          (saisie sans champ de texte) : pas de rechargement de la page après une mise à jour tant qu'il est ouvert. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={culture === null ? 'Récolte' : `Récolte : ${nomCulture(culture)}`}
        data-quantite={juger === null ? undefined : 'lue'}
        data-saisie-en-cours="oui"
        className="auj-recolte"
        onKeyDown={surTouche}
      >
        <div className="auj-recolte-tete">
          <button ref={retour} type="button" aria-label="Retour" className="auj-retour" onClick={() => {
            if (autres && autre && recoltesEnCours.length > 0) setAutre(false);
            else surFermer();
          }}>
            <IconeRetour />
          </button>
          <div className="auj-recolte-titres">
            <span className="auj-recolte-sur">{culture === null ? 'Quelle culture ?' : [codes, nomCulture(culture)].filter((x) => x !== null).join(' · ')}</span>
            <span className="auj-recolte-titre">Récolte</span>
          </div>
        </div>

        {culture === null ? (
          enAttente ? (
            <p className="auj-recolte-vide">Lecture des récoltes en cours…</p>
          ) : autres ? (
            <AutreCulture lire={enPlace} compterAnciennes={compterAnciennes} surChoisir={choisir} />
          ) : (
            <>
            <ul className="auj-choix">
              {recoltesEnCours.map((c) => (
                <li key={c.cibleId}>
                  <button type="button" data-testid="choix-recolte" data-cible={c.cibleId} className="auj-choix-bouton" onClick={() => { choisir(c); }}>
                    <span aria-hidden="true" className={`auj-bande auj-bande-${c.famille ?? 'neutre'}`} />
                    <img {...imageDeCulture(c.espece, nomFamilleDe(c))} />
                    <span className="auj-choix-corps">
                      <span className="auj-choix-nom">{c.espece}</span>
                      {c.variete !== null && <span className="auj-choix-variete">{c.variete}</span>}
                    </span>
                    {codesEmplacements(c.emplacements) !== null && <span className="auj-code">{codesEmplacements(c.emplacements)}</span>}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="auj-autre" onClick={() => { setAutre(true); }}>
              Autre culture
            </button>
            </>
          )
        ) : (
          <>
            <div className="auj-recolte-carte">
              <div role="radiogroup" aria-label="Unité" className="auj-unites">
                {UNITES.map((u, i) => {
                  const coche = u.id === unite;
                  return (
                    <button
                      key={u.id}
                      ref={(el) => {
                        radios.current[i] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={coche}
                      tabIndex={coche ? 0 : -1}
                      className="auj-unite"
                      onClick={() => {
                        setAConfirmer(false);
                        setUnite(u.id);
                      }}
                      onKeyDown={(e) => {
                        surFlecheUnite(e, i);
                      }}
                    >
                      {u.libelle}
                    </button>
                  );
                })}
              </div>
              <div className="auj-quantite-ligne">
                <span data-testid="quantite" className={`${classeQuantite(affichee)}${texte === '' ? ' auj-quantite-vide' : ''}`}>
                  {affichee}
                </span>
                <span className="auj-quantite-unite">{libelleUnite}</span>
              </div>
              {choixPlanches && (
                <div role="group" aria-label="Planches récoltées" className="auj-planches">
                  {culture.emplacements.map((e) => {
                    const coche = !exclues.has(e.id);
                    return (
                      <label key={e.id} className="auj-planche">
                        {/* La dernière planche cochée le reste : une récolte porte sur au moins une planche. */}
                        <input type="checkbox" checked={coche} disabled={coche && exclues.size === culture.emplacements.length - 1} onChange={() => { basculer(e.id); }} />
                        {e.code}
                      </label>
                    );
                  })}
                </div>
              )}
              {alerte !== null && (
                <span data-testid="alerte-dar" role="alert" className="auj-alerte-dar">
                  {alerte}
                </span>
              )}
              {derniere !== undefined && (
                <span className="auj-recolte-rappel">
                  Dernière récolte : {quantiteAvecUnite(derniere.quantite, derniere.unite)} le {dateCourte(derniere.date)}
                </span>
              )}
            </div>

            <div className="auj-pave">
              {CHIFFRES.map((c) => (
                <button key={c} type="button" className="auj-touche" onClick={() => { toucher(c); }}>
                  {c}
                </button>
              ))}
              <button type="button" aria-label="Virgule" className="auj-touche auj-touche-annexe" onClick={() => { toucher(','); }}>
                ,
              </button>
              <button type="button" className="auj-touche" onClick={() => { toucher('0'); }}>
                0
              </button>
              <button type="button" aria-label="Effacer" className="auj-touche auj-touche-annexe" onClick={() => { toucher('effacer'); }}>
                <IconeEffacer />
              </button>
            </div>

            <div className="auj-recolte-pied">
              {erreur !== null && (
                <p role="alert" className="auj-erreur">
                  {erreur}
                </p>
              )}
              <button type="button" className="auj-valider" disabled={!valide || occupe || verification} aria-describedby={occupe ? idOccupe : undefined} onClick={valider}>
                <IconeCoche />
                {valide ? `Valider ${quantiteAvecUnite(quantite, unite)}` : 'Valider'}
              </button>
              {occupe && (
                <span id={idOccupe} className="auj-recolte-note">
                  {texteOccupe}
                </span>
              )}
              <span className="auj-recolte-note">Enregistré sur le téléphone, envoyé dès que le réseau revient. Annulable 10 secondes.</span>
              {aConfirmer && (alerte !== null || etonnement !== null) && (
                // Confirmation en un tap (comme ui/confirmation.tsx, sans l'importer dans ce morceau).
                // Une seule pour les deux questions : le délai d'abord, et lui seul donne le bouton.
                <div role="alertdialog" aria-label={alerte !== null ? 'Récolter quand même ?' : 'Quantité à confirmer'} className="auj-confirmation-dar">
                  {alerte !== null && (
                    <>
                      <strong>Récolter quand même ?</strong>
                      <span>{alerte}. La récolte sera notée avec cet avertissement.</span>
                    </>
                  )}
                  {etonnement !== null && (
                    <div data-testid="quantite-etonnante" className="auj-question-quantite">
                      <strong>{etonnement.question}</strong>
                      <span>{etonnement.detail}</span>
                    </div>
                  )}
                  <button type="button" className="auj-valider" disabled={occupe} onClick={alerte !== null ? recolterQuandMeme : ouiCEstCa}>
                    {alerte !== null ? 'Récolter quand même' : 'Oui, c’est ça'}
                  </button>
                  {etonnement !== null && (
                    <button type="button" className="auj-confirmation-non" onClick={fermerConfirmation}>
                      Corriger
                    </button>
                  )}
                  {alerte !== null && (
                    <button type="button" className="auj-confirmation-non" onClick={() => { setAConfirmer(false); }}>
                      Ne pas récolter
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
