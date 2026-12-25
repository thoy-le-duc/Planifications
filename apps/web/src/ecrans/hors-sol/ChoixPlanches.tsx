/** T152 — les planches d'une conversion : en cases à cocher, et celles qui manquent à une série. */
import type { Blocage } from './calculs.ts';
import type { PlancheLue } from './donnees.ts';

export function ChoixPlanches({ planches, cochees, surCocher, enDefaut, dit }: { readonly planches: readonly PlancheLue[]; readonly cochees: ReadonlySet<string>; readonly surCocher: (c: ReadonlySet<string>) => void; readonly enDefaut: ReadonlySet<string>; readonly dit: string }) {
  return (
    <>
      <div className="hors-sol-planches">
        {planches.map(({ emplacement: { id, code } }) => (
          <label key={id} className={enDefaut.has(id) ? 'hors-sol-defaut' : undefined}>
            <input
              type="checkbox"
              aria-label={code}
              checked={cochees.has(id)}
              onChange={(e) => {
                const suite = new Set(cochees);
                if (e.target.checked) suite.add(id);
                else suite.delete(id);
                surCocher(suite);
              }}
            />
            <span>{code}</span>
          </label>
        ))}
      </div>
      {planches.some((p) => enDefaut.has(p.emplacement.id)) && <p className="serie-aide">{dit}</p>}
      {planches.some((p) => !cochees.has(p.emplacement.id)) && (
        <button
          type="button"
          className="serie-bouton-leger"
          onClick={() => {
            surCocher(new Set(planches.map((p) => p.emplacement.id)));
          }}
        >
          Cocher toutes les planches
        </button>
      )}
    </>
  );
}

export function PlanchesManquantes({ manquantes, raison, surAjouter }: { readonly manquantes: readonly Blocage[]; readonly raison: string; readonly surAjouter: (id: string) => void }) {
  return manquantes.map((b) => (
    <section key={b.plancheId} className="serie-carte" data-testid="planche-manquante">
      <p className="serie-erreur">
        {b.libelle} occupe aussi {b.code}. {b.ajoutable ? raison : 'Cette planche a été supprimée : sortez-en d’abord la série.'}
      </p>
      {b.ajoutable && (
        <button
          type="button"
          className="serie-bouton-secondaire"
          onClick={() => {
            surAjouter(b.plancheId);
          }}
        >
          Ajouter {b.code}
        </button>
      )}
    </section>
  ));
}
