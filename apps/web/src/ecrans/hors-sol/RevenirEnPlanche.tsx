/**
 * T152 (point 2) — « Revenir en planche » : une gouttière cultivée redevient une planche, ses cultures en
 * cours et à venir se comptent en mètres dans la même écriture. Aussi pour une planche déjà cultivée en
 * pains. Tout se relit avant d'écrire ; annulable en entier. Gérant seulement.
 */
import { useMemo, useState } from 'react';
import { ConversionEnPlace, type EtatCadre, type ProprietesConversion } from './Cadre.tsx';
import { enPainsSurPlanche } from './calculs.ts';
import { ChoixPlanches, PlanchesManquantes } from './ChoixPlanches.tsx';
import { lireAnciennes, lireHorsSol, type Anciennes, type DonneesHorsSol, type Lire } from './donnees.ts';
import { revenirEnPlanche } from './ecritures.ts';
import { blocagesRetour, densitesAChoisir, gouttieresProposees, preparerRetour, type ChoixRetour } from './retour.ts';

interface Lues {
  readonly donnees: DonneesHorsSol;
  readonly anciennes: Anciennes;
}
const lireTout = async (lire: Lire, fermeId: string, aujourdhui: string): Promise<Lues> => ({ donnees: await lireHorsSol(lire, fermeId, aujourdhui), anciennes: await lireAnciennes(lire, fermeId) });
const enMetres = (n: number): string => `${String(n).replace('.', ',')} m`;

export function RevenirEnPlanche(p: ProprietesConversion) {
  return (
    <ConversionEnPlace {...p} titre="Revenir en planche" surtitre="De la gouttière à la planche" lire={lireTout}>
      {(lues, etat) => <Formulaire lues={lues} etat={etat} plancheId={p.plancheId} surFermer={p.surFermer} />}
    </ConversionEnPlace>
  );
}

function Formulaire({ lues: { donnees, anciennes }, etat: { ctx, message, occupe, valider }, plancheId, surFermer }: { readonly lues: Lues; readonly etat: EtatCadre; readonly plancheId: string; readonly surFermer: () => void }) {
  const jour = ctx.aujourdhui;
  const [ajoutees, setAjoutees] = useState<readonly string[]>([]);
  const [cochees, setCochees] = useState<ReadonlySet<string>>(() => new Set([plancheId]));
  const [itineraires, setItineraires] = useState<Readonly<Record<string, string>>>({});
  const planches = useMemo(() => gouttieresProposees(donnees, plancheId, ajoutees, jour), [donnees, plancheId, ajoutees, jour]);
  const enDefaut = useMemo(() => enPainsSurPlanche(donnees, jour), [donnees, jour]);
  const ids = useMemo(() => planches.map((p) => p.emplacement.id).filter((id) => cochees.has(id)), [planches, cochees]);
  const manquantes = useMemo(() => blocagesRetour(donnees, ids, jour), [donnees, ids, jour]);
  const aChoisir = useMemo(() => densitesAChoisir(donnees, anciennes, ids, jour), [donnees, anciennes, ids, jour]);
  const choix: ChoixRetour = { ids, itineraires };
  const preparation = preparerRetour(donnees, anciennes, choix, jour);
  const manque = !preparation.ok ? preparation.message : manquantes.length > 0 ? `Il manque ${manquantes.map((b) => b.code).join(', ')}.` : null;
  const sansRetour = planches.filter((p) => cochees.has(p.emplacement.id) && p.emplacement.sorte !== 'gouttiere').map((p) => p.emplacement.code);

  return (
    <>
      <div className="serie-corps">
        <p className="serie-aide">Ces gouttières redeviennent des planches, leurs cultures se comptent en mètres. L’abri ne change pas, et les cultures terminées restent comme elles étaient.</p>
        <section className="serie-carte">
          <span className="serie-etiquette">Lesquelles · {donnees.planches.get(plancheId)?.nomZone ?? ''}</span>
          <ChoixPlanches planches={planches} cochees={cochees} surCocher={setCochees} enDefaut={enDefaut} dit="En rouge : planche dont une culture est encore comptée en pains." />
        </section>
        <PlanchesManquantes
          manquantes={manquantes}
          raison="Une série se compte en mètres partout : ajoutez cette gouttière."
          surAjouter={(id) => {
            setAjoutees([...ajoutees, id]);
            setCochees(new Set([...cochees, id]));
          }}
        />
        {aChoisir.map((s) => (
          <section key={s.serieId} className="serie-carte">
            <label className="serie-etiquette">
              Au sol, {s.libelle} se compte comme
              <select
                className="serie-champ"
                aria-label={`Au sol, ${s.libelle} se compte comme`}
                value={itineraires[s.serieId] ?? ''}
                onChange={(e) => {
                  setItineraires({ ...itineraires, [s.serieId]: e.target.value });
                }}
              >
                <option value="">Choisir un itinéraire…</option>
                {s.choix.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nom}
                  </option>
                ))}
              </select>
            </label>
            <p className="serie-aide">{s.choix.length === 0 ? 'Aucun itinéraire au sol pour cette culture : créez-en un dans « Mes itinéraires », puis revenez.' : 'Cette série n’a jamais été comptée au sol : seule sa densité vient de l’itinéraire choisi, ses dates ne changent pas.'}</p>
          </section>
        ))}
        <section className="serie-carte" data-testid="apercu-retour" aria-live="polite">
          <span className="serie-etiquette">Ce qui va changer</span>
          {preparation.ok ? (
            <ul className="hors-sol-apercu">
              {preparation.lignes.length === 0 && <li>Aucune culture en cours ni à venir.</li>}
              {preparation.lignes.map((l) => (
                <li key={l.id}>
                  <strong>{l.code}</strong> <span>{l.libelle}</span>{' '}
                  <span>
                    {l.pains} pains → {enMetres(l.longueurM)}
                  </span>
                  {l.reprise && ' (comme avant)'}
                </li>
              ))}
            </ul>
          ) : (
            <p className="serie-aide">{preparation.message}</p>
          )}
        </section>
        {message !== null && (
          <p role="alert" className="serie-erreur">
            {message}
          </p>
        )}
      </div>
      <footer className="serie-pied">
        {sansRetour.length > 0 && (
          <p data-testid="sans-retour" className="serie-erreur">
            {sansRetour.length < ids.length ? `Rien de cet ensemble ne pourra s’annuler, à cause de ${sansRetour.join(', ')} : pour garder « Annuler », faites-le en deux fois.` : `${sansRetour.join(', ')} : cette correction ne s’annule pas, relisez bien les mètres.`}
          </p>
        )}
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
              if (preparation.ok) valider(planches.filter((p) => cochees.has(p.emplacement.id)).map((p) => p.emplacement.code), 'en planche, en mètres', () => revenirEnPlanche(ctx, choix, preparation.ecritures));
            }}
          >
            Compter en mètres
          </button>
        </div>
      </footer>
    </>
  );
}
