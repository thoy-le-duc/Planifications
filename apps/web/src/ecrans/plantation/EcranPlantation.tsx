/**
 * T142 — saisir une plantation pérenne (asperges, kiwis, pivoines) sans la voix : quoi, quand (l'année
 * suffit), sur quelles planches. Le choix des planches, la vérification et les lignes écrites sont ceux
 * de la dictée (@planif/core/plantation, ./calculs.ts, ./ecritures.ts). Rien n'est écrit avant
 * « Enregistrer » ; « Annuler » défait tout pendant 10 s. Ouvert depuis Planches et depuis la fiche de la 3D.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { choisirPlanches, libellePlantee, type DatePlantation, type GroupePlanches } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { comparerNoms, libelleCulture, type Bibliotheque } from '../serie/calculs.ts';
import { lireBibliotheque } from '../serie/donnees.ts';
import { conflitsPlantation, ERREURS_CHOIX, lieuPlantation, nonPlacees, peutEtreEncore, phraseNonPlacees, plantationAEcrire } from './calculs.ts';
import { ChampDate } from './ChampDate.tsx';
import { Codes } from './Codes.tsx';
import { lirePlantables, type DonneesPlantation } from './donnees.ts';
import { ordresPlantation, phraseGardees, phraseRecoltee, preparerSuppression } from './ecritures.ts';
import '../serie/serie.css';
import './plantation.css';
import { DessinCulture } from '../../ui/DessinCulture.tsx';

export interface ProprietesEcranPlantation {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** Planche d'où l'on vient (fiche de la 3D) : cochée d'emblée. */
  readonly emplacementId?: string | undefined;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: () => string;
  readonly surFermer: () => void;
}

const DELAI_ANNULER_MS = 10_000;
type Facon = 'zone' | 'droite' | 'gauche' | 'reste' | 'cochees';
const FACONS: readonly (readonly [Facon, string])[] = [
  ['zone', 'Toute la zone'],
  ['droite', 'À droite'],
  ['gauche', 'À gauche'],
  ['reste', 'Le reste'],
  ['cochees', 'Je les coche'],
];

interface Lu {
  readonly bib: Bibliotheque;
  readonly plantables: DonneesPlantation;
}
interface Fait {
  readonly texte: string;
  readonly id: string;
  readonly annulable: boolean;
}

export function EcranPlantation({ porte, fermeId, emplacementId, aujourdhui = jourDuTelephone, surFermer }: ProprietesEcranPlantation) {
  const [jour] = useState(aujourdhui);
  const [lu, setLu] = useState<Lu | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [fait, setFait] = useState<Fait | null>(null);
  const [occupe, setOccupe] = useState(false);
  /** Une saisie de plus : le formulaire repart vide, sur la ferme relue. */
  const [tour, setTour] = useState(0);
  const titre = useRef<HTMLHeadingElement>(null);
  const idTitre = useId();

  useEffect(() => {
    let actif = true;
    lireBibliotheque(porte, fermeId, jour)
      .then(async (bib) => ({ bib, plantables: await lirePlantables(porte, fermeId, jour, bib) }))
      .then(
        (l) => {
          if (actif) setLu(l);
        },
        (erreur: unknown) => {
          console.error('Plantation : ferme illisible', erreur);
          if (actif) setMessage('La ferme n’a pas pu se lire sur ce téléphone. Fermez, puis rouvrez cet écran.');
        },
      );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, tour]);
  useEffect(() => {
    titre.current?.focus();
  }, []);

  const annulable = fait?.annulable === true ? fait.id : null;
  useEffect(() => {
    if (annulable === null) return undefined;
    const minuterie = setTimeout(() => {
      setFait((f) => (f === null ? null : { ...f, annulable: false }));
    }, DELAI_ANNULER_MS);
    return () => {
      clearTimeout(minuterie);
    };
  }, [annulable]);

  async function enregistrer(texte: string, plantation: ReturnType<typeof plantationAEcrire>): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    try {
      const { id, ordres } = ordresPlantation(fermeId, plantation);
      await porte.ecrireEnsemble(ordres);
      setFait({ texte, id, annulable: true });
    } catch (erreur) {
      console.error('Plantation non enregistrée', erreur);
      setMessage('Rien n’a été enregistré : ce téléphone a refusé l’écriture. Relisez et réessayez.');
    } finally {
      setOccupe(false);
    }
  }
  async function annuler(id: string): Promise<void> {
    setOccupe(true);
    try {
      const { ordres, gardees } = await preparerSuppression(porte, [id]);
      await porte.ecrireEnsemble(ordres);
      autre(['Annulé : rien n’est planté.', phraseGardees(gardees, jour)].filter((x) => x !== null).join(' '));
    } catch (erreur) {
      console.error('Plantation : annulation impossible', erreur);
      const recoltee = phraseRecoltee(erreur, jour);
      // Déjà récoltée (T178) : réessayer n'y changerait rien.
      if (recoltee !== null) setFait((f) => (f === null ? null : { ...f, annulable: false }));
      setMessage(recoltee === null ? 'Annulation impossible pour l’instant : la plantation est encore notée. Réessayez.' : `Pas annulé, la plantation reste notée. ${recoltee}`);
    } finally {
      setOccupe(false);
    }
  }
  function autre(dit: string | null): void {
    setFait(null);
    setLu(null);
    setMessage(dit);
    setTour((n) => n + 1);
  }

  return (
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
          <span className="serie-surtitre">Asperges, kiwis, pivoines…</span>
          <h2 id={idTitre} ref={titre} tabIndex={-1}>
            Culture pérenne
          </h2>
        </header>
        {fait !== null ? (
          <>
            <div className="serie-corps">
              <section role="status" data-testid="plantation-notee" className="serie-carte">
                <p className="plantation-notee">
                  <strong>C’est noté.</strong> {fait.texte}
                </p>
                {fait.annulable && (
                  <button type="button" className="serie-bouton-secondaire" disabled={occupe} onClick={() => void annuler(fait.id)}>
                    Annuler
                  </button>
                )}
              </section>
              {message !== null && (
                <p role="alert" className="serie-erreur">
                  {message}
                </p>
              )}
            </div>
            <footer className="serie-pied">
              <div className="serie-actions">
                <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
                  Fermer
                </button>
                <button
                  type="button"
                  className="serie-bouton-principal"
                  disabled={occupe}
                  onClick={() => {
                    autre(null);
                  }}
                >
                  Planter autre chose
                </button>
              </div>
            </footer>
          </>
        ) : lu === null ? (
          <>
            <div className="serie-corps">
              <p className="serie-vide">{message ?? 'Lecture de la ferme…'}</p>
            </div>
            <footer className="serie-pied">
              <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
                Fermer
              </button>
            </footer>
          </>
        ) : (
          <Formulaire key={tour} lu={lu} jour={jour} depart={tour === 0 ? emplacementId : undefined} message={message} occupe={occupe} surFermer={surFermer} surEnregistrer={(t, p) => void enregistrer(t, p)} />
        )}
      </div>
    </div>
  );
}

/** Par-dessus tout l'écran, 3D comprise (la fiche d'une planche vit dans un cadre qui se transforme). */
export function EcranPlantationFlottant(p: ProprietesEcranPlantation) {
  return createPortal(<EcranPlantation {...p} />, document.body);
}

interface ProprietesFormulaire {
  readonly lu: Lu;
  readonly jour: string;
  readonly depart: string | undefined;
  readonly message: string | null;
  readonly occupe: boolean;
  readonly surFermer: () => void;
  readonly surEnregistrer: (texte: string, p: ReturnType<typeof plantationAEcrire>) => void;
}

function Formulaire({ lu: { bib, plantables }, jour, depart, message, occupe, surFermer, surEnregistrer }: ProprietesFormulaire) {
  const { planches } = plantables;
  const zones = useMemo(() => [...new Map(planches.map((p) => [p.zoneId, p.nomZone]))].sort(([, a], [, b]) => comparerNoms(a, b)), [planches]);
  const perennes = useMemo(() => bib.especes.filter((e) => e.perenne === true).sort((a, b) => comparerNoms(a.nom, b.nom)), [bib]);
  const venue = planches.find((p) => p.id === depart);
  const [especeId, setEspeceId] = useState('');
  const [varieteId, setVarieteId] = useState('');
  const [date, setDate] = useState<DatePlantation | null>(null);
  const [zoneId, setZoneId] = useState(venue?.zoneId ?? (zones.length === 1 ? (zones[0]?.[0] ?? '') : ''));
  const [facon, setFacon] = useState<Facon | null>(venue === undefined ? null : 'cochees');
  const [nombre, setNombre] = useState('');
  const [droiteVers, setDroiteVers] = useState<'nord' | 'sud' | null>(null);
  const [cochees, setCochees] = useState<ReadonlySet<string>>(() => new Set(venue === undefined ? [] : [venue.id]));
  const [plants, setPlants] = useState('');
  const [idCulture, idVariete, idZone, idNombre, idPlants] = [useId(), useId(), useId(), useId(), useId()];

  const siennes = useMemo(() => planches.filter((p) => p.zoneId === zoneId), [planches, zoneId]);
  const cote = facon === 'droite' || facon === 'gauche' ? facon : null;
  const groupe = ((): GroupePlanches | null => {
    if (zoneId === '' || facon === null) return null;
    if (cote !== null) return /^\d+$/.test(nombre) && Number(nombre) > 0 ? { sorte: 'cote', cote, nombre: Number(nombre) } : null;
    if (facon === 'cochees') return cochees.size === 0 ? null : { sorte: 'liste', ids: [...cochees] };
    return { sorte: facon === 'reste' ? 'reste' : 'zone' };
  })();
  const choix = groupe === null ? null : choisirPlanches(siennes, [groupe], { occupees: siennes.filter((p) => p.occupee).map((p) => p.id), ...(droiteVers === null ? {} : { droiteVers }) });
  const ids = choix?.ok === true ? (choix.groupes[0] ?? []) : [];
  const retenues = ids.flatMap((id) => siennes.find((p) => p.id === id) ?? []);
  const enCause = choix?.ok === false ? choix.planches.flatMap((id) => siennes.find((p) => p.id === id)?.code ?? []) : [];
  const encore = date === null ? [] : peutEtreEncore(retenues, date.datePlantation, jour);
  const conflits = date === null ? [] : conflitsPlantation(retenues, date.datePlantation, date.precisionDate, jour);
  const pasPlacees = nonPlacees(retenues);

  const espece = perennes.find((e) => e.id === especeId);
  const varietes = bib.varietes.filter((v) => v.especeId === especeId).sort((a, b) => comparerNoms(a.nom, b.nom));
  const nombrePlants = plants.trim() === '' ? null : Number(plants);
  const plantsLus = nombrePlants === null || (Number.isInteger(nombrePlants) && nombrePlants > 0 && nombrePlants <= 1_000_000);
  const manque =
    espece === undefined
      ? 'Choisissez la culture.'
      : date === null
        ? 'Donnez l’année de plantation (cette année ou avant), ou le jour exact s’il est à venir.'
        : zoneId === ''
          ? 'Choisissez la zone.'
          : retenues.length === 0
            ? 'Choisissez les planches.'
            : plantsLus
              ? null
              : 'Le nombre de plants est un nombre entier.';
  const quoi = espece === undefined || date === null ? null : `${libelleCulture({ nomEspece: espece.nom, nomVariete: varietes.find((v) => v.id === varieteId)?.nom ?? null })}, ${libellePlantee(date.datePlantation, date.precisionDate, jour)}`;
  const lieu = lieuPlantation(retenues);

  return (
    <>
      <div className="serie-corps">
        {message !== null && (
          <p role="status" className="serie-aide">
            {message}
          </p>
        )}
        {perennes.length === 0 && <p className="serie-vide">Aucune culture pérenne sur ce téléphone : synchronisez, la bibliothèque commune en contient (asperge, kiwi, pivoine).</p>}
        <section className="serie-carte">
          <label className="serie-etiquette" htmlFor={idCulture}>
            Culture
          </label>
          <div className="serie-culture">
            <DessinCulture espece={espece?.nom ?? ''} famille={bib.familles.get(espece?.familleId ?? '')?.nom ?? null} taille={56} />
            <select
              id={idCulture}
              className="serie-champ serie-culture-texte"
              value={especeId}
              onChange={(e) => {
                setEspeceId(e.target.value);
                setVarieteId('');
              }}
            >
              <option value="">Choisir…</option>
              {perennes.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nom}
                </option>
              ))}
            </select>
          </div>
          {varietes.length > 0 && (
            <>
              <label className="serie-etiquette" htmlFor={idVariete}>
                Variété (facultative)
              </label>
              <select
                id={idVariete}
                className="serie-champ"
                value={varieteId}
                onChange={(e) => {
                  setVarieteId(e.target.value);
                }}
              >
                <option value="">Sans préciser</option>
                {varietes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nom}
                  </option>
                ))}
              </select>
            </>
          )}
        </section>
        <section className="serie-carte">
          <ChampDate valeur={null} aujourdhui={jour} classe="plantation-champ" aVenir surDate={setDate} />
        </section>
        <section className="serie-carte">
          <label className="serie-etiquette" htmlFor={idZone}>
            Zone
          </label>
          <select
            id={idZone}
            className="serie-champ"
            value={zoneId}
            onChange={(e) => {
              setZoneId(e.target.value);
              setCochees(new Set());
              setDroiteVers(null);
            }}
          >
            <option value="">Choisir…</option>
            {zones.map(([id, nom]) => (
              <option key={id} value={id}>
                {nom}
              </option>
            ))}
          </select>
          {zoneId !== '' && (
            <div role="group" aria-label="Quelles planches" className="plantation-choix">
              {FACONS.map(([cle, libelle]) => (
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
          )}
          {cote !== null && zoneId !== '' && (
            <div className="plantation-champ">
              <label htmlFor={idNombre}>Combien de planches</label>
              <input
                id={idNombre}
                type="number"
                inputMode="numeric"
                min={1}
                max={siennes.length}
                value={nombre}
                onChange={(e) => {
                  setNombre(e.target.value);
                }}
              />
            </div>
          )}
          {facon === 'cochees' && zoneId !== '' && (
            <div className="plantation-planches">
              {siennes.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    aria-label={`${p.nomZone} ${p.code}`}
                    checked={cochees.has(p.id)}
                    onChange={(e) => {
                      const suite = new Set(cochees);
                      if (e.target.checked) suite.add(p.id);
                      else suite.delete(p.id);
                      setCochees(suite);
                    }}
                  />
                  <span>{p.code}</span>
                </label>
              ))}
            </div>
          )}
          {choix?.ok === false && (
            <p role="status" data-testid="choix-refuse" className="serie-erreur">
              {ERREURS_CHOIX[choix.erreur]}
              {enCause.length > 0 && choix.erreur !== 'rangs_est_ouest' && ` En cause : ${enCause.join(', ')}.`}
            </p>
          )}
          {cote !== null && ((choix?.ok === false && choix.erreur === 'rangs_est_ouest') || droiteVers !== null) && (
            <div className="plantation-choix">
              {(['nord', 'sud'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={droiteVers === v}
                  onClick={() => {
                    setDroiteVers(v);
                  }}
                >
                  Droite = {v}
                </button>
              ))}
            </div>
          )}
        </section>
        {/* Ce qui sera écrit, en clair : à relire avant « Enregistrer ». */}
        <section className="serie-carte" aria-live="polite">
          <span className="serie-etiquette">Ce qui sera noté</span>
          {quoi !== null && <p className="plantation-notee">{quoi}</p>}
          <p data-testid="planches-retenues" className="plantation-lieu">
            {retenues.length === 0 ? 'Aucune planche choisie.' : <Codes texte={lieu} />}
          </p>
          {encore.length > 0 && (
            <p data-testid="encore-occupee" className="serie-aide">
              {encore.slice(0, 4).join(' ; ')}
              {encore.length > 4 && ` ; et ${String(encore.length - 4)} autres`}. À vérifier sur place.
            </p>
          )}
          {conflits.length > 0 && (
            <p data-testid="conflits-plantation" className="serie-erreur">
              {conflits.join(' ')}
            </p>
          )}
          {pasPlacees.length > 0 && <p className="serie-aide">{phraseNonPlacees(pasPlacees)}</p>}
          {cote !== null && retenues.length > 0 && (
            <div className="plantation-choix">
              <button
                type="button"
                onClick={() => {
                  setFacon(cote === 'droite' ? 'gauche' : 'droite');
                }}
              >
                Inverser droite et gauche
              </button>
            </div>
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
      </div>
      <footer className="serie-pied">
        {manque !== null && <p className="serie-aide">{manque}</p>}
        <div className="serie-actions">
          <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
            Fermer
          </button>
          <button
            type="button"
            className="serie-bouton-principal"
            disabled={manque !== null || occupe}
            onClick={() => {
              if (espece === undefined || date === null || quoi === null) return;
              surEnregistrer(`${quoi} · ${lieu}`, plantationAEcrire({ especeId: espece.id, varieteId: varieteId === '' ? null : varieteId }, date, retenues, nombrePlants));
            }}
          >
            Enregistrer
          </button>
        </div>
      </footer>
    </>
  );
}
