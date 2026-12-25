/**
 * « Autre culture » (T161) : toute culture en place se choisit pour une récolte, avec recherche par
 * nom, variété, zone ou code de planche, sans accents ni casse.
 */
import { useEffect, useMemo, useState } from 'react';
import { imageDeCulture } from '../../ui/cultures.ts';
import { codesEmplacements, nomCulture, nomFamilleDe, type CultureRecoltee } from './calculs.ts';
import type { CultureEnPlace } from './en-place.ts';

/** Cartes dessinées d'un coup : une grande ferme en a des centaines en place. */
const PAR_PAGE = 40;

const plat = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('œ', 'oe');

/** Ce que la recherche lit d'une culture ; les codes aussi sans tiret (« t2p07 »). */
function texteCherche({ culture: c }: CultureEnPlace): string {
  const codes = c.emplacements.map((e) => e.code);
  return plat([nomCulture(c), ...c.emplacements.map((e) => e.zone), ...codes, ...codes.map((x) => x.replaceAll('-', ''))].join(' '));
}

export function AutreCulture({ lire, surChoisir }: { readonly lire: () => Promise<readonly CultureEnPlace[]>; readonly surChoisir: (c: CultureRecoltee) => void }) {
  const [liste, setListe] = useState<readonly CultureEnPlace[] | null>(null);
  const [illisible, setIllisible] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [montrees, setMontrees] = useState(PAR_PAGE);

  useEffect(() => {
    let actif = true;
    lire().then(
      (l) => {
        if (actif) setListe(l);
      },
      (e: unknown) => {
        console.error('Cultures en place illisibles', e);
        if (actif) setIllisible(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [lire]);

  const indexees = useMemo(() => (liste ?? []).map((x) => ({ x, texte: texteCherche(x) })), [liste]);
  const mots = plat(recherche).split(/\s+/).filter((m) => m !== '');
  const trouvees = indexees.filter((i) => mots.every((m) => i.texte.includes(m)));

  if (illisible) return <p role="alert" className="auj-erreur">Les cultures n’ont pas pu se lire sur ce téléphone.</p>;
  if (liste === null) return <p className="auj-recolte-vide">Lecture des cultures en place…</p>;
  return (
    <>
      <input
        type="search"
        className="auj-autre-recherche"
        aria-label="Chercher une culture ou une planche"
        placeholder="Culture ou planche"
        autoComplete="off"
        value={recherche}
        onChange={(e) => {
          setRecherche(e.target.value);
          setMontrees(PAR_PAGE);
        }}
      />
      {trouvees.length === 0 ? (
        <p className="auj-recolte-vide">{liste.length === 0 ? 'Aucune culture en place.' : 'Aucune culture trouvée.'}</p>
      ) : (
        <ul className="auj-choix">
          {trouvees.slice(0, montrees).map(({ x: { culture: c, mention } }) => {
            const codes = codesEmplacements(c.emplacements);
            const zones = [...new Set(c.emplacements.map((e) => e.zone).filter((z) => z !== ''))].join(' · ');
            return (
              <li key={c.cibleId}>
                <button type="button" data-testid="choix-culture" data-cible={c.cibleId} className="auj-choix-bouton" onClick={() => { surChoisir(c); }}>
                  <span aria-hidden="true" className={`auj-bande auj-bande-${c.famille ?? 'neutre'}`} />
                  <img {...imageDeCulture(c.espece, nomFamilleDe(c))} />
                  <span className="auj-choix-corps">
                    <span className="auj-choix-nom">{c.espece}</span>
                    {c.variete !== null && <span className="auj-choix-variete">{c.variete}</span>}
                    {zones !== '' && <span className="auj-choix-variete">{zones}</span>}
                    {mention !== null && <span className="auj-choix-mention">{mention}</span>}
                  </span>
                  {codes !== null && <span className="auj-code">{codes}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {trouvees.length > montrees && (
        <button type="button" className="auj-autre" onClick={() => { setMontrees((n) => n + PAR_PAGE); }}>
          Voir plus ({trouvees.length - montrees})
        </button>
      )}
    </>
  );
}
