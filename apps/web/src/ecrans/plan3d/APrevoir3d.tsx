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

const semaine = (n: number): string => `S${String(n).padStart(2, '0')}`;
const accorde = (n: number, un: string, plusieurs: string): string => `${entier(n)} ${n > 1 ? plusieurs : un}`;

interface Quantites {
  readonly poidsDg?: number;
  readonly graines?: number;
  readonly plantsAAcheter?: number;
  readonly mottesAPlanter?: number;
  readonly margeComprise: boolean;
}

/** Les quantités d'une ligne ou d'un total, chaque unité à part, avec les mots de la fiche d'une planche. */
function quantites({ poidsDg, graines, plantsAAcheter, mottesAPlanter, margeComprise }: Quantites, semeesEn: readonly string[]): string[] {
  const marge = margeComprise ? ' (marge comprise)' : '';
  const semences = [...(poidsDg === undefined ? [] : [grammes(poidsDg)]), ...(graines === undefined ? [] : [pluriel(graines, 'graine')])];
  return [
    ...(semences.length === 0 ? [] : [`${semences.join(' · ')}${marge}`]),
    ...(plantsAAcheter === undefined ? [] : [`${accorde(plantsAAcheter, 'plant à acheter', 'plants à acheter')}${marge}`]),
    ...(mottesAPlanter === undefined
      ? []
      : [`${accorde(mottesAPlanter, 'motte à planter', 'mottes à planter')}${marge}, plants maison (${semeesEn.length === 0 ? 'semis sans date' : `semés en ${semeesEn.join(', ')}`})`]),
  ];
}

const GERMINATION = 'germination inconnue, prévoir plus';

/** Ce que dit une ligne : ses quantités, ou pourquoi elle n'en a pas. */
function detail(o: LigneAPrevoir): string[] {
  return [
    ...(o.origine === null ? ['Acheté ou élevé ici : non précisé'] : []),
    ...(o.manque === null ? quantites(o, o.semisLe === undefined ? [] : [semaine(o.semisLe.semaine)]) : ['Donnée manquante']),
    ...(o.germinationInconnue ? [GERMINATION] : []),
    ...o.manques,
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
        <strong>{quantites(c, (c.semisMaison ?? []).map((x) => semaine(x.semaine))).join(' · ') || 'Quantité inconnue'}</strong>
        {c.germinationInconnue && <em>{GERMINATION}</em>}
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
                    {SORTES[o.sorte]} · {semaine(o.semaine.semaine)} ({dateCourte(o.date)})
                  </span>
                  <span>{o.planches.map((p) => p.code).join(', ') || 'sans planche'}</span>
                  {detail(o).map((t) => (
                    <span key={t} className="aprevoir-detail">
                      {t}
                    </span>
                  ))}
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
          {donnees.cultures.length === 0 && donnees.perennes.length === 0 && <p>Rien à semer ni à planter ce mois-ci.</p>}
          <ul className="aprevoir-liste">
            {donnees.cultures.map(culture)}
            {donnees.perennes.map((p) => (
              <li key={p.id}>
                <button type="button" data-testid="a-prevoir-perenne" className="aprevoir-ligne" aria-pressed={choisi === p.id} onClick={() => { basculer(p.id, p.planches); }}>
                  <span>
                    <strong>{p.culture}</strong>
                    {p.variete !== null && <small> {p.variete}</small>}
                  </span>
                  <span>
                    Plantation pérenne · {semaine(p.semaine)} ({dateCourte(p.date)})
                  </span>
                  <span>{p.planches.map((x) => x.code).join(', ') || 'sans planche'}</span>
                  <span className="aprevoir-detail">{pluriel(p.nombrePlants, 'plant')} · acheté ou élevé ici : non précisé</span>
                </button>
              </li>
            ))}
          </ul>
          {donnees.perennesSansDate > 0 && (
            <p className="aprevoir-fait">{accorde(donnees.perennesSansDate, 'plantation pérenne sans date : non listée.', 'plantations pérennes sans date : non listées.')}</p>
          )}
          {donnees.faites > 0 && <p className="aprevoir-fait">Déjà fait ce mois-ci : {pluriel(donnees.faites, 'opération')}.</p>}
        </>
      )}
    </section>
  );
}
