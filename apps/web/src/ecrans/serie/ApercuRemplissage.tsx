/** T144 — ce que donne un nombre de plants, planche par planche : la bande, les mots, ce qui ne rentre pas. Le formulaire et la dictée. */
import { memo, useState, type ReactNode } from 'react';
import type { ManqueDensite } from '@planif/core/remplissage';
import './remplissage.css';
import { etendueEnClair, libreEnClair, manquantsEnClair, plantsEnClair, type ApercuPlanche, type RemplissageCalcule, type TrancheBande } from './remplissage.ts';

/** Au-delà, un bouton montre la suite : l'aperçu suit la saisie même sur 240 planches. */
const LIGNES_MONTREES = 30;

export function Bande({ capacite, tranches }: { readonly capacite: number; readonly tranches: readonly TrancheBande[] }) {
  return (
    <span data-testid="bande-planche" className="bande-planche" aria-hidden="true">
      {tranches.map((t) => (
        <i key={t.de} className={`bande-${t.sorte}`} style={{ flexGrow: (t.a - t.de) / Math.max(1, capacite) }} />
      ))}
    </span>
  );
}

function resteEnClair(p: ApercuPlanche): string {
  if (p.etat === 'ecartee') return 'Pas utilisable pour cette culture à ces dates';
  if (p.etat === 'pleine') return 'Pas de place à ces dates';
  return [...(p.libre > 0 ? [libreEnClair(p.libre, p.unite)] : []), ...(p.perdu > 0 ? [`${etendueEnClair(p.perdu, p.unite)} perdus, trop court pour un plant`] : []), ...(p.libre + p.perdu === 0 ? ['planche pleine'] : [])].join(' · ');
}

const LignePlanche = memo(function LignePlanche({ planche: p }: { readonly planche: ApercuPlanche }) {
  return (
    <div data-testid="apercu-planche" data-emplacement={p.id} data-etat={p.etat} className="apercu-planche">
      <span className="apercu-tete">
        <strong className="apercu-code">{p.code}</strong>{' '}
        <span>
          {p.plants > 0 ? (
            <>
              <strong>{plantsEnClair(p.plants)}</strong> · {etendueEnClair(p.quantite, p.unite)}
            </>
          ) : (
            p.etat === 'ouverte' && 'Rien ici'
          )}
        </span>
      </span>{' '}
      <Bande capacite={p.capacite} tranches={p.bande} />{' '}
      <span className="apercu-reste">{resteEnClair(p)}</span>
    </div>
  );
});

export interface ProprietesApercu {
  readonly remplissage: RemplissageCalcule;
  /** Habille la ligne d'une planche (ordre, retrait) ; absent : la ligne seule. */
  readonly ligne?: (p: ApercuPlanche, rang: number, apercu: ReactNode) => ReactNode;
}

export function ApercuRemplissage({ remplissage: r, ligne }: ProprietesApercu) {
  const [tout, setTout] = useState(false);
  const montrees = tout ? r.planches : r.planches.slice(0, LIGNES_MONTREES);
  const prises = r.planches.filter((p) => p.plants > 0);
  const supposees = prises.filter((p) => p.supposee).map((p) => p.code);
  const reste = r.planches.length - montrees.length;
  return (
    <div className="apercu-remplissage" aria-live="polite">
      {r.manquants > 0 && (
        <p data-testid="apercu-manquants" className="apercu-manquants">
          <strong>{manquantsEnClair(r.manquants)}</strong> : il faut une planche de plus, ou planter le reste ailleurs.
        </p>
      )}
      {prises.length > 0 && (
        <p className="apercu-total">
          {plantsEnClair(r.plants)} sur {prises.length} {prises.length > 1 ? 'planches' : 'planche'}
          {prises[0]?.unite === 'cm' && prises.length > 1 && ` · ${etendueEnClair(prises.reduce((n, p) => n + p.quantite, 0), 'cm')} en tout`}
        </p>
      )}
      {supposees.length > 0 && (
        <p data-testid="apercu-supposees" className="apercu-supposees">
          Place exacte pas notée pour une culture déjà sur {supposees.slice(0, 4).join(', ')}
          {supposees.length > 4 && ` et ${String(supposees.length - 4)} autres`} : elle est supposée au début de la planche. À vérifier sur place.
        </p>
      )}
      <ul className="apercu-planches">
        {montrees.map((p, i) => {
          const apercu = <LignePlanche planche={p} />;
          return ligne === undefined ? <li key={p.id}>{apercu}</li> : ligne(p, i, apercu);
        })}
      </ul>
      {reste > 0 && (
        <button
          type="button"
          className="serie-bouton-leger"
          onClick={() => {
            setTout(true);
          }}
        >
          Voir les {reste} autres planches
        </button>
      )}
    </div>
  );
}

const CHAMPS_DENSITE: Readonly<Record<ManqueDensite, string>> = { rangs: 'Rangs', ecartement: 'Écartement sur le rang (cm)', plants_par_pain: 'Plants par pain' };
export type TexteDensite = Readonly<Partial<Record<ManqueDensite, string>>>;

/** Ce que l'itinéraire ne dit pas : demandé, jamais deviné. */
export function ChampsDensite({ manque, valeurs, surChange }: { readonly manque: readonly ManqueDensite[]; readonly valeurs: TexteDensite; readonly surChange: (v: TexteDensite) => void }) {
  return (
    <div data-testid="plants-manque" className="apercu-densite">
      <p>L’itinéraire ne dit pas {manque.map((m) => ({ rangs: 'le nombre de rangs', ecartement: 'l’écartement', plants_par_pain: 'les plants par pain' })[m]).join(' ni ')}  : sans cela, les plants ne se comptent pas.</p>
      <div>
        {manque.map((m) => (
          <label key={m}>
            <span>{CHAMPS_DENSITE[m]}</span>
            <input
              type="number"
              inputMode={m === 'ecartement' ? 'decimal' : 'numeric'}
              min="1"
              step={m === 'ecartement' ? 'any' : '1'}
              className="serie-champ"
              value={valeurs[m] ?? ''}
              onChange={(e) => {
                surChange({ ...valeurs, [m]: e.target.value });
              }}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
