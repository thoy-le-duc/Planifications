/**
 * T154 — corriger une plantation pérenne (date, variété, nombre de plants) ou noter son arrachage, en entier
 * ou en partie. Le même formulaire depuis Planches et depuis la fiche de planche de la 3D. Rien n'est écrit
 * avant la confirmation, qui nomme les planches ; tout s'annule en entier. « Supprimer » reste pour l'erreur
 * de saisie (./SupprimerPlantation.tsx). Un arrachage se défait ou se redate à tout moment, tant que la place
 * n'a pas été reprise.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { arracherPlantation, corrigerDateArrachage, corrigerPlantation, dateEnClair, libellePlantee, type DatePlantation, type ResultatCorrection, type SuiteDePlantation } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { comparerNoms, libelleCulture } from '../serie/calculs.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { conflitsPlantation, lieuPlantation, placeReprise } from './calculs.ts';
import { ChampDate } from './ChampDate.tsx';
import { Codes } from './Codes.tsx';
import { lirePlantables, type PlancheAPlanter } from './donnees.ts';
import {
  lireAutresParties,
  lireEtat,
  lireOrigine,
  lireSuite,
  PlantationChangee,
  preparerAnnulationArrachage,
  preparerArrachages,
  preparerCorrections,
  preparerDateArrachage,
  type Changement,
  type DemandeCorrection,
} from './ecritures.ts';
import '../serie/serie.css';
import './plantation.css';

export type ActionPlantation = 'corriger' | 'arracher' | 'annuler-arrachage' | 'dater-arrachage';

const TITRES: Readonly<Record<ActionPlantation, string>> = {
  corriger: 'Corriger la plantation',
  arracher: 'Noter un arrachage',
  'annuler-arrachage': 'Annuler l’arrachage',
  'dater-arrachage': 'Corriger la date d’arrachage',
};

export interface PlantationFaite {
  readonly titre: string;
  readonly texte: string;
  readonly annuler: () => Promise<null>;
}

export interface ProprietesGererPlantation {
  readonly porte: PorteDonnees;
  readonly plantationId: string;
  readonly action: ActionPlantation;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: string;
  readonly surFermer: () => void;
  /** L'écran porte lui-même « Annuler ». Absent : la confirmation et « Annuler » s'affichent ici. */
  readonly surFait?: (f: PlantationFaite) => void;
}

const DELAI_ANNULER_MS = 10_000;
/** Planches renommées à côté de « Valider » : la liste entière peut être plus bas que l'écran. */
const RAPPEL_MAX = 8;
type LigneLocale = Readonly<Record<string, string | number | null>>;

interface PlancheDePlantation {
  readonly id: string;
  readonly code: string;
  readonly nomZone: string;
  readonly sorte: PlancheAPlanter['sorte'];
  readonly enPlace: boolean;
}
/** Une plantation, ou l'autre partie d'une plantation séparée. */
interface PartieLue {
  readonly plantation: LigneLocale;
  readonly occupations: readonly LigneLocale[];
  readonly planches: readonly PlancheDePlantation[];
  readonly suite: Required<SuiteDePlantation>;
}
interface Lu extends PartieLue {
  readonly espece: string;
  readonly varietes: readonly { readonly id: string; readonly nom: string }[];
  /** Pour les conflits d'une date corrigée : les planches, sans l'occupation de cette plantation. */
  readonly autour: readonly PlancheAPlanter[];
  /** Les planches telles quelles : ce qui a pris la place d'une plantation arrachée. */
  readonly surPlace: readonly PlancheAPlanter[];
  readonly autres: readonly PartieLue[];
  /** Où reviendrait une partie arrachée. */
  readonly origine: PartieLue | null;
}

const nomPlanche = (p: PlancheDePlantation): string => `${p.nomZone} ${p.code}`;
const sorteDe = (v: unknown): PlancheAPlanter['sorte'] => (v === 'rang' || v === 'gouttiere' ? v : 'planche');

async function lirePartie(porte: PorteDonnees, plantation: LigneLocale): Promise<PartieLue> {
  const [occupations, suite] = await Promise.all([
    porte.lire<LigneLocale>(
      `SELECT o.*, e.code, e.sorte, z.nom AS nom_zone FROM occupation o
       JOIN emplacement e ON e.id = o.emplacement_id AND e.ferme_id = o.ferme_id LEFT JOIN zone z ON z.id = e.zone_id AND z.ferme_id = e.ferme_id
       WHERE o.plantation_id = ? AND o.ferme_id = ? AND o.supprime_le IS NULL`,
      [plantation.id ?? '', plantation.ferme_id ?? ''],
    ),
    lireSuite(porte, String(plantation.id)),
  ]);
  const planches = occupations
    .map((o): PlancheDePlantation => ({ id: String(o.emplacement_id), code: String(o.code), nomZone: typeof o.nom_zone === 'string' ? o.nom_zone : '', sorte: sorteDe(o.sorte), enPlace: o.reel_au === null }))
    .sort((a, b) => comparerNoms(a.nomZone, b.nomZone) || comparerNoms(a.code, b.code));
  return { plantation, occupations, planches, suite };
}

async function lire(porte: PorteDonnees, id: string, action: ActionPlantation, aujourdhui: string): Promise<Lu | null> {
  const etat = await lireEtat(porte, id).catch((e: unknown) => {
    if (e instanceof PlantationChangee) return null;
    throw e;
  });
  if (etat === null) return null;
  const { plantation } = etat;
  const fermeId = String(plantation.ferme_id);
  const [partie, especes, varietes, autres, origine] = await Promise.all([
    lirePartie(porte, plantation),
    porte.lire<LigneLocale>('SELECT nom FROM espece WHERE id = ?', [plantation.espece_id ?? '']),
    // La variété notée reste proposée, même retirée de la bibliothèque depuis.
    porte.lire<LigneLocale>('SELECT id, nom FROM variete WHERE espece_id = ? AND (ferme_id = ? OR ferme_id IS NULL) AND (supprime_le IS NULL OR id = ?)', [plantation.espece_id ?? '', fermeId, plantation.variete_id ?? '']),
    action === 'corriger' ? lireAutresParties(porte, etat).then((l) => Promise.all(l.map((e) => lirePartie(porte, e.plantation)))) : [],
    action === 'annuler-arrachage' ? lireOrigine(porte, etat).then((e) => (e === null ? null : lirePartie(porte, e.plantation))) : null,
  ]);
  const plantables = action === 'arracher' ? [] : (await lirePlantables(porte, fermeId, aujourdhui, await lireBibliotheque(porte, fermeId, aujourdhui))).planches;
  const surPlace = plantables.filter((p) => partie.planches.some((x) => x.id === p.id));
  return {
    ...partie,
    espece: String(especes[0]?.nom ?? 'Culture'),
    varietes: varietes.map((v) => ({ id: String(v.id), nom: String(v.nom) })).sort((a, b) => comparerNoms(a.nom, b.nom)),
    autour: surPlace.map((p) => ({ ...p, occupations: p.occupations.filter(({ occupation: { occupant } }) => occupant.sorte !== 'plantation' || occupant.plantationId !== id) })),
    surPlace,
    autres,
    origine,
  };
}

const nomDe = ({ plantation: p, espece, varietes }: Lu, varieteId: string | null, date: string, precision: string | null, jour: string): string =>
  `${libelleCulture({ nomEspece: espece, nomVariete: varietes.find((v) => v.id === varieteId)?.nom ?? null })}, ${libellePlantee(date, precision, jour)}${typeof p.date_arrachage === 'string' ? `, arrachée le ${dateEnClair(p.date_arrachage, 'jour')}` : ''}`;

const MESSAGES: Readonly<Record<PlantationChangee['raison'], string>> = {
  date_invalide: 'Cette date n’existe pas.',
  avant_plantation: 'L’arrachage ne peut pas venir avant la plantation.',
  aucune_planche: 'Plus aucune planche à arracher : fermez, puis rouvrez.',
  planche_inconnue: 'Une de ces planches n’est plus à arracher : fermez, puis rouvrez.',
  apres_arrachage: 'La plantation ne peut pas venir après son arrachage.',
  apres_campagne: 'La plantation ne peut pas venir après une campagne déjà notée.',
  apres_recolte: 'La plantation ne peut pas venir après une récolte déjà notée.',
  pas_arrachee: 'Cette plantation n’est pas arrachée : fermez, puis rouvrez.',
  introuvable: 'Cette plantation n’existe plus : fermez cet écran.',
  changee: 'La plantation a changé entre-temps.',
};

/** La raison du refus, avec ce qui bloque. */
function refusCorrection(r: Extract<ResultatCorrection, { ok: false }>): string {
  if (r.erreur === 'apres_campagne') return `Impossible : la campagne ${String(r.annee)} de cette plantation est déjà notée, elle était plantée avant.`;
  if (r.erreur === 'apres_recolte') return `Impossible : une récolte est déjà notée le ${dateEnClair(r.le, 'jour')}, elle était plantée avant.`;
  return MESSAGES[r.erreur];
}

export function GererPlantation({ porte, plantationId, action, aujourdhui, surFermer, surFait }: ProprietesGererPlantation) {
  const [jour] = useState(() => aujourdhui ?? jourDuTelephone());
  const [lu, setLu] = useState<Lu | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [fait, setFait] = useState<(PlantationFaite & { readonly annulable: boolean }) | null>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const idTitre = useId();

  useEffect(() => {
    titre.current?.focus();
    let actif = true;
    lire(porte, plantationId, action, jour).then(
      (l) => {
        if (!actif) return;
        if (l === null) setMessage(MESSAGES.introuvable);
        else setLu(l);
      },
      (erreur: unknown) => {
        console.error('Plantation illisible', erreur);
        if (actif) setMessage('Ce téléphone n’a pas répondu : fermez, puis réessayez.');
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, plantationId, action, jour]);
  const annulable = fait?.annulable === true;
  useEffect(() => {
    if (!annulable) return undefined;
    const minuterie = setTimeout(() => {
      setFait((f) => (f === null ? null : { ...f, annulable: false }));
    }, DELAI_ANNULER_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [annulable]);

  async function ecrire(dit: { readonly titre: string; readonly texte: string }, preparer: () => Promise<Changement>): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    try {
      const { ordres, retablir } = await preparer();
      await porte.ecrireEnsemble(ordres);
      const f: PlantationFaite = {
        ...dit,
        annuler: async () => {
          await porte.ecrireEnsemble(await retablir());
          return null;
        },
      };
      if (surFait !== undefined) surFait(f);
      else setFait({ ...f, annulable: true });
    } catch (erreur) {
      console.error('Plantation non modifiée', erreur);
      setMessage(`Rien n’a été enregistré. ${erreur instanceof PlantationChangee ? MESSAGES[erreur.raison] : 'Ce téléphone a refusé l’écriture : relisez et réessayez.'}`);
    } finally {
      setOccupe(false);
    }
  }
  async function annuler(f: PlantationFaite): Promise<void> {
    setOccupe(true);
    setMessage(null);
    try {
      await f.annuler();
      setFait({ ...f, titre: 'Annulé', texte: 'tout est comme avant.', annulable: false });
    } catch (erreur) {
      console.error('Plantation : annulation impossible', erreur);
      setMessage(erreur instanceof PlantationChangee ? 'Annulation impossible : la plantation a changé depuis. Rien n’a été défait.' : 'Annulation impossible pour l’instant : c’est encore noté. Réessayez.');
    } finally {
      setOccupe(false);
    }
  }

  return createPortal(
    <div
      className="serie-voile"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitre}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') surFermer();
      }}
    >
      <div className="serie">
        <header className="serie-tete">
          <span className="serie-surtitre">{lu === null ? 'Culture pérenne' : nomDe(lu, texte(lu.plantation.variete_id), String(lu.plantation.date_plantation), texte(lu.plantation.precision_date), jour)}</span>
          <h2 id={idTitre} ref={titre} tabIndex={-1}>
            {TITRES[action]}
          </h2>
        </header>
        {fait !== null || lu === null ? (
          <>
            <div className="serie-corps">
              {fait === null ? (
                message === null && <p className="serie-vide">Lecture de la plantation…</p>
              ) : (
                <section role="status" data-testid="plantation-modifiee" className="serie-carte">
                  <p className="plantation-notee">
                    <strong>{fait.titre} :</strong> {fait.texte}
                  </p>
                  {fait.annulable && (
                    <button type="button" className="serie-bouton-secondaire" disabled={occupe} onClick={() => void annuler(fait)}>
                      Annuler
                    </button>
                  )}
                </section>
              )}
              <Alerte texte={message} />
            </div>
            <footer className="serie-pied">
              <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
                Fermer
              </button>
            </footer>
          </>
        ) : action === 'corriger' ? (
          <Corriger
            lu={lu}
            jour={jour}
            occupe={occupe}
            alerte={<Alerte texte={message} />}
            surFermer={surFermer}
            surEnregistrer={(texteDit, demandes) => void ecrire({ titre: 'Plantation corrigée', texte: texteDit }, () => preparerCorrections(porte, demandes, jour))}
          />
        ) : action === 'annuler-arrachage' ? (
          <AnnulerArrachage
            lu={lu}
            jour={jour}
            occupe={occupe}
            alerte={<Alerte texte={message} />}
            surFermer={surFermer}
            surValider={(texteDit) => void ecrire({ titre: 'Arrachage annulé', texte: texteDit }, () => preparerAnnulationArrachage(porte, plantationId, texte(lu.origine?.plantation.id)))}
          />
        ) : action === 'dater-arrachage' ? (
          <DaterArrachage
            lu={lu}
            jour={jour}
            occupe={occupe}
            alerte={<Alerte texte={message} />}
            surFermer={surFermer}
            surValider={(texteDit, date) => void ecrire({ titre: 'Date d’arrachage corrigée', texte: texteDit }, () => preparerDateArrachage(porte, plantationId, date))}
          />
        ) : (
          <Arracher
            lu={lu}
            jour={jour}
            occupe={occupe}
            alerte={<Alerte texte={message} />}
            surFermer={surFermer}
            surValider={(texteDit, date, emplacementIds) => void ecrire({ titre: 'Arrachage noté', texte: texteDit }, () => preparerArrachages(porte, [{ plantationId, date, emplacementIds }]))}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

const texte = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function Alerte({ texte: t }: { readonly texte: string | null }) {
  return t === null ? null : (
    <p role="alert" className="serie-erreur">
      {t}
    </p>
  );
}

function Pied({ manque, rappel, occupe, bouton, surFermer, surValider }: { readonly manque: string | null; readonly rappel?: string; readonly occupe: boolean; readonly bouton: string; readonly surFermer: () => void; readonly surValider: () => void }) {
  return (
    <footer className="serie-pied">
      {(manque ?? rappel) !== undefined && <p className="serie-aide">{manque ?? rappel}</p>}
      <div className="serie-actions">
        <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
          Fermer
        </button>
        <button type="button" className="serie-bouton-principal" disabled={manque !== null || occupe} onClick={surValider}>
          {bouton}
        </button>
      </div>
    </footer>
  );
}

interface ProprietesFormulaire {
  readonly lu: Lu;
  readonly jour: string;
  readonly occupe: boolean;
  readonly alerte: ReactNode;
  readonly surFermer: () => void;
}

function Corriger({ lu, jour, occupe, alerte, surFermer, surEnregistrer }: ProprietesFormulaire & { readonly surEnregistrer: (texte: string, demandes: readonly DemandeCorrection[]) => void }) {
  const p = lu.plantation;
  const [depart] = useState(() => ({ datePlantation: String(p.date_plantation), precisionDate: (p.precision_date === 'annee' ? 'annee' : 'jour') }) as DatePlantation);
  const [date, setDate] = useState<DatePlantation | null>(depart);
  const [varieteId, setVarieteId] = useState(texte(p.variete_id));
  const [plants, setPlants] = useState(p.nombre_plants === null || p.nombre_plants === undefined ? '' : String(p.nombre_plants));
  /** Null : la question de l'autre partie n'a pas de réponse. */
  const [ensemble, setEnsemble] = useState<boolean | null>(null);
  const [idVariete, idPlants] = [useId(), useId()];
  const nombrePlants = plants.trim() === '' ? null : Number(plants);
  const plantsLus = nombrePlants === null || (Number.isInteger(nombrePlants) && nombrePlants > 0 && nombrePlants <= 1_000_000);
  const essai = date === null ? null : corrigerPlantation({ plantation: p, occupations: lu.occupations, ...lu.suite }, date, jour);
  // Date et variété valent pour toute la plantation d'origine ; le nombre de plants, pour chaque partie.
  const commun = date !== null && (date.datePlantation !== depart.datePlantation || date.precisionDate !== depart.precisionDate || varieteId !== texte(p.variete_id));
  const demander = commun && lu.autres.length > 0;
  const refusAutre = date === null || !demander || ensemble !== true ? undefined : lu.autres.map((x) => ({ x, r: corrigerPlantation({ plantation: x.plantation, occupations: x.occupations, ...x.suite }, date, jour) })).find((y) => !y.r.ok);
  const identique = date !== null && !commun && nombrePlants === (p.nombre_plants ?? null);
  const manque =
    date === null
      ? 'Donnez l’année de plantation (cette année ou avant), ou le jour exact s’il est à venir.'
      : essai?.ok === false
        ? refusCorrection(essai)
        : !plantsLus
          ? 'Le nombre de plants est un nombre entier.'
          : identique
            ? 'Rien n’est changé pour l’instant.'
            : demander && ensemble === null
              ? 'Dites si l’autre partie est à corriger aussi.'
              : refusAutre?.r.ok === false
                ? `L’autre partie (${codesDe(refusAutre.x)}) : ${refusCorrection(refusAutre.r)}`
                : null;
  const conflits = useMemo(() => (date === null || p.date_arrachage != null ? [] : conflitsPlantation(lu.autour, date.datePlantation, date.precisionDate, jour)), [lu, p, date, jour]);
  const nom = date === null ? null : `${nomDe(lu, varieteId, date.datePlantation, date.precisionDate, jour)}${nombrePlants === null ? '' : `, ${String(nombrePlants)} plants`}`;
  return (
    <div data-testid="corriger-plantation" className="plantation-formulaire">
      <div className="serie-corps">
        {alerte}
        <section className="serie-carte">
          <ChampDate valeur={depart} aujourdhui={jour} classe="plantation-champ" aVenir surDate={setDate} />
        </section>
        <section className="serie-carte">
          {lu.varietes.length > 0 && (
            <>
              <label className="serie-etiquette" htmlFor={idVariete}>
                Variété (facultative)
              </label>
              <select
                id={idVariete}
                className="serie-champ"
                value={varieteId ?? ''}
                onChange={(e) => {
                  setVarieteId(e.target.value === '' ? null : e.target.value);
                }}
              >
                <option value="">Sans préciser</option>
                {lu.varietes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nom}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="plantation-champ">
            <label htmlFor={idPlants}>Nombre de plants (facultatif)</label>
            <input
              id={idPlants}
              type="number"
              inputMode="numeric"
              min={1}
              value={plants}
              onChange={(e) => {
                setPlants(e.target.value);
              }}
            />
          </div>
        </section>
        {lu.autres.length > 0 && (
          <section className="serie-carte" data-testid="autre-partie">
            <span className="serie-etiquette">L’autre partie de cette plantation</span>
            {lu.autres.map((x) => (
              <p key={String(x.plantation.id)} className="plantation-lieu">
                {typeof x.plantation.date_arrachage === 'string' ? `Arrachée le ${dateEnClair(x.plantation.date_arrachage, 'jour')}` : 'En place'} : <Codes texte={lieuPlantation(x.planches)} />
              </p>
            ))}
            {demander && (
              <div role="group" aria-label="Corriger aussi l’autre partie ?" className="plantation-choix">
                {([true, false] as const).map((v) => (
                  <button
                    key={String(v)}
                    type="button"
                    aria-pressed={ensemble === v}
                    onClick={() => {
                      setEnsemble(v);
                    }}
                  >
                    {v ? 'Corriger aussi l’autre partie' : 'Seulement celle-ci'}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        <section className="serie-carte" aria-live="polite">
          <span className="serie-etiquette">Ce qui sera noté</span>
          {nom !== null && <p className="plantation-notee">{nom}</p>}
          <p className="plantation-lieu">
            <Codes texte={lieuPlantation(lu.planches)} />
          </p>
          {conflits.length > 0 && (
            <p data-testid="conflits-plantation" className="serie-erreur">
              {conflits.join(' ')}
            </p>
          )}
        </section>
      </div>
      <Pied
        manque={manque}
        occupe={occupe}
        bouton="Enregistrer la correction"
        surFermer={surFermer}
        surValider={() => {
          if (date === null || nom === null) return;
          const aussi = demander && ensemble === true ? lu.autres : [];
          surEnregistrer(aussi.length === 0 ? nom : `${nom} ; l’autre partie aussi (${aussi.map(codesDe).join(', ')})`, [
            { plantationId: String(p.id), correction: { ...date, varieteId, nombrePlants } },
            ...aussi.map((x) => ({ plantationId: String(x.plantation.id), correction: { ...date, varieteId } })),
          ]);
        }}
      />
    </div>
  );
}

const codesDe = (x: PartieLue): string => x.planches.map((y) => y.code).join(', ');

/** Ce qui empêche de rouvrir ces planches, ou d'y rester plus longtemps. */
function empechements(lu: Lu, jusque: string | null): readonly string[] {
  const horsService = lu.planches.filter((x) => !lu.surPlace.some((y) => y.id === x.id)).map((x) => `${x.code} : planche retirée du plan`);
  return [...horsService, ...placeReprise(lu.surPlace, String(lu.plantation.id), jusque)];
}

function PlaceReprise({ dits }: { readonly dits: readonly string[] }) {
  return dits.length === 0 ? null : (
    <div data-testid="place-reprise" role="alert" className="serie-erreur">
      <p className="plantation-lieu">La place a été reprise depuis :</p>
      <ul>
        {dits.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
    </div>
  );
}

function AnnulerArrachage({ lu, occupe, alerte, surFermer, surValider }: ProprietesFormulaire & { readonly surValider: (texte: string) => void }) {
  const { plantation: p, origine } = lu;
  const reprises = empechements(lu, null);
  const lieu = lieuPlantation(lu.planches);
  return (
    <div data-testid="annuler-arrachage" className="plantation-formulaire">
      <div className="serie-corps">
        {alerte}
        <PlaceReprise dits={reprises} />
        <section className="serie-carte">
          <span className="serie-etiquette">Ces planches seront de nouveau en place</span>
          <p data-testid="planches-rouvertes" className="plantation-lieu">
            <Codes texte={lieu} />
          </p>
          <p className="serie-aide">Comme si l’arrachage du {dateEnClair(String(p.date_arrachage), 'jour')} n’avait pas eu lieu.</p>
          <p className="serie-aide">
            {origine === null ? (
              'Elles rouvrent à part, avec leur propre fiche.'
            ) : (
              <>
                Elles rejoignent le reste de la plantation : <Codes texte={codesDe(origine)} />.
              </>
            )}
          </p>
          {origine !== null && typeof p.nombre_plants === 'number' && <p className="serie-aide">Les {p.nombre_plants} plants notés sur la partie arrachée ne s’ajoutent pas à ceux du reste : corrigez ce nombre ensuite.</p>}
        </section>
      </div>
      <Pied
        manque={reprises.length > 0 ? 'La place est prise : déplacez ou supprimez d’abord cette culture.' : null}
        occupe={occupe}
        bouton="Oui, annuler l’arrachage"
        surFermer={surFermer}
        surValider={() => {
          surValider(`${lu.espece} de nouveau en place · ${lieu}`);
        }}
      />
    </div>
  );
}

function DaterArrachage({ lu, jour, occupe, alerte, surFermer, surValider }: ProprietesFormulaire & { readonly surValider: (texte: string, date: string) => void }) {
  const avant = String(lu.plantation.date_arrachage);
  const [date, setDate] = useState(avant);
  const idDate = useId();
  const essai = corrigerDateArrachage({ plantation: lu.plantation, occupations: lu.occupations }, date);
  const reprises = essai.ok && date > avant ? empechements(lu, date) : [];
  const manque =
    date === avant
      ? 'Rien n’est changé pour l’instant.'
      : date > jour
        ? 'Un arrachage se note une fois fait : aujourd’hui ou avant.'
        : !essai.ok
          ? MESSAGES[essai.erreur]
          : reprises.length > 0
            ? 'La place était déjà reprise à cette date.'
            : null;
  const lieu = lieuPlantation(lu.planches);
  return (
    <div data-testid="corriger-arrachage" className="plantation-formulaire">
      <div className="serie-corps">
        {alerte}
        <section className="serie-carte">
          <div className="plantation-champ">
            <label htmlFor={idDate}>Date d’arrachage</label>
            <input
              id={idDate}
              type="date"
              max={jour}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
              }}
            />
          </div>
        </section>
        <PlaceReprise dits={reprises} />
        <section className="serie-carte">
          <span className="serie-etiquette">Planches concernées</span>
          <p className="plantation-lieu">
            <Codes texte={lieu} />
          </p>
        </section>
      </div>
      <Pied
        manque={manque}
        occupe={occupe}
        bouton="Enregistrer la date"
        surFermer={surFermer}
        surValider={() => {
          surValider(`${lu.espece}, arrachée le ${dateEnClair(date, 'jour')} · ${lieu}`, date);
        }}
      />
    </div>
  );
}

function Arracher({ lu, jour, occupe, alerte, surFermer, surValider }: ProprietesFormulaire & { readonly surValider: (texte: string, date: string, emplacementIds: readonly string[]) => void }) {
  const p = lu.plantation;
  const [date, setDate] = useState(jour);
  const [facon, setFacon] = useState<'toute' | 'certaines' | null>(null);
  const [cochees, setCochees] = useState<ReadonlySet<string>>(new Set());
  const idDate = useId();
  const enPlace = lu.planches.filter((x) => x.enPlace);
  const choisies = facon === 'toute' ? enPlace : facon === 'certaines' ? enPlace.filter((x) => cochees.has(x.id)) : [];
  const restent = enPlace.filter((x) => !choisies.includes(x));
  const essai = arracherPlantation({ plantation: p, occupations: lu.occupations, date, emplacementIds: choisies.map((x) => x.id) }, () => 'essai');
  const manque =
    enPlace.length === 0
      ? 'Tout est déjà arraché.'
      : facon === null
        ? 'Choisissez : toute la plantation, ou certaines planches.'
        : choisies.length === 0
          ? 'Cochez les planches arrachées.'
          : date > jour
            ? 'Un arrachage se note une fois fait : aujourd’hui ou avant.'
            : essai.ok
              ? null
              : MESSAGES[essai.erreur];
  const lieu = lieuPlantation(choisies);
  return (
    <div data-testid="arracher-plantation" className="plantation-formulaire">
      <div className="serie-corps">
        {alerte}
        <section className="serie-carte">
          <div className="plantation-champ">
            <label htmlFor={idDate}>Date d’arrachage</label>
            <input
              id={idDate}
              type="date"
              max={jour}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
              }}
            />
          </div>
        </section>
        <section className="serie-carte">
          <div role="group" aria-label="Quelles planches" className="plantation-choix">
            {(
              [
                ['toute', 'Toute la plantation'],
                ['certaines', 'Certaines planches'],
              ] as const
            ).map(([cle, libelle]) => (
              <button
                key={cle}
                type="button"
                aria-pressed={facon === cle}
                onClick={() => {
                  setFacon(cle);
                }}
              >
                {libelle}
              </button>
            ))}
          </div>
          {facon === 'certaines' && (
            <div className="plantation-planches">
              {enPlace.map((x) => (
                <label key={x.id}>
                  <input
                    type="checkbox"
                    aria-label={nomPlanche(x)}
                    checked={cochees.has(x.id)}
                    onChange={(e) => {
                      const suite = new Set(cochees);
                      if (e.target.checked) suite.add(x.id);
                      else suite.delete(x.id);
                      setCochees(suite);
                    }}
                  />
                  <span>{x.code}</span>
                </label>
              ))}
            </div>
          )}
        </section>
        <section className="serie-carte" aria-live="polite">
          <span className="serie-etiquette">Ce qui sera noté arraché</span>
          <p data-testid="planches-arrachees" className="plantation-lieu">
            {choisies.length === 0 ? 'Aucune planche choisie.' : <Codes texte={lieu} />}
          </p>
          {choisies.length > 0 && restent.length > 0 && (
            <p className="serie-aide">
              Restent en place : <Codes texte={restent.map((x) => x.code).join(', ')} />.
            </p>
          )}
          {choisies.length > 0 && restent.length > 0 && typeof p.nombre_plants === 'number' && (
            <p className="serie-aide">Les {p.nombre_plants} plants notés restent sur les planches en place : touchez ensuite « Corriger » pour mettre le bon nombre.</p>
          )}
          <p className="serie-aide">Le passé reste visible ; la place est libre dès ce jour-là.</p>
        </section>
      </div>
      <Pied
        manque={manque}
        occupe={occupe}
        bouton="Valider l’arrachage"
        rappel={`${String(choisies.length)} sur ${String(enPlace.length)}${choisies.length > RAPPEL_MAX ? ', nommées plus haut' : ` : ${choisies.map((x) => x.code).join(', ')}`}`}
        surFermer={surFermer}
        surValider={() => {
          surValider(`${lu.espece}, le ${dateEnClair(date, 'jour')} · ${lieu}`, date, choisies.map((x) => x.id));
        }}
      />
    </div>
  );
}
