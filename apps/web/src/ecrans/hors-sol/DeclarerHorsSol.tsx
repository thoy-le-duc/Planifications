/**
 * T152 — « Fraises hors-sol ? Le déclarer » : une ou plusieurs planches passent en gouttières, avec leurs
 * pains ; les cultures en cours et à venir se comptent en pains dans la même écriture, les passées gardent
 * leurs mètres, l'abri ne change pas. Tout se relit avant « Déclarer » ; ensuite, un bandeau pour annuler
 * en entier. Gérant seulement (le serveur refuse les autres).
 */
import { useMemo, useState } from 'react';
import { ConversionEnPlace, type EtatCadre, type ProprietesConversion } from './Cadre.tsx';
import { blocages, culturesASaisir, painsProposes, planchesProposees, preparer, sansPlaces, type Choix } from './calculs.ts';
import { ChoixPlanches, PlanchesManquantes } from './ChoixPlanches.tsx';
import { lireHorsSol, type DonneesHorsSol } from './donnees.ts';
import { declarer } from './ecritures.ts';

/** Un nombre entier, ou rien : ni « 2,5 », ni « 0 ». */
const entier = (t: string): number | null => (/^\s*[1-9]\d{0,6}\s*$/.test(t) ? Number(t) : null);
const enTexte = (n: number | null): string => (n === null ? '' : String(n));

export function DeclarerHorsSol(p: ProprietesConversion) {
  return (
    <ConversionEnPlace {...p} titre="Fraises hors-sol" surtitre="Pains, sacs ou pots sur gouttière" lire={lireHorsSol}>
      {(donnees, etat) => <Formulaire donnees={donnees} etat={etat} plancheId={p.plancheId} surFermer={p.surFermer} />}
    </ConversionEnPlace>
  );
}

interface ProprietesFormulaire {
  readonly donnees: DonneesHorsSol;
  readonly etat: EtatCadre;
  readonly plancheId: string;
  readonly surFermer: () => void;
}

function Formulaire({ donnees, etat: { ctx, message, occupe, valider }, plancheId, surFermer }: ProprietesFormulaire) {
  const jour = ctx.aujourdhui;
  const [ajoutees, setAjoutees] = useState<readonly string[]>([]);
  const [cochees, setCochees] = useState<ReadonlySet<string>>(() => new Set([plancheId]));
  // Ce qui est saisi ; absent : la valeur proposée.
  const [pains, setPains] = useState<Readonly<Record<string, string>>>({});
  const [plants, setPlants] = useState<Readonly<Record<string, string>>>({});
  const [graines, setGraines] = useState<Readonly<Record<string, string>>>({});

  const planches = useMemo(() => planchesProposees(donnees, plancheId, ajoutees, jour), [donnees, plancheId, ajoutees, jour]);
  const enDefaut = useMemo(() => sansPlaces(donnees, jour), [donnees, jour]);
  const zone = donnees.planches.get(plancheId)?.nomZone ?? '';
  const ids = useMemo(() => planches.map((p) => p.emplacement.id).filter((id) => cochees.has(id)), [planches, cochees]);
  const cultures = useMemo(() => culturesASaisir(donnees, ids, jour), [donnees, ids, jour]);
  const manquantes = useMemo(() => blocages(donnees, ids, jour), [donnees, ids, jour]);
  const painsDe = (id: string): string => {
    const p = donnees.planches.get(id);
    return pains[id] ?? (p === undefined ? '' : String(painsProposes(p)));
  };
  const plantsDe = (c: (typeof cultures)[number]): string => plants[c.cle] ?? enTexte(c.plantsProposes);
  const grainesDe = (c: (typeof cultures)[number]): string => graines[c.cle] ?? enTexte(c.grainesProposees);
  const choix: Choix = {
    ids,
    pains: Object.fromEntries(ids.map((id) => [id, entier(painsDe(id)) ?? Number.NaN])),
    saisies: Object.fromEntries(cultures.map((c) => [c.cle, { plants: entier(plantsDe(c)), graines: c.semee ? entier(grainesDe(c)) : null }])),
  };
  const preparation = preparer(donnees, choix, jour);
  const nomDe = (c: (typeof cultures)[number]): string => (cultures.length === 1 ? '' : ` · ${c.libelle}${c.dejaEnPains ? ' (déjà en pains)' : ''}`);
  // Demandé même quand rien ne l'écrira (une pérenne n'a que son nombre de pains) : il fait le compte de plants de l'aperçu.
  const sansPlants = cultures.find((c) => entier(plantsDe(c)) === null);
  const manque = !preparation.ok ? preparation.message : sansPlants !== undefined ? `Donnez les plants par pain${cultures.length === 1 ? '' : ` (${sansPlants.libelle})`}.` : null;
  // Point 4 : une gouttière déjà cultivée sans places ne revient pas en arrière, et retient tout ce qui part avec elle.
  const sansRetour = planches.filter((p) => cochees.has(p.emplacement.id) && p.emplacement.sorte === 'gouttiere').map((p) => p.emplacement.code);

  /** Toujours sous les yeux, à côté de « Déclarer » : l'aperçu détaillé peut être plus bas. */
  const resume = (): string => {
    const lignes = preparation.ok ? preparation.lignes : [];
    const [cultives, plantes] = [lignes.reduce((t, l) => t + (l.places ?? 0), 0), lignes.reduce((t, l) => t + (l.plants ?? 0), 0)];
    const total = ids.reduce((t, id) => t + (choix.pains[id] ?? 0), 0);
    return `${String(ids.length)} ${ids.length > 1 ? 'planches' : 'planche'} · ${String(total)} pains${cultives === 0 || cultives === total ? '' : ` dont ${String(cultives)} cultivés`}${plantes === 0 ? '' : `, ${String(plantes)} plants`}`;
  };

  return (
    <>
      <div className="serie-corps">
        <p className="serie-aide">Ces planches deviennent des gouttières. L’abri ne change pas, et les cultures terminées gardent leurs mètres.</p>
        <section className="serie-carte">
          <span className="serie-etiquette">Quelles planches · {zone}</span>
          <ChoixPlanches planches={planches} cochees={cochees} surCocher={setCochees} enDefaut={enDefaut} dit="En rouge : gouttière déjà cultivée sans places." />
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
        <PlanchesManquantes
          manquantes={manquantes}
          raison="Une série se compte en pains partout : ajoutez cette planche."
          surAjouter={(id) => {
            setAjoutees([...ajoutees, id]);
            setCochees(new Set([...cochees, id]));
          }}
        />
        {cultures.length > 0 && (
          <section className="serie-carte" data-testid="plants-par-pain">
            {cultures.map((c) => (
              <div key={c.cle} className="hors-sol-culture">
                <label className="serie-etiquette">
                  Plants par pain{nomDe(c)}
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`Plants par pain${nomDe(c)}`}
                    className="serie-champ"
                    value={plantsDe(c)}
                    onChange={(e) => {
                      setPlants({ ...plants, [c.cle]: e.target.value });
                    }}
                  />
                </label>
                <p className="serie-aide">
                  {c.dejaEnPains
                    ? 'La valeur de cette série : elle ne change que si vous la corrigez.'
                    : c.plantsProposes === null
                      ? 'Aucun itinéraire ne le dit pour cette culture : comptez les trous d’un pain.'
                      : 'Repris de l’itinéraire en pains de cette culture. Corrigez selon la variété.'}
                </p>
                {c.semee && (
                  <label className="serie-etiquette">
                    Graines par trou{nomDe(c)}
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`Graines par trou${nomDe(c)}`}
                      className="serie-champ"
                      value={grainesDe(c)}
                      onChange={(e) => {
                        setGraines({ ...graines, [c.cle]: e.target.value });
                      }}
                    />
                  </label>
                )}
              </div>
            ))}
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
                      {l.plants !== null && `, ${String(l.plants)} plants`}
                    </span>
                  )}
                  {l.change !== null && <em> {l.change}</em>}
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
          <div data-testid="sans-retour" className="serie-erreur hors-sol-sans-retour">
            <p>
              {sansRetour.length < ids.length
                ? `Rien de cet ensemble ne pourra s’annuler : ${sansRetour.join(', ')} ${sansRetour.length > 1 ? 'étaient déjà des gouttières' : 'était déjà une gouttière'}, en mètres par erreur. Pour garder « Annuler », faites-les en deux fois.`
                : `${sansRetour.join(', ')} : cette correction ne s’annule pas, relisez bien les pains.`}
            </p>
            {sansRetour.length < ids.length && (
              <button
                type="button"
                className="serie-bouton-secondaire"
                onClick={() => {
                  setCochees(new Set([...cochees].filter((id) => donnees.planches.get(id)?.emplacement.sorte !== 'gouttiere')));
                }}
              >
                Décocher {sansRetour.join(', ')}
              </button>
            )}
          </div>
        )}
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
              if (preparation.ok) valider(preparation.lignes.map((l) => l.code), 'hors-sol, en pains', () => declarer(ctx, choix, preparation.ecritures));
            }}
          >
            Déclarer hors-sol
          </button>
        </div>
      </footer>
    </>
  );
}
