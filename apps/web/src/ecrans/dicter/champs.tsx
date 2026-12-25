/** T143b, T143d — les champs d'une ligne dictée, nommés comme aux formulaires : ce qui est dit est rempli, ce qui manque est vide. */
import { useId, type ReactNode } from 'react';
import type { Choix } from './analyse.ts';
import type { Proposee } from './traitement.ts';

export function Champ({ nom, large = false, children }: { readonly nom: string; readonly large?: boolean; readonly children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={large ? 'dicter-champ dicter-champ-large' : 'dicter-champ'}>
      <label htmlFor={id}>{nom}</label>
      {children(id)}
    </div>
  );
}

export function ChampTexte({ nom, valeur, surValeur, mode, liste, large = false }: { readonly nom: string; readonly valeur: string; readonly surValeur: (v: string) => void; readonly mode?: 'decimal' | 'numeric'; readonly liste?: string; readonly large?: boolean }) {
  return (
    <Champ nom={nom} large={large}>
      {(id) => (
        <input
          id={id}
          type="text"
          inputMode={mode}
          list={liste}
          autoComplete="off"
          value={valeur}
          onChange={(e) => {
            surValeur(e.target.value);
          }}
        />
      )}
    </Champ>
  );
}

export function ChampListe({ nom, valeur, choix, surChoix, large = true, vide = 'Choisir…' }: { readonly nom: string; readonly valeur: string; readonly choix: readonly Choix[]; readonly surChoix: (cle: string) => void; readonly large?: boolean; readonly vide?: string }) {
  return (
    <Champ nom={nom} large={large}>
      {(id) => (
        <select
          id={id}
          value={valeur}
          onChange={(e) => {
            surChoix(e.target.value);
          }}
        >
          <option value="">{vide}</option>
          {choix.map((c) => (
            <option key={c.cle} value={c.cle}>
              {c.libelle}
            </option>
          ))}
        </select>
      )}
    </Champ>
  );
}

/** Une culture que la phrase ne dit pas : « Oui, Tomate ». */
export function ConfirmerCulture({ nom, surOui }: { readonly nom: string | null; readonly surOui: () => void }) {
  return nom === null ? null : (
    <div className="dicter-choix dicter-champ-large">
      <button type="button" onClick={surOui}>
        Oui, {nom}
      </button>
    </div>
  );
}

/** « Dans quelle zone ? » : celles où pousse la culture. */
export function ChoixZone({ zones, surZone }: { readonly zones: readonly Choix[]; readonly surZone: (cle: string) => void }) {
  return zones.length === 0 ? null : (
    <div className="dicter-choix dicter-champ-large" role="group" aria-label="Zone">
      {zones.map((z) => (
        <button
          key={z.cle}
          type="button"
          onClick={() => {
            surZone(z.cle);
          }}
        >
          {z.libelle}
        </button>
      ))}
    </div>
  );
}

/** T143d — ce qui vient d'être dit juste avant, à confirmer d'un tap : « Tomate en E1 ? Oui ». */
export function Propositions({ proposes, surOui }: { readonly proposes: readonly Proposee[]; readonly surOui: (p: Proposee) => void }) {
  return proposes.length === 0 ? null : (
    <div className="dicter-choix" role="group" aria-label="Dit juste avant">
      {proposes.map((p) => (
        <button
          key={p.sorte}
          type="button"
          onClick={() => {
            surOui(p);
          }}
        >
          {p.libelle}
        </button>
      ))}
    </div>
  );
}
