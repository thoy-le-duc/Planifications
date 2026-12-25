/**
 * Vue 3D (T113, règle 2) — les commandes en une barre fine et un tiroir. La barre (Lecture/Pause, curseur de semaine
 * et son libellé, « Plus ») flotte au bas de la scène, semi-transparente ; le tiroir qu'ouvre « Plus » garde le reste
 * (soleil, vitesse, « Prévu seul », « Vue d'ensemble », « Filtres », « Modifier le plan », qualité, « À placer »).
 * Présentation seule : la vue donne l'état et les actions. Le tiroir est toujours dans le DOM ; au téléphone la feuille
 * de style le masque fermé (`data-ouvert="non"`), sur ordinateur il se déploie dans la barre. Contrat : commandes-3d.test.tsx.
 * T117 : au téléphone, la barre s'ouvre repliée en une ligne fine (la semaine affichée et un bouton pour déplier) ;
 * dépliée, une poignée la replie. Sur ordinateur la barre reste dans l'en-tête : la ligne et la poignée n'y sont pas montrées.
 */
import { useId, useState, type ReactElement } from 'react';

export interface ProprietesCommandes3d {
  readonly libelleSemaine: string;
  readonly semaine: number;
  readonly nbSemaines: number;
  readonly surSemaine: (n: number) => void;
  readonly enLecture: boolean;
  readonly surLecture: () => void;
  readonly soleil: {
    /** T122b : « jour » à l'ouverture, une belle lumière sans heure. */
    readonly mode: 'jour' | 'maintenant' | 'curseur';
    readonly quarts: number;
    readonly quartsMax: number;
    readonly libelle: string;
    readonly surMaintenant: () => void;
    readonly surHeure: (quarts: number) => void;
  };
  readonly vitesse: number;
  readonly vitesses: readonly number[];
  readonly surVitesse: (v: number) => void;
  readonly prevuSeul: boolean;
  readonly surPrevuSeul: (b: boolean) => void;
  readonly surVueEnsemble: () => void;
  readonly filtresOuverts: boolean;
  readonly idPanneau: string;
  readonly surFiltres: () => void;
  readonly peutModifier: boolean;
  readonly surModifierPlan: (() => void) | undefined;
  readonly qualite: { readonly reglage: string; readonly libelleAuto: string; readonly surChoisir: (reglage: string) => void };
  readonly enfantsTiroir?: ReactElement;
  /** T117 : au téléphone, les commandes sont repliées en une ligne fine (semaine + dépliage). Défaut : dépliées. */
  readonly replie?: boolean;
  readonly surDeplier?: () => void;
  readonly surReplier?: () => void;
}

export function Commandes3d(p: ProprietesCommandes3d): ReactElement {
  const idCurseur = useId();
  const idHeure = useId();
  const idTiroir = useId();
  const [ouvert, setOuvert] = useState(false);
  const replie = p.replie ?? false;
  return (
    <>
    {replie && (
      <button type="button" data-testid="deplier-3d" className="plan3d-ligne" aria-expanded={false} aria-label="Déplier les commandes" onClick={p.surDeplier}>
        <span className="plan3d-ligne-semaine">{p.libelleSemaine}</span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 15 6-6 6 6" />
        </svg>
      </button>
    )}
    <div data-testid="barre-3d" data-replie={replie ? 'oui' : 'non'} className="plan3d-outils">
      {!replie && (
        <button type="button" data-testid="replier-3d" className="plan3d-poignee" aria-label="Replier les commandes" onClick={p.surReplier}>
          <span aria-hidden="true" />
        </button>
      )}
      <button type="button" data-testid="lecture-3d" className="plan3d-lecture" aria-pressed={p.enLecture} disabled={p.nbSemaines < 2} onClick={p.surLecture}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          {p.enLecture ? <path d="M6 5h4v14H6zM14 5h4v14h-4z" /> : <path d="M7 4.5v15l12.5-7.5z" />}
        </svg>
        {p.enLecture ? 'Pause' : 'Lecture'}
      </button>
      <label htmlFor={idCurseur} className="plan3d-libelle plan3d-libelle-semaine">
        Semaine
      </label>
      <input
        id={idCurseur}
        data-testid="curseur-semaine"
        type="range"
        className="plan3d-curseur"
        min={0}
        max={Math.max(0, p.nbSemaines - 1)}
        step={1}
        value={p.semaine}
        aria-valuetext={p.libelleSemaine}
        disabled={p.nbSemaines === 0}
        onChange={(e) => {
          p.surSemaine(Number(e.target.value));
        }}
      />
      <output data-testid="semaine-3d" htmlFor={idCurseur} className="plan3d-semaine">
        {p.libelleSemaine}
      </output>
      <button
        type="button"
        data-testid="plus-3d"
        className="plan3d-plus"
        aria-expanded={ouvert}
        aria-controls={idTiroir}
        onClick={() => {
          setOuvert((o) => !o);
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
          <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={4} />
        </svg>
        Plus
      </button>
      <div id={idTiroir} data-testid="tiroir-3d" data-ouvert={ouvert ? 'oui' : 'non'} className="plan3d-tiroir">
        <div className="plan3d-soleil">
          <button type="button" data-testid="soleil-maintenant" className="plan3d-lecture plan3d-maintenant" aria-pressed={p.soleil.mode === 'maintenant'} onClick={p.soleil.surMaintenant}>
            Maintenant
          </button>
          <label htmlFor={idHeure} className="plan3d-libelle">
            Heure
          </label>
          <input
            id={idHeure}
            data-testid="curseur-heure"
            type="range"
            className="plan3d-curseur plan3d-curseur-heure"
            min={0}
            max={p.soleil.quartsMax}
            step={1}
            value={p.soleil.quarts}
            aria-valuetext={p.soleil.libelle}
            onChange={(e) => {
              p.soleil.surHeure(Number(e.target.value));
            }}
          />
          <output data-testid="heure-3d" htmlFor={idHeure} className="plan3d-semaine">
            {p.soleil.libelle}
          </output>
        </div>
        <div className="plan3d-deroule">
          <select
            data-testid="vitesse-3d"
            className="plan3d-vitesse"
            aria-label="Vitesse de lecture"
            value={String(p.vitesse)}
            onChange={(e) => {
              p.surVitesse(Number(e.target.value));
            }}
          >
            {p.vitesses.map((v) => (
              <option key={v} value={String(v)}>
                {v === 1 ? '1 sem./s' : `${String(v)} sem./s`}
              </option>
            ))}
          </select>
          <label className="plan3d-prevu">
            <input
              type="checkbox"
              data-testid="prevu-seul-3d"
              checked={p.prevuSeul}
              onChange={(e) => {
                p.surPrevuSeul(e.target.checked);
              }}
            />
            Prévu seul
          </label>
        </div>
        <button type="button" data-testid="vue-ensemble-3d" className="plan3d-bouton" disabled={p.nbSemaines === 0} onClick={p.surVueEnsemble}>
          Vue d’ensemble
        </button>
        <button type="button" data-testid="filtres-bouton-3d" className="plan3d-bouton plan3d-filtres-bouton" aria-expanded={p.filtresOuverts} aria-controls={p.idPanneau} onClick={() => {
            p.surFiltres();
            // La feuille des filtres prend la place du tiroir.
            setOuvert(false);
          }}>
          Filtres
        </button>
        {p.peutModifier && (
          <button type="button" data-testid="modifier-plan" className="plan3d-bouton" onClick={() => p.surModifierPlan?.()}>
            Modifier le plan
          </button>
        )}
        <label className="plan3d-qualite">
          Qualité
          <select
            data-testid="qualite-3d"
            className="plan3d-vitesse"
            value={p.qualite.reglage}
            onChange={(e) => {
              p.qualite.surChoisir(e.target.value);
            }}
          >
            <option value="auto">{p.qualite.libelleAuto}</option>
            <option value="belle">Belle</option>
            <option value="champ">Champ</option>
          </select>
        </label>
        {p.enfantsTiroir}
      </div>
    </div>
    </>
  );
}
