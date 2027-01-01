/**
 * T148 — travailler depuis la fiche d'une planche de la 3D : les tâches du jour avec « Fait » en un
 * tap, « Récolte » et « Traitement » avec la culture et la planche déjà remplies.
 *
 * Rien de nouveau ici : la journée, les écritures, le pavé de récolte, la saisie d'un traitement,
 * les avertissements et l'annulation sont ceux d'« Aujourd'hui » (../aujourdhui/). La liste se
 * dessine dans la fiche (`hote`) ; le bandeau « Annuler » et les formulaires, par-dessus la 3D, qui
 * reste montée. Gardé monté fiche fermée (`plancheId` null). Chargé à la demande.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { estPourPersonne, type UniteRecolte } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { commencerEcriture } from '../../donnees/ecritures-en-cours.ts';
import {
  annulerSaisie,
  avecFaites,
  changerMasques,
  DejaFait,
  DELAI_ANNULATION_MS,
  ecrireFaitDeTache,
  estMasquee,
  evenementEcrit,
  IconeCoche,
  journeeEnCache,
  jourDuTelephone,
  lireEnPlace,
  marquerEcriture,
  masquesDe,
  modeEquipeDe,
  nomCulture,
  noterRecolte,
  quantiteAvecUnite,
  Recolte,
  SaisiePlusEnVigueur,
  suivreJournee,
  suivreMasques,
  useLignesFaites,
  vueCarte,
  type ContexteEcriture,
  type CultureEnPlace,
  type CultureRecoltee,
  type EvenementLu,
  type Journee,
  type TacheJour,
} from '../aujourdhui/index.ts';
import type { TraitementsDar } from '../aujourdhui/dar.ts';
import type { Equipe } from '../aujourdhui/equipe/donnees.ts';
import '../aujourdhui/aujourdhui.css';
import { pourDe } from './travaux.ts';
import { dansLOrdreDuJour, tachesDeLaPlanche } from './travaux-planche.ts';
import './travail-planche.css';

const SaisieTraitement = lazy(() => import('../aujourdhui/traitement/index.ts'));
const chargerDar = () => import('../aujourdhui/dar.ts');
type AlerteDar = Awaited<ReturnType<typeof chargerDar>>['alerteRecolte'];

export interface ProprietesTravailPlanche {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly utilisateurId?: string | undefined;
  /** La planche dont la fiche est ouverte ; null : aucune. */
  readonly plancheId: string | null;
  /** Dans la fiche : où dessiner la liste. */
  readonly hote: HTMLElement | null;
  /** « Suivant » : montrer cette autre planche. */
  readonly surAller: (plancheId: string) => void;
  readonly surFermer?: () => void;
  /** La semaine affichée par la 3D n'est pas la courante : le bloc le dit, tout y est d'aujourd'hui. */
  readonly horsSemaine?: boolean;
  /** Les cultures (cibleId) nommées par ce bloc : la fiche ne répète pas leur nom. */
  readonly surNommees?: (cibles: readonly string[]) => void;
  /** Jour du téléphone, 'AAAA-MM-JJ' ; par défaut celui de l'horloge. */
  readonly aujourdhui?: () => string;
}

/** Saisie que le bandeau permet d'annuler ; `tache` : la tâche qu'elle a fait disparaître. */
interface Annulable {
  readonly evenement: EvenementLu;
  readonly tache: string | null;
  readonly titre: string;
  readonly texte: string;
  readonly numero: number;
}

type Ouvert = { readonly sorte: 'recolte'; readonly culture: CultureRecoltee } | { readonly sorte: 'traitement'; readonly cibleId: string; readonly plancheId: string } | null;

const AUCUNES: readonly CultureEnPlace[] = [];

/** La culture réduite à la planche touchée : c'est sur elle que portent la récolte et son délai. */
const surCettePlanche = (c: CultureRecoltee, plancheId: string): CultureRecoltee => {
  const ici = c.emplacements.filter((e) => e.id === plancheId);
  // Même objet quand rien n'est retiré : le nom de famille du dessin y est attaché.
  return ici.length === c.emplacements.length ? c : { ...c, emplacements: ici };
};

export function TravailPlanche({ porte, fermeId, utilisateurId, plancheId, hote, surAller, surFermer, horsSemaine = false, surNommees, aujourdhui = jourDuTelephone }: ProprietesTravailPlanche) {
  // Relu à chaque rendu : l'écran peut rester ouvert à minuit.
  const [jour, setJour] = useState(aujourdhui);
  const maintenant = aujourdhui();
  if (maintenant !== jour) setJour(maintenant);
  const [lue, setLue] = useState<Journee | null>(null);
  const journee = lue?.aujourdhui === jour ? lue : journeeEnCache(porte, fermeId, jour);
  const [echec, setEchec] = useState(false);
  useEffect(
    () =>
      suivreJournee(porte, fermeId, jour, setLue, (e: unknown) => {
        console.error('Journée illisible', e);
        setEchec(true);
      }),
    [porte, fermeId, jour],
  );
  const masques = useSyncExternalStore(
    useCallback((rappel: () => void) => suivreMasques(porte, fermeId, rappel), [porte, fermeId]),
    () => masquesDe(porte, fermeId),
  );
  const [equipe, setEquipe] = useState<Equipe | null>(null);
  /** Équipe impossible à charger : les cultures se montrent quand même. */
  const [sansEquipe, setSansEquipe] = useState(false);
  useEffect(() => {
    let actif = true;
    let arreter = (): void => undefined;
    import('../aujourdhui/equipe/donnees.ts').then(
      (m) => {
        if (actif) arreter = m.suivreEquipe(porte, fermeId, utilisateurId, setEquipe);
      },
      (e: unknown) => {
        console.error('Équipe illisible', e);
        setSansEquipe(true);
      },
    );
    return () => {
      actif = false;
      arreter();
    };
  }, [porte, fermeId, utilisateurId]);

  // Délais avant récolte : les mêmes alertes qu'Aujourd'hui.
  const [dar, setDar] = useState<{ readonly t: TraitementsDar; readonly alerte: AlerteDar } | null>(null);
  const relireDar = useRef<(() => void) | null>(null);
  useEffect(() => {
    let actif = true;
    let suivi: { readonly relire: () => void; readonly arreter: () => void } | null = null;
    chargerDar().then(
      (m) => {
        if (!actif) return;
        suivi = m.suivreTraitements(porte, fermeId, jour, (t) => {
          setDar({ t, alerte: m.alerteRecolte });
        });
        relireDar.current = suivi.relire;
      },
      (e: unknown) => {
        console.error('Suivi des délais avant récolte impossible', e);
      },
    );
    return () => {
      actif = false;
      relireDar.current = null;
      suivi?.arreter();
    };
  }, [porte, fermeId, jour]);
  const interdiction = useCallback((c: CultureRecoltee): string | null => (dar === null ? null : dar.alerte(dar.t, c.emplacements, jour, c.cibleId)), [dar, jour]);
  const verifierInterdiction = useCallback(
    async (c: CultureRecoltee): Promise<string | null> => {
      const m = await chargerDar();
      return m.alerteRecolte(await m.lireTraitements(porte, fermeId, jour), c.emplacements, jour, c.cibleId);
    },
    [porte, fermeId, jour],
  );
  const lireQuantite = useCallback(async (c: CultureRecoltee) => (await import('../aujourdhui/quantite.ts')).lireQuantite(porte, fermeId, c, jour), [porte, fermeId, jour]);

  // Les cultures en place sur la planche : la liste d'« Autre culture », réduite à elle.
  const [enPlace, setEnPlace] = useState<{ readonly plancheId: string; readonly liste: readonly CultureEnPlace[] } | null>(null);
  useEffect(() => {
    if (plancheId === null || journee === null) return undefined;
    let actif = true;
    lireEnPlace(porte, fermeId, journee).then(
      (toutes) => {
        if (actif) setEnPlace({ plancheId, liste: toutes.filter((x) => x.culture.emplacements.some((e) => e.id === plancheId)) });
      },
      (e: unknown) => {
        console.error('Cultures en place illisibles', e);
        if (actif) setEnPlace({ plancheId, liste: [] });
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, journee, plancheId]);
  // Tout d'un coup, travaux et cultures : rien ne s'insère ensuite sous le doigt.
  const pret = enPlace !== null && enPlace.plancheId === plancheId && (equipe !== null || sansEquipe);
  const cultures = pret ? enPlace.liste : AUCUNES;

  const pour = equipe === null ? null : pourDe({ taches: [], numero: 0, equipe }, modeEquipeDe(porte, fermeId));
  // Rien tant que l'équipe n'est pas lue : un ouvrier ne voit pas, même un instant, les travaux des autres.
  const aFaire =
    journee === null || equipe === null
      ? []
      : dansLOrdreDuJour(journee.taches.filter((t) => !estMasquee(masques, journee, t.cle) && (pour === null || estPourPersonne(pour.parTache, t.cle, pour.personneId))));
  const ici = plancheId === null || !pret ? [] : tachesDeLaPlanche(aFaire, plancheId);
  // La tâche tout juste faite garde sa place : aucun autre « Fait » pendant ce temps.
  const { faites, garder, lacher, enCours: uneFaite } = useLignesFaites<TacheJour & { readonly plancheId: string }>();
  const lignes = avecFaites<TacheJour>(
    ici,
    faites.filter((f) => f.ligne.plancheId === plancheId),
  );

  // ── Écritures : celles d'Aujourd'hui, une à la fois, dans l'ordre des taps. ────────────────
  const [erreur, setErreur] = useState<string | null>(null);
  const [avis, setAvis] = useState<string | null>(null);
  const [annulable, setAnnulable] = useState<Annulable | null>(null);
  const [annulationEnCours, setAnnulationEnCours] = useState(false);
  const [occupe, setOccupe] = useState(false);
  /** La planche où l'on vient de toucher « Fait » : le suivant s'y propose. */
  const [faitSur, setFaitSur] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<Ouvert>(null);
  const file = useRef<Promise<unknown>>(Promise.resolve());
  const enFile = useRef(0);
  const numero = useRef(0);
  const liste = useRef<HTMLElement>(null);
  const origine = useRef<HTMLElement | null>(null);

  const contexte = (): ContexteEcriture => ({ porte, fermeId, aujourdhui: aujourdhui() });

  function ecrire(action: () => Promise<void>): Promise<boolean> {
    if (enFile.current === 0) {
      setErreur(null);
      setAvis(null);
      setOccupe(true);
    }
    enFile.current++;
    // T11f : pas de rechargement après une mise à jour tant que l'écriture n'est pas finie.
    const finir = commencerEcriture();
    const tour = file.current.then(async () => {
      try {
        await action();
        return true;
      } catch (e) {
        console.error('Saisie impossible', e);
        setErreur(`La saisie n’a pas pu s’enregistrer sur ce téléphone${e instanceof Error && e.message !== '' ? ` : ${e.message}` : ''}. Réessayez ; si cela recommence, signalez-le.`);
        return false;
      } finally {
        finir();
        enFile.current--;
        if (enFile.current === 0) setOccupe(false);
      }
    });
    file.current = tour;
    return tour;
  }

  function masquer(cle: string, valeur: number | 'attente' | undefined): void {
    changerMasques(porte, fermeId, journee, (m) => {
      if (valeur === undefined) m.delete(cle);
      else m.set(cle, valeur);
    });
  }

  const montrerAnnulable = (evenement: EvenementLu, tache: string | null, titre: string, texte: string): void => {
    numero.current++;
    setAnnulable({ evenement, tache, titre, texte, numero: numero.current });
  };

  function garderLaPlace(t: TacheJour): void {
    if (plancheId === null) return;
    const suivantes = lignes.slice(lignes.findIndex((l) => l.ligne.cle === t.cle) + 1).map((l) => l.ligne.cle);
    garder({ cle: t.cle, ligne: { ...t, plancheId }, suivantes });
  }

  function fait(t: TacheJour): void {
    if (uneFaite() || masquesDe(porte, fermeId).get(t.cle) === 'attente') return;
    garderLaPlace(t);
    // Le bouton part avec sa tâche : le clavier et le lecteur d'écran restent dans la liste.
    liste.current?.focus();
    setFaitSur(plancheId);
    masquer(t.cle, 'attente');
    void ecrire(async () => {
      try {
        const f = await ecrireFaitDeTache(contexte, t);
        if (f !== null) montrerAnnulable(f.evenement, t.cle, f.titre, f.texte);
      } catch (e) {
        if (!(e instanceof DejaFait)) throw e;
        setAvis('Déjà notée : rien de plus n’est enregistré.');
      }
    }).then((ok) => {
      if (!ok) lacher(t.cle);
      masquer(t.cle, ok ? marquerEcriture() : undefined);
    });
  }

  function annuler(a: Annulable): void {
    setAnnulationEnCours(true);
    void ecrire(async () => {
      try {
        await annulerSaisie(contexte(), a.evenement);
      } catch (e) {
        if (!(e instanceof SaisiePlusEnVigueur)) throw e;
        setAvis('Saisie déjà annulée ou corrigée ailleurs : rien de plus n’est enregistré.');
      }
      // La 3D n'a pas forcément relu ses travaux depuis le « Fait » : le masque retiré, la tâche y revient.
      if (a.tache !== null) {
        lacher(a.tache);
        masquer(a.tache, undefined);
      }
      setAnnulable((x) => (x?.numero === a.numero ? null : x));
    }).then(() => {
      setAnnulationEnCours(false);
    });
  }

  const decompte = annulable === null || annulationEnCours ? null : annulable.numero;
  useEffect(() => {
    if (decompte === null) return undefined;
    const minuterie = setTimeout(() => {
      setAnnulable((a) => (a?.numero === decompte ? null : a));
    }, DELAI_ANNULATION_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [decompte]);

  function ouvrir(o: Ouvert): void {
    origine.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setErreur(null);
    setOuvert(o);
  }
  /** Fermer rend la 3D telle qu'elle était, et le focus au bouton d'où l'on vient. */
  const fermer = (): void => {
    setOuvert(null);
    const o = origine.current;
    if (o?.isConnected === true) o.focus();
    else liste.current?.focus();
  };

  function valider(culture: CultureRecoltee, quantite: number, unite: UniteRecolte, note: string | null): void {
    // Filet contre un double appui : « Valider » attend la fin des écritures, comme à l'écran.
    if (enFile.current > 0) return;
    void ecrire(async () => {
      const ctx = contexte();
      const id = await noterRecolte(ctx, culture, quantite, unite, note);
      fermer();
      const evenement = evenementEcrit(id, culture, ctx.aujourdhui, { type: 'recolte', quantite, unite, categorie: null });
      // La récolte fait la tâche « début de récolte » : masquée tout de suite, comme un « Fait ».
      const laTache = aFaire.find((t) => t.tache.etape === 'debut_recolte' && t.culture.cibleId === culture.cibleId);
      const tache = laTache?.cle ?? null;
      if (laTache !== undefined) {
        setFaitSur(plancheId);
        garderLaPlace(laTache);
        masquer(laTache.cle, marquerEcriture());
        // Son bouton « Récolte » part avec elle : le focus reste dans la liste.
        liste.current?.focus();
      }
      montrerAnnulable(evenement, tache, 'Récolte notée', `${nomCulture(culture)} · ${quantiteAvecUnite(quantite, unite)}`);
    });
  }

  const recolterLaTache = (t: TacheJour): void => {
    if (plancheId !== null) ouvrir({ sorte: 'recolte', culture: surCettePlanche(t.culture, plancheId) });
  };

  const suivant = faitSur !== null && faitSur === plancheId && ici.length === 0 ? aFaire.find((t) => t.tache.emplacements.some((e) => e.id !== plancheId)) : undefined;
  const planchesDuSuivant = suivant?.tache.emplacements.filter((e) => e.id !== plancheId);
  // Fiche ouverte sans rien : ce qu'on y plante ensuite ne vient pas pousser ses besoins hors de vue
  // (T119) ; le travail se montre à la prochaine ouverture.
  const [lueVide, setLueVide] = useState<{ readonly plancheId: string; readonly vide: boolean } | null>(null);
  if (lueVide !== null && lueVide.plancheId !== plancheId) setLueVide(null);
  else if (lueVide === null && plancheId !== null && pret && journee !== null) setLueVide({ plancheId, vide: ici.length === 0 && cultures.length === 0 });
  const rien = (lueVide?.vide === true && faitSur !== plancheId) || (lignes.length === 0 && cultures.length === 0 && suivant === undefined && !echec);
  /** Une seule culture sur la planche : nommée une fois, par sa ligne de boutons. */
  const seule = cultures.length === 1 ? cultures[0]?.culture : undefined;
  const nommees = cultures.map((c) => c.culture.cibleId).join(' ');
  useEffect(() => {
    surNommees?.(nommees === '' ? [] : nommees.split(' '));
  }, [nommees, surNommees]);

  return (
    <>
      {hote !== null &&
        plancheId !== null &&
        !rien &&
        createPortal(
          <section
            ref={liste}
            tabIndex={-1}
            data-testid="travail-planche"
            className="travail-planche"
            aria-label="À faire sur cette planche"
            onKeyDown={(e) => {
              if (e.key === 'Escape') surFermer?.();
            }}
          >
            {echec && journee === null && (
              <p role="alert" className="travail-erreur">
                Les tâches n’ont pas pu se lire sur ce téléphone.
              </p>
            )}
            {horsSemaine && <h3>Aujourd’hui (pas la semaine affichée)</h3>}
            {cultures.length > 0 && (
              <ul>
                {cultures.map(({ culture, mention }) => {
                  const surElle = surCettePlanche(culture, plancheId);
                  const alerte = interdiction(surElle);
                  const nom = nomCulture(culture);
                  // Une tâche « début de récolte » de cette culture porte déjà son bouton.
                  const recolteEnTache = lignes.some(({ ligne: t }) => t.tache.etape === 'debut_recolte' && t.culture.cibleId === culture.cibleId);
                  return (
                    <li key={culture.cibleId} data-testid="travail-planche-culture" data-cible={culture.cibleId} className="travail-culture">
                      <span className="travail-texte">
                        <strong>{nom}</strong>
                        {mention !== null && <span>{mention}</span>}
                        {alerte !== null && (
                          <span data-testid="alerte-dar" className="auj-alerte-dar">
                            {alerte}
                          </span>
                        )}
                      </span>
                      <span className="travail-actions">
                        {!recolteEnTache && (
                          <button
                            type="button"
                            aria-label={`Récolte : ${nom}`}
                            className="travail-bouton"
                            onClick={() => {
                              ouvrir({ sorte: 'recolte', culture: surElle });
                            }}
                          >
                            Récolte
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Traitement : ${nom}`}
                          className="travail-bouton"
                          onClick={() => {
                            ouvrir({ sorte: 'traitement', cibleId: culture.cibleId, plancheId });
                          }}
                        >
                          Traitement
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {lignes.length > 0 && (
              <>
                {!horsSemaine && <h3>À faire aujourd’hui</h3>}
                <ul>
                  {lignes.map(({ ligne: t, faite }) => {
                    const c = vueCarte(t, jour);
                    const alerte = c.peser && !faite ? interdiction(surCettePlanche(t.culture, plancheId)) : null;
                    // La culture est déjà nommée au-dessus : pas une seconde fois sur chaque travail.
                    const nom = seule?.cibleId === t.culture.cibleId ? `${nomCulture(t.culture)} · ` : null;
                    const detail = nom !== null && c.detail.startsWith(nom) ? c.detail.slice(nom.length) : c.detail;
                    return (
                      <li key={t.cle} data-testid={faite ? 'travail-planche-faite' : 'travail-planche-tache'} data-cle={t.cle} className={c.retard ? 'travail-ligne travail-retard' : 'travail-ligne'}>
                        <span className="travail-texte">
                          <strong>{c.titre}</strong>
                          <span>
                            {c.surtitre} · {detail}
                          </span>
                          {c.codes !== null && t.tache.emplacements.length > 1 && <span>{c.codes}</span>}
                          {c.retard && <span className="travail-jours">{c.joursRetard === 1 ? '1 jour de retard' : `${String(c.joursRetard)} jours de retard`}</span>}
                          {alerte !== null && (
                            <span data-testid="alerte-dar" className="auj-alerte-dar">
                              {alerte}
                            </span>
                          )}
                        </span>
                        {faite ? (
                          <span role="img" aria-label="Fait" className="travail-bouton travail-principal travail-coche">
                            <IconeCoche taille={28} />
                          </span>
                        ) : (
                          <button
                            type="button"
                            aria-label={c.action}
                            className="travail-bouton travail-principal"
                            onClick={() => {
                              if (c.peser) recolterLaTache(t);
                              else fait(t);
                            }}
                          >
                            {c.peser ? (
                              'Récolte'
                            ) : (
                              <>
                                <IconeCoche taille={24} />
                                Fait
                              </>
                            )}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {suivant !== undefined && (
              <button
                type="button"
                data-testid="travail-planche-suivant"
                className="travail-bouton travail-suivant"
                onClick={() => {
                  const vers = planchesDuSuivant?.[0];
                  if (vers !== undefined) surAller(vers.id);
                }}
              >
                Suivant : {vueCarte(suivant, jour).titre} — {planchesDuSuivant?.[0]?.code}
              </button>
            )}
          </section>,
          hote,
        )}
      {createPortal(
        <>
          {avis !== null && plancheId !== null && (
            <p role="status" className="auj-avis travail-message">
              {avis}
            </p>
          )}
          {erreur !== null && ouvert === null && (
            <p role="alert" className="auj-erreur travail-message">
              {erreur}
            </p>
          )}
          {annulable !== null && (
            <div key={annulable.numero} data-testid="saisie-annulable" data-saisie-en-cours="oui" role="status" className="auj-bandeau travail-bandeau">
              <span className="auj-bandeau-icone">
                <IconeCoche taille={24} />
              </span>
              <span className="auj-bandeau-texte">
                <strong>{annulable.titre}</strong>
                <span>{annulable.texte}</span>
              </span>
              <button
                type="button"
                className="auj-bandeau-annuler"
                disabled={annulationEnCours}
                onClick={() => {
                  annuler(annulable);
                }}
              >
                Annuler
              </button>
              <span aria-hidden="true" className="auj-bandeau-temps" />
            </div>
          )}
          {ouvert?.sorte === 'recolte' && (
            <Recolte
              culture={ouvert.culture}
              recoltesEnCours={[]}
              occupe={occupe}
              dernieres={journee?.dernieresRecoltes ?? new Map()}
              erreur={erreur}
              enPlace={() => Promise.resolve([])}
              interdiction={interdiction}
              verifierInterdiction={dar === null ? verifierInterdiction : undefined}
              surValider={valider}
              lireQuantite={lireQuantite}
              surFermer={fermer}
            />
          )}
          {ouvert?.sorte === 'traitement' && (
            <Suspense fallback={null}>
              <SaisieTraitement
                porte={porte}
                fermeId={fermeId}
                aujourdhui={aujourdhui()}
                depart={{ cibleId: ouvert.cibleId, plancheId: ouvert.plancheId }}
                surEcrit={() => {
                  relireDar.current?.();
                }}
                surFermer={fermer}
              />
            </Suspense>
          )}
        </>,
        document.body,
      )}
    </>
  );
}
