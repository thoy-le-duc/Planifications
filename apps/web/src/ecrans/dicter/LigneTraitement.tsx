/**
 * T143b — les champs d'un traitement dicté, nommés comme au formulaire : ce qui est dit est rempli, ce qui
 * manque est vide. Et la question d'une quantité dite pour plusieurs cultures.
 */
import { useId, type ReactNode } from 'react';
import type { Ligne } from './analyse.ts';
import { libelleUsage } from '../ferme/phyto/RechercheEphy.tsx';
import type { Partage, Repartition, TraitementLigne, TraitementMontre } from './traitement.ts';

export interface GestesTraitement {
  readonly surCulture: (cibleId: string) => void;
  readonly surAutreCulture: () => void;
  readonly surZone: (zoneId: string) => void;
  readonly surFiche: () => void;
  readonly surReessayerEphy: () => void;
}

const UNITES_COURANTES = ['kg/ha', 'L/ha', 'g/hL', 'kg', 'L', 'g'];

function Champ({ nom, large = false, children }: { readonly nom: string; readonly large?: boolean; readonly children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={large ? 'dicter-champ dicter-champ-large' : 'dicter-champ'}>
      <label htmlFor={id}>{nom}</label>
      {children(id)}
    </div>
  );
}

export function ChampsTraitement({ ligne, lu, ouverte, bloqueeCulture, surChange, gestes }: { readonly ligne: Ligne; readonly lu: TraitementMontre; readonly ouverte: boolean; readonly bloqueeCulture: boolean; readonly surChange: (l: Partial<Ligne>) => void; readonly gestes: GestesTraitement }) {
  const idUnites = useId();
  const { traitement: t } = ligne;
  if (t === null) return null;
  const change = (c: Partial<TraitementLigne>): void => {
    surChange({ traitement: { ...t, ...c } });
  };
  const saisie = (nom: string, valeur: string, surValeur: (v: string) => void, o: { readonly mode?: 'decimal' | 'numeric'; readonly liste?: string; readonly large?: boolean } = {}) => (
    <Champ nom={nom} large={o.large === true}>
      {(id) => (
        <input
          id={id}
          type="text"
          inputMode={o.mode}
          list={o.liste}
          autoComplete="off"
          value={valeur}
          onChange={(e) => {
            surValeur(e.target.value);
          }}
        />
      )}
    </Champ>
  );
  const liste = (nom: string, valeur: string, choix: readonly { readonly cle: string; readonly libelle: string }[], surChoix: (v: string) => void) => (
    <Champ nom={nom} large>
      {(id) => (
        <select
          id={id}
          value={valeur}
          onChange={(e) => {
            surChoix(e.target.value);
          }}
        >
          <option value="">Choisir…</option>
          {choix.map((c) => (
            <option key={c.cle} value={c.cle}>
              {c.libelle}
            </option>
          ))}
        </select>
      )}
    </Champ>
  );
  return (
    <div className="dicter-traitement">
      {lu.aConfirmer !== null && (
        <div className="dicter-choix dicter-champ-large">
          <button
            type="button"
            onClick={() => {
              change({ cultureAConfirmer: false });
            }}
          >
            Oui, {lu.aConfirmer}
          </button>
        </div>
      )}
      {lu.zones.length > 0 && (
        <div className="dicter-choix dicter-champ-large" role="group" aria-label="Zone traitée">
          {lu.zones.map((z) => (
            <button
              key={z.cle}
              type="button"
              onClick={() => {
                gestes.surZone(z.cle);
              }}
            >
              {z.libelle}
            </button>
          ))}
        </div>
      )}
      {(ouverte || bloqueeCulture) && liste('Culture traitée', lu.culture?.cibleId ?? '', lu.cultures, (v) => {
        if (v !== '') gestes.surCulture(v);
      })}
      {ouverte && lu.culture !== null && lu.culture.emplacements.length > 1 && (
        <fieldset className="dicter-planches dicter-champ-large">
          <legend>Planches traitées</legend>
          {lu.culture.emplacements.map((e) => {
            const cochee = ligne.emplacementIds.includes(e.cle);
            return (
              <label key={e.cle} className="dicter-planche">
                <input
                  type="checkbox"
                  aria-label={e.libelle}
                  checked={cochee}
                  // La dernière cochée le reste : un traitement sans planche interdirait la récolte de toute la culture (T69).
                  disabled={cochee && ligne.emplacementIds.length === 1}
                  onChange={() => {
                    const suite = cochee ? ligne.emplacementIds.filter((x) => x !== e.cle) : [...ligne.emplacementIds, e.cle];
                    surChange({ emplacementIds: (lu.culture?.emplacements ?? []).map((x) => x.cle).filter((x) => suite.includes(x)), traitement: { ...t, surface: null } });
                  }}
                />
                <span>{e.libelle}</span>
              </label>
            );
          })}
        </fieldset>
      )}
      {liste('Produit', lu.produitId, lu.produits, (v) => {
        // Le délai suit le produit, comme au formulaire ; l'unité reste celle qui est dite.
        change({ produitId: v, dar: null, usage: null });
      })}
      {lu.produitId === '' && (
        <button type="button" className="dicter-bouton-fin dicter-champ-large" onClick={gestes.surFiche}>
          Créer la fiche du produit
        </button>
      )}
      {saisie('Dose', lu.dose, (v) => { change({ dose: v }); }, { mode: 'decimal' })}
      {saisie('Unité', lu.unite, (v) => { change({ unite: v }); }, { liste: idUnites })}
      <datalist id={idUnites}>
        {UNITES_COURANTES.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      {saisie('Surface traitée (m²)', lu.surface, (v) => { change({ surface: v }); }, { mode: 'decimal' })}
      {saisie('Délai avant récolte (jours)', lu.dar, (v) => { change({ dar: v, usage: null }); }, { mode: 'numeric' })}
      {lu.ephy === 'echec' && (
        <button type="button" className="dicter-bouton-fin dicter-champ-large" onClick={gestes.surReessayerEphy}>
          Réessayer de lire e-phy
        </button>
      )}
      {lu.usages.length > 0 &&
        liste('Usage e-phy (le délai en dépend)', t.usage === null ? '' : String(t.usage), lu.usages.map((u, i) => ({ cle: String(i), libelle: libelleUsage(u) })), (v) => {
          const u = v === '' ? undefined : lu.usages[Number(v)];
          change(u === undefined ? { usage: null, dar: null } : { usage: Number(v), dar: u.dar === null ? null : String(u.dar) });
        })}
      {saisie('Cible', lu.cible, (v) => { change({ cible: v }); }, { large: true })}
      {(ouverte || lu.operateur !== '') && saisie('Opérateur', lu.operateur, (v) => { change({ operateur: v }); }, { large: true })}
      {(ouverte || lu.autreEnPlace) && lu.culture !== null && (
        <button type="button" className="dicter-bouton-fin dicter-champ-large" onClick={gestes.surAutreCulture}>
          Ajouter une culture traitée
        </button>
      )}
    </div>
  );
}

const CHOIX: readonly { readonly cle: Repartition; readonly libelle: string }[] = [
  { cle: 'total', libelle: 'Au total' },
  { cle: 'chacune', libelle: 'Pour chaque culture' },
];

/** « 2 kg pour 2 cultures : au total, ou pour chaque culture ? » ; la part de chacune, une fois répondu. */
export function QuestionPartage({ partage, parts, surChoix }: { readonly partage: Partage; readonly parts: readonly { readonly nom: string; readonly dose: string }[]; readonly surChoix: (r: Repartition) => void }) {
  return (
    <div data-testid="partage-quantite" className={partage.choix === null ? 'dicter-partage dicter-partage-a-repondre' : 'dicter-partage'} role="group" aria-label={`${partage.quantite} : au total ou pour chaque culture ?`}>
      <p>
        <strong>{partage.quantite}</strong> pour {partage.nombre} cultures : au total, ou pour chaque culture ?
      </p>
      <div className="dicter-choix">
        {CHOIX.map((c) => (
          <button
            key={c.cle}
            type="button"
            aria-pressed={partage.choix === c.cle}
            onClick={() => {
              surChoix(c.cle);
            }}
          >
            {c.libelle}
          </button>
        ))}
      </div>
      {partage.choix !== null && (
        <div aria-live="polite" className="dicter-info">
          <p>{partage.choix === 'total' ? 'Réparti selon la surface traitée :' : 'La même quantité pour chacune :'}</p>
          <ul>
            {parts.map((p, i) => (
              <li key={`${String(i)} ${p.nom}`}>
                {p.nom} : <strong>{p.dose}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
