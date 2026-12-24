/**
 * T152 — « Fraises hors-sol ? Le déclarer » : une ou plusieurs planches passent en gouttières, avec leurs
 * pains ; les cultures en cours et à venir se comptent en pains dans la même écriture, les passées gardent
 * leurs mètres, l'abri ne change pas. Tout se relit avant « Déclarer » ; ensuite, un bandeau pour annuler
 * en entier. Par-dessus tout l'écran, 3D comprise. Gérant seulement (le serveur refuse les autres).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { besoinsDeSaisie, blocages, painsProposes, planchesProposees, preparer, sansPlaces, type Choix } from './calculs.ts';
import { lireHorsSol, type DonneesHorsSol } from './donnees.ts';
import { declarer, FermeChangee, type ContexteHorsSol } from './ecritures.ts';
import '../serie/serie.css';
import './hors-sol.css';

export interface ProprietesDeclarerHorsSol {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** Planche d'où l'on vient : cochée d'emblée, elle donne la zone. */
  readonly plancheId: string;
  /** 'AAAA-MM-JJ' ; défaut : jour du téléphone. */
  readonly aujourdhui?: () => string;
  readonly maintenant?: () => Date;
  /** Fermé sans déclarer, ou bandeau refermé. */
  readonly surFermer: () => void;
}

const horloge = (): Date => new Date();
/** Un nombre entier, ou rien : ni « 2,5 », ni « 0 ». */
const entier = (t: string): number | null => (/^\s*[1-9]\d{0,6}\s*$/.test(t) ? Number(t) : null);
const enTexte = (n: number | null): string => (n === null ? '' : String(n));

interface Fait {
  readonly texte: string;
  /** Null : ne s'annule pas. */
  readonly annuler: (() => Promise<void>) | null;
}

export function DeclarerHorsSol({ porte, fermeId, plancheId, aujourdhui = jourDuTelephone, maintenant = horloge, surFermer }: ProprietesDeclarerHorsSol) {
  const [jour] = useState(aujourdhui);
  const ctx = useMemo<ContexteHorsSol>(() => ({ porte, fermeId, aujourdhui: jour, maintenant }), [porte, fermeId, jour, maintenant]);
  const [donnees, setDonnees] = useState<DonneesHorsSol | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [fait, setFait] = useState<Fait | null>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const idTitre = useId();

  useEffect(() => {
    let actif = true;
    lireHorsSol((sql, p) => porte.lire(sql, p), fermeId, jour).then(
      (d) => {
        if (actif) setDonnees(d);
      },
      (erreur: unknown) => {
        console.error('Hors-sol : ferme illisible', erreur);
        if (actif) setMessage('La ferme n’a pas pu se lire sur ce téléphone. Fermez, puis rouvrez cet écran.');
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour]);
  useEffect(() => {
    titre.current?.focus();
  }, []);

  async function valider(choix: Choix, preparation: Extract<ReturnType<typeof preparer>, { ok: true }>): Promise<void> {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    try {
      const annuler = await declarer(ctx, choix, preparation.ecritures);
      const codes = [...new Set(preparation.lignes.map((l) => l.code))];
      setFait({ texte: `${codes.length > 4 ? `${String(codes.length)} planches` : codes.join(', ')} : hors-sol, en pains`, annuler });
    } catch (erreur) {
      console.error('Hors-sol : déclaration non enregistrée', erreur);
      setMessage(erreur instanceof FermeChangee ? erreur.message : 'Rien n’a été enregistré : ce téléphone a refusé l’écriture. Réessayez.');
    } finally {
      setOccupe(false);
    }
  }
  async function annuler(defaire: () => Promise<void>): Promise<void> {
    setOccupe(true);
    try {
      await defaire();
      surFermer();
    } catch (erreur) {
      console.error('Hors-sol : annulation impossible', erreur);
      setMessage(erreur instanceof FermeChangee ? erreur.message : 'Annulation impossible pour l’instant : les planches sont encore hors-sol. Réessayez.');
      if (erreur instanceof FermeChangee) setFait((f) => (f === null ? null : { ...f, annuler: null }));
      setOccupe(false);
    }
  }

  if (fait !== null) {
    const { annuler: defaire } = fait;
    return createPortal(
      <div data-testid="saisie-annulable" role="status" className="hors-sol-bandeau">
        <span>
          <strong>{message === null ? 'Enregistré' : 'Annulation impossible'}</strong> {message ?? fait.texte}
        </span>
        <div>
          {defaire !== null && (
            <button type="button" disabled={occupe} onClick={() => void annuler(defaire)}>
              Annuler
            </button>
          )}
          <button type="button" onClick={surFermer}>
            OK
          </button>
        </div>
      </div>,
      document.body,
    );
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
          <span className="serie-surtitre">Pains, sacs ou pots sur gouttière</span>
          <h2 id={idTitre} ref={titre} tabIndex={-1}>
            Fraises hors-sol
          </h2>
        </header>
        {donnees === null ? (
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
          <Formulaire donnees={donnees} plancheId={plancheId} jour={jour} message={message} occupe={occupe} surFermer={surFermer} surValider={(c, p) => void valider(c, p)} />
        )}
      </div>
    </div>,
    document.body,
  );
}

interface ProprietesFormulaire {
  readonly donnees: DonneesHorsSol;
  readonly plancheId: string;
  readonly jour: string;
  readonly message: string | null;
  readonly occupe: boolean;
  readonly surFermer: () => void;
  readonly surValider: (choix: Choix, preparation: Extract<ReturnType<typeof preparer>, { ok: true }>) => void;
}

function Formulaire({ donnees, plancheId, jour, message, occupe, surFermer, surValider }: ProprietesFormulaire) {
  const [ajoutees, setAjoutees] = useState<readonly string[]>([]);
  const [cochees, setCochees] = useState<ReadonlySet<string>>(() => new Set([plancheId]));
  // Ce qui est saisi ; absent : la valeur proposée.
  const [pains, setPains] = useState<Readonly<Record<string, string>>>({});
  const [plants, setPlants] = useState<string | null>(null);
  const [graines, setGraines] = useState<string | null>(null);
  const idPlants = useId();
  const idGraines = useId();

  const planches = useMemo(() => planchesProposees(donnees, plancheId, ajoutees, jour), [donnees, plancheId, ajoutees, jour]);
  const enDefaut = useMemo(() => sansPlaces(donnees, jour), [donnees, jour]);
  const zone = donnees.planches.get(plancheId)?.nomZone ?? '';
  const ids = useMemo(() => planches.map((p) => p.emplacement.id).filter((id) => cochees.has(id)), [planches, cochees]);
  const demande = useMemo(() => besoinsDeSaisie(donnees, ids, jour), [donnees, ids, jour]);
  const manquantes = useMemo(() => blocages(donnees, ids, jour), [donnees, ids, jour]);
  const painsDe = (id: string): string => {
    const p = donnees.planches.get(id);
    return pains[id] ?? (p === undefined ? '' : String(painsProposes(p)));
  };
  const plantsParPain = plants ?? enTexte(demande.plantsProposes);
  const grainesParTrou = graines ?? enTexte(demande.grainesProposees);
  const choix: Choix = {
    ids,
    pains: Object.fromEntries(ids.map((id) => [id, entier(painsDe(id)) ?? Number.NaN])),
    plantsParPain: entier(plantsParPain),
    grainesParTrou: entier(grainesParTrou),
  };
  const preparation = preparer(donnees, choix, jour);
  // Demandé même quand rien ne l'écrira (une pérenne n'a que son nombre de pains) : il fait le compte de plants de l'aperçu.
  const manque = !preparation.ok ? preparation.message : demande.plants && choix.plantsParPain === null ? 'Donnez les plants par pain.' : null;

  const cocher = (id: string, oui: boolean): void => {
    const suite = new Set(cochees);
    if (oui) suite.add(id);
    else suite.delete(id);
    setCochees(suite);
  };
  /** Toujours sous les yeux, à côté de « Déclarer » : l'aperçu détaillé peut être plus bas. */
  const resume = (): string => {
    const cultives = preparation.ok ? preparation.lignes.reduce((t, l) => t + (l.places ?? 0), 0) : 0;
    const total = ids.reduce((t, id) => t + (choix.pains[id] ?? 0), 0);
    return `${String(ids.length)} ${ids.length > 1 ? 'planches' : 'planche'} · ${String(total)} pains${cultives === 0 || cultives === total ? '' : ` dont ${String(cultives)} cultivés`}${cultives === 0 ? '' : dePlus(cultives)}`;
  };
  const dePlus = (n: number): string => (choix.plantsParPain === null ? '' : `, ${String(n * choix.plantsParPain)} plants`);

  return (
    <>
      <div className="serie-corps">
        <p className="serie-aide">Ces planches deviennent des gouttières. L’abri ne change pas, et les cultures terminées gardent leurs mètres.</p>
        <section className="serie-carte">
          <span className="serie-etiquette">Quelles planches · {zone}</span>
          <div className="hors-sol-planches">
            {planches.map((p) => {
              const { id, code } = p.emplacement;
              return (
                <label key={id} className={enDefaut.has(id) ? 'hors-sol-defaut' : undefined}>
                  <input
                    type="checkbox"
                    aria-label={code}
                    checked={cochees.has(id)}
                    onChange={(e) => {
                      cocher(id, e.target.checked);
                    }}
                  />
                  <span>{code}</span>
                </label>
              );
            })}
          </div>
          {planches.some((p) => enDefaut.has(p.emplacement.id)) && <p className="serie-aide">En rouge : gouttière déjà cultivée sans places.</p>}
          {ids.length < planches.length && (
            <button
              type="button"
              className="serie-bouton-leger"
              onClick={() => {
                setCochees(new Set(planches.map((p) => p.emplacement.id)));
              }}
            >
              Cocher toutes les planches
            </button>
          )}
          {planches
            .filter((p) => cochees.has(p.emplacement.id))
            .map((p) => (
              <label key={p.emplacement.id} className="hors-sol-pains">
                <span>
                  <strong>{p.emplacement.code}</strong>
                  {p.nomZone !== zone && ` · ${p.nomZone}`}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={`Pains de ${p.emplacement.code}`}
                  className="serie-champ"
                  value={painsDe(p.emplacement.id)}
                  onChange={(e) => {
                    setPains({ ...pains, [p.emplacement.id]: e.target.value });
                  }}
                />
                <span>pains</span>
              </label>
            ))}
          <p className="serie-aide">Proposé : 1 pain par mètre. Corrigez si besoin.</p>
        </section>
        {manquantes.map((b) => (
          <section key={b.plancheId} className="serie-carte" data-testid="planche-manquante">
            <p className="serie-erreur">
              {b.libelle} occupe aussi {b.code}. {b.ajoutable ? 'Une série se compte en pains partout : ajoutez cette planche.' : 'Cette planche a été supprimée : sortez-en d’abord la série.'}
            </p>
            {b.ajoutable && (
              <button
                type="button"
                className="serie-bouton-secondaire"
                onClick={() => {
                  setAjoutees([...ajoutees, b.plancheId]);
                  cocher(b.plancheId, true);
                }}
              >
                Ajouter {b.code}
              </button>
            )}
          </section>
        ))}
        {demande.plants && (
          <section className="serie-carte">
            <label className="serie-etiquette" htmlFor={idPlants}>
              Plants par pain
            </label>
            <input
              id={idPlants}
              type="text"
              inputMode="numeric"
              className="serie-champ"
              value={plantsParPain}
              onChange={(e) => {
                setPlants(e.target.value);
              }}
            />
            <p className="serie-aide">{demande.plantsProposes === null ? 'Aucun itinéraire de la ferme ne le dit pour ces cultures : comptez les trous d’un pain.' : 'Repris de l’itinéraire en pains de cette culture. Corrigez selon la variété.'}</p>
            {demande.graines && (
              <>
                <label className="serie-etiquette" htmlFor={idGraines}>
                  Graines par trou
                </label>
                <input
                  id={idGraines}
                  type="text"
                  inputMode="numeric"
                  className="serie-champ"
                  value={grainesParTrou}
                  onChange={(e) => {
                    setGraines(e.target.value);
                  }}
                />
              </>
            )}
          </section>
        )}
        <section className="serie-carte" data-testid="apercu-hors-sol" aria-live="polite">
          <span className="serie-etiquette">Ce qui va changer</span>
          {preparation.ok ? (
            <ul className="hors-sol-apercu">
              {preparation.lignes.map((l) => (
                <li key={l.id}>
                  <strong>{l.code}</strong> <span>{l.libelle}</span>
                  {l.places !== null && (
                    <span>
                      {' '}
                      {l.places} {l.places > 1 ? 'pains' : 'pain'}
                      {dePlus(l.places)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="serie-aide">{preparation.message}</p>
          )}
          {ids.some((id) => donnees.planches.get(id)?.emplacement.sorte === 'gouttiere') && (
            <p className="serie-aide">Une gouttière déjà déclarée se corrige sans retour en arrière : relisez bien ses pains.</p>
          )}
        </section>
        {message !== null && (
          <p role="alert" className="serie-erreur">
            {message}
          </p>
        )}
      </div>
      <footer className="serie-pied">
        <p className="serie-aide">{manque ?? (manquantes.length > 0 ? `Il manque ${manquantes.map((b) => b.code).join(', ')}.` : resume())}</p>
        <div className="serie-actions">
          <button type="button" className="serie-bouton-secondaire" onClick={surFermer}>
            Fermer
          </button>
          <button
            type="button"
            className="serie-bouton-principal"
            disabled={manque !== null || manquantes.length > 0 || occupe}
            onClick={() => {
              if (preparation.ok) surValider(choix, preparation);
            }}
          >
            Déclarer hors-sol
          </button>
        </div>
      </footer>
    </>
  );
}
