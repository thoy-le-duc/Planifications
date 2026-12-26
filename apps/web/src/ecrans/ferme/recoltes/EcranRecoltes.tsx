/** T168 — « Récolté sur prévu » : une ligne par culture, pour une saison. Chargé à la demande. */
import { useEffect, useId, useState, type ReactElement } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { lireRecoltesSaison, type BilanSaison } from '../../recoltes/lecture.ts';
import '../../parcellaire/parcellaire.css';
import { DessinCulture } from '../../../ui/DessinCulture.tsx';
import { Feuille } from '../phyto/Feuille.tsx';

export interface ProprietesEcranRecoltes {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  /** 'AAAA-MM-JJ' : la saison montrée d'abord est la sienne. */
  readonly aujourdhui: string;
  readonly surFermer: () => void;
}

interface Saison {
  readonly id: string;
  readonly nom: string;
  readonly debut: string;
  readonly fin: string;
}

export function EcranRecoltes({ porte, fermeId, aujourdhui, surFermer }: ProprietesEcranRecoltes): ReactElement {
  const [saisons, setSaisons] = useState<readonly Saison[] | null>(null);
  const [choisie, setChoisie] = useState<string | null>(null);
  const [lu, setLu] = useState<{ readonly saison: string; readonly bilan: BilanSaison } | null>(null);
  const [echec, setEchec] = useState(false);
  const idSaison = useId();

  useEffect(() => {
    let actif = true;
    porte.lire<Saison & Record<string, string>>('SELECT id, nom, debut, fin FROM saison WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY debut DESC', [fermeId]).then(
      (s) => {
        if (actif) setSaisons(s);
      },
      () => {
        if (actif) setEchec(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId]);

  const saison = saisons?.find((s) => s.id === choisie) ?? saisons?.find((s) => s.debut <= aujourdhui && aujourdhui <= s.fin) ?? saisons?.[0];
  const debut = saison?.debut;
  const fin = saison?.fin;
  const id = saison?.id;
  useEffect(() => {
    if (id === undefined || debut === undefined || fin === undefined) return undefined;
    let actif = true;
    lireRecoltesSaison(porte, fermeId, { debut, fin }).then(
      (bilan) => {
        if (actif) setLu({ saison: id, bilan });
      },
      (e: unknown) => {
        console.error('Récoltes illisibles', e);
        if (actif) setEchec(true);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, id, debut, fin]);

  const bilan = lu !== null && lu.saison === id ? lu.bilan : null;
  return (
    <Feuille titre="Récolté sur prévu" surtitre="Récoltes" surFermer={surFermer}>
      {saisons !== null && saisons.length > 0 && (
        <p>
          <label htmlFor={idSaison}>Saison </label>
          <select
            id={idSaison}
            value={id ?? ''}
            className="parc-champ"
            onChange={(e) => {
              setChoisie(e.target.value);
            }}
          >
            {saisons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nom}
              </option>
            ))}
          </select>
        </p>
      )}
      {echec ? (
        <p role="alert">Les récoltes n’ont pas pu se lire sur ce téléphone.</p>
      ) : saisons?.length === 0 ? (
        <p>Aucune saison dans cette ferme.</p>
      ) : bilan === null ? (
        <p role="status">Lecture des récoltes…</p>
      ) : (
        <>
          {bilan.cultures.length === 0 && <p>Rien de prévu ni de récolté sur cette saison.</p>}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
            {bilan.cultures.map((c) => (
              <li key={c.cle} data-testid="recolte-culture" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <DessinCulture espece={c.nom} famille={c.famille} />
                <div>
                <strong style={{ display: 'block' }}>{c.nom}</strong>
                {c.lignes.map((l) => (
                  <span key={l} style={{ display: 'block' }}>
                    {l}
                  </span>
                ))}
                {c.sansRendement > 0 && (
                  <span style={{ display: 'block', color: 'var(--couleur-secondaire)' }}>
                    Rendement à renseigner{c.lignes.length > 0 ? ` : ${String(c.sansRendement)} culture${c.sansRendement > 1 ? 's' : ''} pas comptée${c.sansRendement > 1 ? 's' : ''} dans le prévu` : ''}.
                  </span>
                )}
                </div>
              </li>
            ))}
          </ul>
          {bilan.douteuses > 0 && (
            <p>
              {bilan.douteuses} récolte{bilan.douteuses > 1 ? 's' : ''} dont la culture n’est pas sûre : pas comptée{bilan.douteuses > 1 ? 's' : ''}.
            </p>
          )}
        </>
      )}
    </Feuille>
  );
}
