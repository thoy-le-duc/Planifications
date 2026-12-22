/**
 * T120 — le panneau « À prévoir » : les semis et plantations du mois affiché, le total par culture
 * et variété, et les planches de chaque ligne. DOM seul. Les quantités viennent du cœur
 * (./a-prevoir-donnees.ts).
 */
import type { AffichageAPrevoir, CultureAPrevoir, LigneAPrevoir } from './a-prevoir-donnees.ts';
import { cleCulture } from './a-prevoir-donnees.ts';
import { dateCourte } from '../serie/calculs.ts';
import { libelleMois } from './temps.ts';

const entier = (n: number): string => n.toLocaleString('fr-FR');
/** Des dixièmes de gramme : 127 → « 12,7 g ». */
const grammes = (dg: number): string => `${entier(Math.trunc(dg / 10))},${String(dg % 10)} g`;
const pluriel = (n: number, mot: string): string => `${entier(n)} ${mot}${n > 1 ? 's' : ''}`;

/** Les quantités d'une ligne ou d'un total, une par unité : elles ne se mélangent jamais. */
function quantites({ poidsDg, graines, plants }: { readonly poidsDg?: number; readonly graines?: number; readonly plants?: number }): string[] {
  return [
    ...(poidsDg === undefined ? [] : [grammes(poidsDg)]),
    ...(graines === undefined ? [] : [pluriel(graines, 'graine')]),
    ...(plants === undefined ? [] : [pluriel(plants, 'plant')]),
  ];
}

const SORTES: Readonly<Record<LigneAPrevoir['sorte'], string>> = { semis_direct: 'Semis', semis_pepiniere: 'Semis en pépinière', plantation: 'Plantation' };

/** Ce qui est choisi dans le panneau : une culture ou une ligne, et ses planches. */
export interface ChoixAPrevoir {
  readonly cle: string;
  readonly planches: readonly string[];
}

export interface ProprietesAPrevoir {
  readonly mois: string;
  /** Nul : en cours de lecture. */
  readonly donnees: AffichageAPrevoir | null;
  readonly choisi: string | null;
  readonly surChoisir: (choix: ChoixAPrevoir | null) => void;
  readonly surFermer: () => void;
}

export function APrevoir({ mois, donnees, choisi, surChoisir, surFermer }: ProprietesAPrevoir) {
  const basculer = (cle: string, planches: readonly { readonly id: string }[]) => {
    surChoisir(choisi === cle ? null : { cle, planches: planches.map((p) => p.id) });
  };
  const culture = (c: CultureAPrevoir) => (
    <li key={c.cle}>
      <button type="button" data-testid="a-prevoir-culture" className="aprevoir-culture" aria-pressed={choisi === c.cle} onClick={() => { basculer(c.cle, c.planches); }}>
        <span className="aprevoir-nom">
          {c.culture}
          {c.variete !== null && <small> {c.variete}</small>}
        </span>
        <strong>{quantites(c).join(' · ') || 'Quantité inconnue'}</strong>
        {c.incompletes > 0 && <em>{pluriel(c.incompletes, 'série')} non comptée{c.incompletes > 1 ? 's' : ''} : donnée manquante</em>}
      </button>
      <ul>
        {donnees?.operations
          .filter((o) => cleCulture(o.especeId, o.varieteId) === c.cle)
          .map((o) => {
            const cle = `${o.serieId}|${o.sorte}`;
            return (
              <li key={cle}>
                <button type="button" data-testid="a-prevoir-ligne" className="aprevoir-ligne" aria-pressed={choisi === cle} onClick={() => { basculer(cle, o.planches); }}>
                  <span>
                    {SORTES[o.sorte]} · S{String(o.semaine.semaine).padStart(2, '0')} ({dateCourte(o.date)})
                  </span>
                  <span>{o.planches.map((p) => p.code).join(', ') || 'sans planche'}</span>
                  <span>{o.manque === null ? quantites(o).join(' · ') : 'Donnée manquante'}</span>
                </button>
              </li>
            );
          })}
      </ul>
    </li>
  );
  return (
    <section data-testid="a-prevoir-3d" className="plan3d-aprevoir" aria-label={`À prévoir en ${libelleMois(mois)}`} onKeyDown={(e) => { if (e.key === 'Escape') surFermer(); }}>
      <header>
        <h2>À prévoir · {libelleMois(mois)}</h2>
        <button type="button" data-testid="fermer-a-prevoir" className="temps-bouton" aria-label="Fermer « À prévoir »" onClick={surFermer}>
          ✕
        </button>
      </header>
      {donnees === null ? (
        <p role="status">Lecture…</p>
      ) : (
        <>
          {donnees.cultures.length === 0 && <p>Rien à semer ni à planter ce mois-ci.</p>}
          <ul className="aprevoir-liste">{donnees.cultures.map(culture)}</ul>
          {donnees.faites > 0 && <p className="aprevoir-fait">Déjà fait ce mois-ci : {pluriel(donnees.faites, 'opération')}.</p>}
        </>
      )}
    </section>
  );
}
