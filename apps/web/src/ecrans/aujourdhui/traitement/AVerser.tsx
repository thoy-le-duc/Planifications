/**
 * « À verser » (T196) : ce que le traitement demande, en gros avant « Enregistrer ». Le calcul est
 * celui du cœur. Le volume de bouillie et la cuve se retiennent sur le téléphone, par ferme
 * (../../../donnees/cles-par-ferme.ts) ; ils n'entrent pas au registre. Rien n'est proposé d'office.
 */
import { useId, useState, type ReactElement } from 'react';
import { calculerAVerser, formaterQuantite, jourMois, type AVerser as Resultat, type Quantite } from '@planif/core';
import { cleBouillie } from '../../../donnees/cles-par-ferme.ts';
import { lireNombre } from './regles.ts';

interface Reglages {
  readonly volume: string;
  readonly cuve: string;
}

function lireReglages(fermeId: string): Reglages {
  try {
    const lu = JSON.parse(localStorage.getItem(cleBouillie(fermeId)) ?? '{}') as Partial<Record<keyof Reglages, unknown>> | null;
    return { volume: typeof lu?.volume === 'string' ? lu.volume : '', cuve: typeof lu?.cuve === 'string' ? lu.cuve : '' };
  } catch {
    return { volume: '', cuve: '' };
  }
}

const GROS = { margin: 0, fontFamily: 'var(--police-titre)', fontWeight: 800, overflowWrap: 'anywhere' } as const;
const LIGNE = { margin: 0, fontWeight: 700, fontSize: 18 } as const;

export interface ProprietesAVerser {
  readonly fermeId: string;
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

export function AVerser({ fermeId, dose, surfacesM2, recoltes }: ProprietesAVerser): ReactElement {
  const id = useId();
  const [reglages, setReglages] = useState(() => lireReglages(fermeId));
  const changer = (nouveaux: Reglages) => {
    setReglages(nouveaux);
    try {
      localStorage.setItem(cleBouillie(fermeId), JSON.stringify(nouveaux));
    } catch {
      // Stockage refusé : à ressaisir la prochaine fois.
    }
  };
  const r = calculerAVerser({ dose, surfacesM2, volumeLHa: lireNombre(reglages.volume), cuveL: lireNombre(reglages.cuve) });
  const eau = (micro: number) => formaterQuantite(micro, 'volume');

  const champ = (cle: keyof Reglages, etiquette: string) => (
    <div className="parc-champ-bloc" style={{ justifyContent: 'flex-end' }}>
      <label className="parc-etiquette" htmlFor={`${id}-${cle}`}>
        {etiquette}
      </label>
      <input id={`${id}-${cle}`} className="parc-champ" inputMode="decimal" autoComplete="off" value={reglages[cle]} onChange={(e) => { changer({ ...reglages, [cle]: e.target.value }); }} />
    </div>
  );

  const resultat = () => {
    if (r.sorte === 'unite') return <p style={LIGNE}>Pas de calcul pour l’unité « {dose.unite} » : voyez l’étiquette.</p>;
    if (r.sorte !== 'calcul') return <p style={LIGNE}>{PAS_DE_CHIFFRE[r.sorte]}</p>;
    const quantite = (micro: number) => formaterQuantite(micro, r.grandeur);
    const { cuves } = r;
    const nombre = cuves === null ? 0 : cuves.pleines + (cuves.derniere === null ? 0 : 1);
    return (
      <>
        <p style={{ ...GROS, fontSize: 34, lineHeight: 1.1 }}>
          {quantite(r.produit)} <span style={{ fontSize: 18 }}>de produit</span>
        </p>
        {r.bouillie !== null && (
          <p style={{ ...GROS, fontSize: 20 }}>
            {eau(r.bouillie)} de bouillie{nombre > 0 && ` · ${String(nombre)} ${nombre > 1 ? 'cuves' : 'cuve'}`}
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
          cuves === null && <p className="parc-aide">Saisissez la contenance de votre cuve pour voir les remplissages.</p>
        )}
      </>
    );
  };

  return (
    <section aria-label="À verser" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 12, border: '3px solid var(--couleur-foret)', borderRadius: 'var(--rayon-case)', minWidth: 0 }}>
      <h3 className="parc-etiquette">À verser</h3>
      {resultat()}
      {recoltes.map((x) => (
        <p key={x.cle} style={LIGNE}>
          {x.nom !== null && `${x.nom} : `}
          {x.nom === null ? 'Récolte' : 'récolte'} permise à partir du {jourMois(x.jour)}
        </p>
      ))}
      <div className="parc-grille">
        {champ('volume', 'Volume de bouillie (L/ha)')}
        {champ('cuve', 'Cuve (L)')}
      </div>
      <p className="parc-aide">L’étiquette fait foi.</p>
    </section>
  );
}
