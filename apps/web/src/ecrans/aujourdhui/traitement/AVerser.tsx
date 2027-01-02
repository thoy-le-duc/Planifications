/**
 * « À verser » (T196) : ce que le traitement demande, en gros avant « Enregistrer ». Le calcul est
 * celui du cœur. Le volume de bouillie et la cuve se retiennent sur le téléphone, par ferme
 * (./reglages-bouillie.ts) ; ils n'entrent pas au registre. Rien n'est proposé d'office.
 */
import { useEffect, useId, useState, type ReactElement } from 'react';
import { calculerAVerser, formaterQuantite, jourMois, type AVerser as Resultat, type Quantite } from '@planif/core';
import { phraseAmbigue, type NombreLu } from './nombres.ts';
import type { ReglagesBouillie } from './reglages-bouillie.ts';

const GROS = { margin: 0, fontFamily: 'var(--police-titre)', fontWeight: 800, overflowWrap: 'anywhere' } as const;
const LIGNE = { margin: 0, fontWeight: 700, fontSize: 18 } as const;

export interface ProprietesAVerser {
  readonly reglages: ReglagesBouillie;
  readonly dose: Quantite;
  /** Une par culture qui sera enregistrée ; 0 : surface inconnue. */
  readonly surfacesM2: readonly number[];
  /** Récolte permise à partir de ce jour ; `nom` : dit quand plusieurs cultures sont traitées. */
  readonly recoltes: readonly { readonly cle: string; readonly nom: string | null; readonly jour: string }[];
}

const PAS_DE_CHIFFRE: Readonly<Record<Exclude<Resultat['sorte'], 'calcul' | 'unite'>, string>> = {
  dose: 'Indiquez une dose au-dessus de zéro.',
  surface: 'Surface inconnue : pas de quantité. Indiquez la surface traitée.',
  volume: 'Dose donnée par volume de bouillie : saisissez votre volume de bouillie (L/ha).',
};

/** Lu aux lecteurs d'écran une seconde après la dernière frappe : pas un avis par chiffre tapé. */
function Annonce({ texte }: { readonly texte: string }): ReactElement {
  const [dit, setDit] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDit(texte);
    }, 1_000);
    return () => {
      window.clearTimeout(t);
    };
  }, [texte]);
  return (
    <div data-testid="annonce-a-verser" aria-live="polite" aria-atomic="true" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>
      {dit === texte ? dit : ''}
    </div>
  );
}

const TROP_PEU = 'Trop peu pour être mesuré';

export function AVerser({ reglages, dose, surfacesM2, recoltes }: ProprietesAVerser): ReactElement {
  const id = useId();
  const { textes, changer, volume, cuve } = reglages;
  const r = calculerAVerser({ dose, surfacesM2, volumeLHa: volume.valeur, cuveL: cuve.valeur });
  const eau = (micro: number) => formaterQuantite(micro, 'volume');
  const sansChiffre = r.sorte === 'calcul' ? null : r.sorte === 'unite' ? `Pas de calcul pour l’unité « ${dose.unite} » : voyez l’étiquette.` : PAS_DE_CHIFFRE[r.sorte];
  const nombreDeCuves = r.sorte !== 'calcul' || r.cuves === null ? 0 : r.cuves.pleines + (r.cuves.derniere === null ? 0 : 1);
  const cuvesDites = nombreDeCuves === 0 ? '' : `${String(nombreDeCuves)} ${nombreDeCuves > 1 ? 'cuves' : 'cuve'}`;
  const annonce =
    r.sorte !== 'calcul'
      ? (sansChiffre ?? '')
      : [`À verser : ${r.produit === 0 ? TROP_PEU : `${formaterQuantite(r.produit, r.grandeur)} de produit`}`, r.bouillie === null ? '' : `${eau(r.bouillie)} de bouillie`, cuvesDites].filter((x) => x !== '').join(', ');

  const champ = (cle: 'volume' | 'cuve', etiquette: string, lu: NombreLu) => (
    <div className="parc-champ-bloc" style={{ justifyContent: 'flex-end' }}>
      <label className="parc-etiquette" htmlFor={`${id}-${cle}`}>
        {etiquette}
      </label>
      <input id={`${id}-${cle}`} className="parc-champ" inputMode="decimal" autoComplete="off" aria-describedby={lu.ambigu === null ? undefined : `${id}-${cle}-avis`} value={textes[cle]} onChange={(e) => { changer({ ...textes, [cle]: e.target.value }); }} />
      {lu.ambigu !== null && (
        <p id={`${id}-${cle}-avis`} className="parc-erreur">
          {phraseAmbigue(textes[cle], lu.ambigu)}
        </p>
      )}
    </div>
  );

  const resultat = () => {
    if (r.sorte !== 'calcul') return <p style={LIGNE}>{sansChiffre}</p>;
    const quantite = (micro: number) => formaterQuantite(micro, r.grandeur);
    const { cuves } = r;
    return (
      <>
        <p style={{ ...GROS, fontSize: 34, lineHeight: 1.1 }}>
          {r.produit === 0 ? (
            <span style={{ fontSize: 22 }}>
              {TROP_PEU} ({quantite(0)})
            </span>
          ) : (
            <>
              {quantite(r.produit)} <span style={{ fontSize: 18 }}>de produit</span>
            </>
          )}
        </p>
        {r.bouillie !== null && (
          <p style={{ ...GROS, fontSize: 20 }}>
            {eau(r.bouillie)} de bouillie{cuvesDites !== '' && ` · ${cuvesDites}`}
          </p>
        )}
        {cuves?.pleine != null && (
          <p style={LIGNE}>
            {cuves.pleines > 1 && `${String(cuves.pleines)} fois : `}
            {quantite(cuves.pleine.produit)} pour {eau(cuves.pleine.bouillie)}
          </p>
        )}
        {cuves?.derniere != null && (
          <p style={LIGNE}>
            {cuves.pleines > 0 && 'puis '}
            {quantite(cuves.derniere.produit)} pour {eau(cuves.derniere.bouillie)}
          </p>
        )}
        {r.bouillie === null ? (
          <p className="parc-aide">Saisissez votre volume de bouillie et votre cuve pour voir l’eau et les remplissages.</p>
        ) : (
          cuves === null && (
            <p className="parc-aide">{r.tropPeuParCuve ? `${TROP_PEU} dans une cuve : pas de répartition par cuve.` : 'Saisissez la contenance de votre cuve pour voir les remplissages.'}</p>
          )
        )}
      </>
    );
  };

  return (
    <section aria-label="À verser" style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 6, padding: 12, border: '3px solid var(--couleur-foret)', borderRadius: 'var(--rayon-case)', minWidth: 0 }}>
      <h3 className="parc-etiquette">À verser</h3>
      {resultat()}
      {recoltes.map((x) => (
        <p key={x.cle} style={LIGNE}>
          {x.nom !== null && `${x.nom} : `}
          {x.nom === null ? 'Récolte' : 'récolte'} permise à partir du {jourMois(x.jour)}
        </p>
      ))}
      <div className="parc-grille">
        {champ('volume', 'Volume de bouillie (L/ha)', volume)}
        {champ('cuve', 'Cuve (L)', cuve)}
      </div>
      <p className="parc-aide">L’étiquette fait foi.</p>
      <Annonce texte={annonce} />
    </section>
  );
}
