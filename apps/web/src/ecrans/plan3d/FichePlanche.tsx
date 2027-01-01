/**
 * T119 — la fiche d'une planche touchée dans la 3D : où l'on est, ce qui y pousse (ou « Libre » et
 * jusqu'à quand), ce qui vient après, ce qu'il faut prévoir (graines, plants), et « Planter ici ».
 * DOM seul (ni three ni fiber), chargée à la demande. Contrat : ./test/contrat-planche.ts.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { finOccupationSqlite } from '@planif/core';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import type { Plan } from '../plan/calculs.ts';
import { pourquoiEncore } from '../serie/encore.ts';
import { lireBesoinsSerie, type BesoinsDeSerie } from '../serie/besoins-serie.ts';
import { dateCourte, nombreLisible, semaineDe } from '../serie/calculs.ts';
import { contenuFiche, premierCreneau, type CultureFiche } from './fiche-planche.ts';
import { SuitePlanche } from './SuitePlanche.tsx';
import './fiche-planche.css';

export interface DemandePlantation {
  readonly emplacementId: string;
  /** 'AAAA-Www' : la semaine affichée, ou la première libre ; absente : aucune de la saison ne l'est. */
  readonly semaine?: string;
  readonly saisonId: string;
  /** Ce qui reste libre (mètres ou pains), quand la planche ne l'est qu'en partie. */
  readonly quantite?: number;
  /** T144 : « Planter à la suite » : où commence ce qui reste (m). */
  readonly positionM?: number;
}

/** Ce que la scène sait déjà de la culture dessinée (moteur de croissance) : son stade et sa récolte. */
export interface StadeAffiche {
  readonly stade: string;
  readonly recolte: { readonly phase: string; readonly apresCueillette?: true };
}

export interface ProprietesFichePlanche {
  readonly porte: PorteDonnees;
  readonly plan: Plan;
  readonly plancheId: string;
  readonly semaine: number;
  readonly occupationId: string | null;
  readonly stade?: StadeAffiche | null | undefined;
  readonly surPlanter?: ((d: DemandePlantation) => void) | undefined;
  /** T157 : « Arraché ? » en un tap, sur cette planche seule. */
  readonly surArracher?: ((p: { readonly serieId: string; readonly plancheId: string; readonly code: string; readonly libelle: string }) => void) | undefined;
  /** T105 : « Dicter ici » : l'onglet Dicter, avec cette planche. */
  readonly surDicter?: ((emplacementId: string) => void) | undefined;
  /** T152 : déclarer la planche hors-sol ; donné au gérant seul. */
  readonly surDeclarerHorsSol?: ((plancheId: string) => void) | undefined;
  readonly surFermer: () => void;
  /** T148 : reçoit l'emplacement, en tête de la fiche, où se dessine le travail de la planche (./TravailPlanche.tsx). */
  readonly hoteTravail?: ((hote: HTMLElement | null) => void) | undefined;
  /** T148 : les cultures (série ou plantation) déjà nommées par le travail : leur nom ne se répète pas. */
  readonly nommees?: readonly string[] | undefined;
  /** « Pérenne » est réservé au gérant. */
  readonly gerant?: boolean | undefined;
  /** T122c : descendre dans l'allée, devant la planche. */
  readonly surVoirDePres?: (() => void) | undefined;
  /** Ouverte au clavier depuis la liste : le focus vient dans la fiche. */
  readonly prendreFocus?: boolean;
}

const RECOLTES: Readonly<Record<string, string | undefined>> = { 'fruits-en-formation': 'Récolte proche', 'a-recolter': 'À récolter', 'fin-de-recolte': 'Dernières récoltes' };
const STADES: Readonly<Record<string, string | undefined>> = {
  levee: 'Levée',
  croissance: 'En croissance',
  pleine_production: 'Pleine production',
  fin: 'Fin de culture',
  debourrement: 'Débourrement',
  pleine_vegetation: 'En végétation',
  repos: 'Au repos',
};

/** « 5 avr. (S14) » ; « 1 avr. 2024 (S14) » quand l'année n'est pas celle de la semaine affichée. */
const quand = (date: string, annee: string): string => `${dateCourte(date)}${date.startsWith(annee) ? '' : ` ${date.slice(0, 4)}`} (S${semaineDe(date).slice(6)})`;
/** T142 : saisie d'une culture pérenne, chargée à la demande. */
const EcranPlantation = lazy(() => import('../plantation/index.ts'));
const GererPlantation = lazy(() => import('../plantation/index.ts').then((m) => ({ default: m.GererPlantation })));

/** Une occupation sans fin prévue porte une date lointaine : on ne l'écrit pas. */
const finie = (au: string | null): au is string => au !== null && !au.startsWith('9999');

/** Vide : rien à ajouter au nom de la culture. */
function periode(c: CultureFiche, annee: string): string {
  // T142 : « plantée en 2019 » est déjà dit, sans jour ; jamais « depuis le 1er janvier ».
  if (c.plantee !== undefined && !c.plantee.includes('/')) return finie(c.au) ? `Arrachée le ${quand(c.au, annee)}` : '';
  if (c.plantee !== undefined && finie(c.au)) return `En place depuis le ${quand(c.du, annee)}, arrachée le ${quand(c.au, annee)}`;
  const debut = c.etat === 'reel' ? `En place depuis le ${quand(c.du, annee)}` : `Prévue à partir du ${quand(c.du, annee)}`;
  return finie(c.au) ? `${debut}, jusqu’au ${quand(c.au, annee)}` : debut;
}

/** Ce que la planche offre et ce que chaque occupation y prend : lu quand elle est occupée. */
interface Place {
  readonly plancheId: string;
  readonly plan: Plan;
  readonly quantites: ReadonlyMap<string, number | null>;
  readonly positions: ReadonlyMap<string, number | null>;
  readonly capacite: number;
  readonly unite: 'm' | 'pains';
}

async function lirePlace(porte: PorteDonnees, plan: Plan, plancheId: string): Promise<Place | null> {
  const lignes = await porte.lire<Readonly<Record<string, string | number | null>>>(
    'SELECT e.sorte, e.longueur_m AS capacite_m, e.nombre_pains, o.id, o.longueur_m, o.nombre_places, o.position_m FROM emplacement e LEFT JOIN occupation o ON o.emplacement_id = e.id AND o.supprime_le IS NULL WHERE e.id = ?',
    [plancheId],
  );
  const [premiere] = lignes;
  if (premiere === undefined) return null;
  const pains = premiere.sorte === 'gouttiere' && typeof premiere.nombre_pains === 'number';
  const nombre = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  return {
    plancheId,
    plan,
    quantites: new Map(lignes.flatMap((l): [string, number | null][] => (typeof l.id === 'string' ? [[l.id, nombre(pains ? l.nombre_places : (l.longueur_m ?? l.nombre_places))]] : []))),
    positions: new Map(pains ? [] : lignes.flatMap((l): [string, number | null][] => (typeof l.id === 'string' ? [[l.id, nombre(l.position_m)]] : []))),
    capacite: nombre(pains ? premiere.nombre_pains : premiere.capacite_m) ?? 0,
    unite: pains ? 'pains' : 'm',
  };
}

/** T152 : gouttière déjà déclarée ; `malComptee` : une culture en cours ou à venir n'est pas dans son unité (gouttière en mètres, planche en pains). */
interface Gouttiere {
  readonly plancheId: string;
  readonly declaree: boolean;
  readonly malComptee: boolean;
  /** Des fraises, en cours ou à venir : le hors-sol se propose. */
  readonly fraises: boolean;
}

/** Le jour du téléphone ; quand le plan a été lu un autre jour, le lundi de sa semaine courante. */
function jourDuPlan(plan: Plan): string {
  const jour = jourDuTelephone();
  const lundi = plan.semaineCourante === null ? undefined : plan.semaines[plan.semaineCourante]?.lundi;
  return lundi === undefined || semaineDe(lundi) === semaineDe(jour) ? jour : lundi;
}

export async function lireGouttiere(porte: PorteDonnees, plan: Plan, plancheId: string): Promise<Gouttiere | null> {
  const [l] = await porte.lire<{ readonly sorte: string; readonly mal_comptee: number; readonly fraises: number }>(
    `SELECT e.sorte, EXISTS (SELECT 1 FROM occupation o WHERE o.emplacement_id = e.id AND o.supprime_le IS NULL AND (o.longueur_m IS NOT NULL) = (e.sorte = 'gouttiere') AND ${finOccupationSqlite('o')} > ?) AS mal_comptee,
       EXISTS (SELECT 1 FROM occupation o LEFT JOIN serie s ON s.id = o.serie_id LEFT JOIN plantation p ON p.id = o.plantation_id JOIN espece x ON x.id = COALESCE(s.espece_id, p.espece_id)
         WHERE o.emplacement_id = e.id AND o.supprime_le IS NULL AND ${finOccupationSqlite('o')} > ? AND x.nom LIKE 'frais%') AS fraises
     FROM emplacement e WHERE e.id = ?`,
    [jourDuPlan(plan), jourDuPlan(plan), plancheId],
  );
  return l === undefined ? null : { plancheId, declaree: l.sorte === 'gouttiere', malComptee: l.mal_comptee === 1, fraises: l.fraises === 1 };
}

export function FichePlanche({ porte, plan, plancheId, semaine, occupationId, stade, surPlanter, surArracher, surDicter, surDeclarerHorsSol, surFermer, surVoirDePres, prendreFocus = false, hoteTravail, nommees, gerant = true }: ProprietesFichePlanche) {
  const contenu = contenuFiche(plan, plancheId, semaine, occupationId);
  // Les cultures à prévoir : toutes celles encore prévues sur la planche, une fois par série.
  const aPrevoir = new Map<string, string>();
  for (const c of [contenu?.actuelle, ...(contenu?.aussi ?? []), contenu?.suivante]) if (c?.etat === 'prevu' && c.serieId !== null) aPrevoir.set(c.serieId, c.libelle);
  const series = [...aPrevoir.keys()].join(' ');
  const [lus, setLus] = useState<ReadonlyMap<string, BesoinsDeSerie>>(() => new Map());
  useEffect(() => {
    if (series === '') return undefined;
    let actif = true;
    Promise.all(series.split(' ').map(async (id) => [id, await lireBesoinsSerie(porte, id)] as const)).then(
      (l) => {
        if (actif) setLus(new Map(l.flatMap(([id, b]): [string, BesoinsDeSerie][] => (b === null ? [] : [[id, b]]))));
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : besoins illisibles', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, series, plan]);
  const occupee = contenu?.actuelle != null;
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    if (!occupee) return undefined;
    let actif = true;
    lirePlace(porte, plan, plancheId).then(
      (p) => {
        if (actif) setPlace(p);
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : place illisible', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, plan, plancheId, occupee]);
  const [gouttiereLue, setGouttiere] = useState<Gouttiere | null>(null);
  useEffect(() => {
    let actif = true;
    lireGouttiere(porte, plan, plancheId).then(
      (g) => {
        if (actif) setGouttiere(g);
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : gouttière illisible', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, plan, plancheId]);
  const gouttiere = gouttiereLue?.plancheId === plancheId ? gouttiereLue : null;
  /** T142 : la ferme de la planche, le temps de saisir une culture pérenne. */
  const [perenneDans, setPerenneDans] = useState<string | null>(null);
  /** T154 : la plantation à corriger ou à arracher. */
  const [aGerer, setAGerer] = useState<{ readonly plantationId: string; readonly action: 'corriger' | 'arracher' } | null>(null);
  const fermer = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (prendreFocus) fermer.current?.focus();
  }, [prendreFocus, plancheId]);

  if (contenu === null) return null;
  const { actuelle, suivante, aussi, encore } = contenu;
  // T157 : ce qui a été noté en terre, ou est peut-être encore là : arraché aujourd'hui ? Pas une série seulement prévue.
  const jour = jourDuTelephone();
  const arrachables = [...new Map([encore, actuelle, ...aussi].flatMap((c) => (c?.serieId != null && c.arracheeLe === undefined && c.du <= jour && (c.etat === 'reel' || c.aVerifier === true) ? [[c.serieId, { serieId: c.serieId, libelle: c.libelle }] as const] : []))).values()];
  const plantation = actuelle?.plantationId;
  const dejaNommee = nommees?.includes(actuelle?.serieId ?? plantation ?? '') === true;
  const etat = stade == null || actuelle?.occupationId !== occupationId ? null : ((stade.recolte.apresCueillette === true ? 'Cueillies, ça rougit' : RECOLTES[stade.recolte.phase]) ?? STADES[stade.stade] ?? null);
  const lundi = plan.semaines[semaine]?.lundi;
  const annee = lundi?.slice(0, 4) ?? '';
  const finDeSemaine = plan.semaines[semaine + 1]?.lundi ?? '9999';
  const avec = aussi.map((c) => (c.du < finDeSemaine ? c.libelle : `${c.libelle} à partir du ${quand(c.du, annee)}`)).join(', ');

  // « Planter ici » : la semaine affichée si la planche est libre ; sinon la première où il reste de la place.
  const connue = place !== null && place.plancheId === plancheId && place.plan === plan ? place : null;
  const creneau = actuelle === null || connue === null ? null : premierCreneau(plan, plancheId, semaine, connue.quantites, connue.capacite, connue.positions);
  const semaineLibre = actuelle === null ? semaine : creneau?.semaine;
  const lundiLibre = semaineLibre === undefined ? undefined : plan.semaines[semaineLibre]?.lundi;
  const partielle = creneau !== null && connue !== null && creneau.libre < connue.capacite ? creneau.libre : null;
  const plusTard = lundiLibre !== undefined && semaineLibre !== semaine;
  const dans = (n: number): string => `${nombreLisible(n)} ${connue?.unite === 'pains' ? 'pains' : 'm'}`;

  const saisirPerenne = (): void => {
    porte.lire<{ readonly ferme_id: string }>('SELECT ferme_id FROM emplacement WHERE id = ?', [plancheId]).then(
      ([l]) => {
        if (l !== undefined) setPerenneDans(l.ferme_id);
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : ferme illisible', erreur);
      },
    );
  };

  return (
    <>
    <section
      data-testid="fiche-planche"
      data-planche={plancheId}
      className="plan3d-fiche-planche"
      aria-label={`Planche ${contenu.code}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') surFermer();
      }}
    >
      <header className="fiche-tete">
        <h2>
          <strong>{contenu.code}</strong>
          <span>
            {contenu.zone} · {plan.semaines[semaine]?.libelle}
          </span>
        </h2>
        {surVoirDePres !== undefined && (
          <button type="button" data-testid="voir-de-pres" className="fiche-voir" onClick={surVoirDePres}>
            Voir de près
          </button>
        )}
        <button ref={fermer} type="button" data-testid="fiche-fermer" className="fiche-fermer" aria-label="Fermer la fiche" onClick={surFermer}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <div className="fiche-corps">
        {hoteTravail !== undefined && <div ref={hoteTravail} />}
        {actuelle === null ? (
          <p data-testid="fiche-libre" className="fiche-libre">
            <strong>{encore === undefined ? 'Libre' : 'Peut-être encore occupée'}</strong>
            {encore !== undefined && (
              <span data-testid="fiche-encore">
                {encore.libelle} : {pourquoiEncore(encore, jour)}
              </span>
            )}
            <span>{suivante === null ? 'Rien de prévu jusqu’à la fin de la saison' : `${encore === undefined ? 'jusqu’au' : 'Rien de prévu jusqu’au'} ${quand(suivante.du, annee)}`}</span>
          </p>
        ) : (
          <p data-testid="fiche-culture" className="fiche-culture">
            <strong className={dejaNommee ? 'fiche-nom-repete' : undefined}>{actuelle.plantee === undefined ? actuelle.libelle : `${actuelle.libelle}, ${actuelle.plantee}`}</strong>
            {etat !== null && <em>{etat}</em>}
            {periode(actuelle, annee) !== '' && <span>{periode(actuelle, annee)}</span>}
            {avec !== '' && <span>Aussi sur la planche : {avec}</span>}
            {partielle !== null && !plusTard && connue !== null && (
              <span className="fiche-reste">
                Libre en partie : {dans(partielle)} sur {dans(connue.capacite)}
              </span>
            )}
          </p>
        )}
        <SuitePlanche porte={porte} plan={plan} plancheId={plancheId} semaine={semaine} surPlanter={surPlanter} />
        {surArracher !== undefined && arrachables.length > 0 && (
          <div className="fiche-actions fiche-plantation">
            {arrachables.map((c) => (
              <button
                key={c.serieId}
                type="button"
                data-testid="fiche-arracher"
                className="fiche-dicter"
                onClick={() => {
                  surArracher({ ...c, plancheId, code: contenu.code });
                }}
              >
                {arrachables.length > 1 ? `${c.libelle} : arraché ?` : 'Arraché ?'}
              </button>
            ))}
          </div>
        )}
        {plantation !== undefined && (
          <div className="fiche-actions fiche-plantation">
            {(['corriger', 'arracher'] as const).map((action) =>
              action === 'arracher' && (actuelle?.etat === 'prevu' || finie(actuelle?.au ?? null)) ? null : (
                <button
                  key={action}
                  type="button"
                  className="fiche-dicter"
                  onClick={() => {
                    setAGerer({ plantationId: plantation, action });
                  }}
                >
                  {action === 'corriger' ? 'Corriger' : 'Arracher'}
                </button>
              ),
            )}
          </div>
        )}
        {suivante !== null && (
          <p data-testid="fiche-suivante" className="fiche-suivante">
            Ensuite : <strong>{suivante.libelle}</strong> à partir du {quand(suivante.du, annee)}
            {actuelle === null && avec !== '' && `, avec ${avec}`}
          </p>
        )}
        {[...aPrevoir].map(([id, libelle]) => {
          const prevoir = lus.get(id);
          return prevoir === undefined ? null : (
            <div key={id} className="fiche-prevoir">
              <h3>
                À prévoir : {libelle}
                {prevoir.nbEmplacements > 1 && <small> · toute la série, {prevoir.nbEmplacements} emplacements</small>}
              </h3>
              {prevoir.besoins.length > 0 && (
                <ul data-testid="fiche-besoins">
                  {prevoir.besoins.map((b) => (
                    <li key={b.cle} data-testid="besoin" data-cle={b.cle} data-valeur={b.valeur}>
                      {b.texte}
                    </li>
                  ))}
                </ul>
              )}
              {prevoir.manques.length > 0 && (
                <p data-testid="fiche-manque" className="fiche-manque">
                  {prevoir.manques.join(' ')}
                </p>
              )}
            </div>
          );
        })}
        {gerant && (
          <div className="fiche-actions fiche-plantation">
            <button type="button" data-testid="fiche-perenne" className="fiche-dicter" aria-label="Culture pérenne" onClick={saisirPerenne}>
              Pérenne
            </button>
          </div>
        )}
      </div>
      {gouttiere?.malComptee === true && (
        <p data-testid={gouttiere.declaree ? 'fiche-sans-places' : 'fiche-en-pains'} className="fiche-manque">
          {gouttiere.declaree
            ? 'Gouttière cultivée sans places : la place libre et les conflits y sont faux tant que ses cultures ne sont pas comptées en pains.'
            : 'Planche dont une culture est comptée en pains : déclarez-la hors-sol, ou comptez en mètres dans « Ma ferme ».'}
          {surDeclarerHorsSol === undefined && ' Demandez au gérant de la corriger.'}
        </p>
      )}
      {surDeclarerHorsSol !== undefined && gouttiere !== null && (gouttiere.malComptee || (gouttiere.fraises && !gouttiere.declaree)) && (
        <button
          type="button"
          data-testid="fiche-hors-sol"
          className="fiche-hors-sol"
          onClick={() => {
            surDeclarerHorsSol(plancheId);
          }}
        >
          Fraises hors-sol ? Le déclarer
        </button>
      )}
      <div className="fiche-actions">
        {surDicter !== undefined && (
          <button
            type="button"
            data-testid="fiche-dicter"
            className="fiche-dicter"
            onClick={() => {
              surDicter(plancheId);
            }}
          >
            Dicter ici
          </button>
        )}
        {surPlanter !== undefined && (actuelle === null || connue !== null) && (
          <button
            type="button"
            data-testid="planter-ici"
            data-secondaire={lundiLibre === undefined ? 'oui' : undefined}
            className="fiche-planter"
            onClick={() => {
              surPlanter({
                emplacementId: plancheId,
                saisonId: plan.saison.id,
                ...(lundiLibre === undefined ? {} : { semaine: semaineDe(lundiLibre) }),
                ...(partielle === null ? {} : { quantite: partielle }),
              });
            }}
          >
            {plusTard && plan.saison.fin >= jour ? `Planter ici dès S${semaineDe(lundiLibre).slice(6)}${lundiLibre.startsWith(annee) ? '' : ` ${lundiLibre.slice(0, 4)}`}` : 'Planter ici'}
          </button>
        )}
      </div>
    </section>
    {aGerer !== null && (
      <Suspense fallback={null}>
        <GererPlantation
          porte={porte}
          plantationId={aGerer.plantationId}
          action={aGerer.action}
          surFermer={() => {
            setAGerer(null);
          }}
        />
      </Suspense>
    )}
    {perenneDans !== null && (
      <Suspense fallback={null}>
        <EcranPlantation
          porte={porte}
          fermeId={perenneDans}
          emplacementId={plancheId}
          surFermer={() => {
            setPerenneDans(null);
          }}
        />
      </Suspense>
    )}
    </>
  );
}
