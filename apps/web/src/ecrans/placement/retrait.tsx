/**
 * T97 : la confirmation de « Retirer ce bâtiment » et de « Vider le plan » (docs/backlog/T97-retirer-plan.md), chargée à la demande par le
 * morceau de la zone (menu « Ajouter », panneau de l'élément) : elle n'alourdit pas le morceau de l'éditeur (budget.json, plafond de T13r).
 * Contrat du DOM : ./test/contrat-retrait.ts.
 *
 * À l'ouverture, elle lit la ferme ouverte dans la base locale (lignes de cette ferme seulement, non supprimées), et le cœur calcule ce qui
 * sera retiré et ce qui est gardé, avec la raison (`calculerRetrait`), au jour de la ferme lu au moment du geste. Elle ne s'ouvre pas tant que l'éditeur a un
 * état non enregistré (le geste le dit à sa place : `RAISON_BROUILLON` de ./dupliquer-bouton.tsx). Rien n'est écrit avant « Retirer » : un seul lot par `porte.placer`
 * (par l'éditeur, qui en garde l'annulation), chaque ligne retirée par suppression douce (`supprime_le`), jamais effacée. La porte rejoue les
 * règles (ferme de chaque ligne, zone ou planche encore occupée) et refuse le lot entier au moindre doute.
 *
 * N'importe pas le morceau de l'éditeur : des types, React et le cœur.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { calculerRetrait, type FermePourRetrait, type PorteeRetrait, type Retrait } from '@planif/core/placement';
import type { ChangementPlacement, PorteDonnees } from '@planif/sync';

type Ligne = Readonly<Record<string, unknown>>;
const texte = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * Les lignes de la ferme `fermeId` dont le retrait a besoin, non supprimées. Chaque requête filtre la ferme : une autre ferme rangée dans la
 * même base locale n'y entre jamais.
 */
export async function lireFermePourRetrait(porte: Pick<PorteDonnees, 'lire'>, fermeId: string): Promise<FermePourRetrait> {
  const lire = (sql: string): Promise<Ligne[]> => porte.lire<Ligne>(sql, [fermeId]);
  const [batiments, zones, planches, chemins, points, lieux, places, outils, occupations, assolements, recoltes, arbres, surfaces] = await Promise.all([
    lire('SELECT id, nom, zone_id FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, nom, zone_parente_id FROM zone WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    // Toutes les sortes d'emplacement : planches, rangs et gouttières (T97).
    lire('SELECT id, code, zone_id, sorte FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id FROM chemin WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, nom FROM point_plan WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, batiment_id, point_plan_id FROM lieu_rangement WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, lieu_rangement_id, nom FROM place_rangement WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, lieu_rangement_id FROM outil WHERE ferme_id = ? AND supprime_le IS NULL AND lieu_rangement_id IS NOT NULL ORDER BY id'),
    lire(
      `SELECT o.emplacement_id, s.id AS serie_id, s.statut, p.id AS plantation_id, p.date_arrachage FROM occupation o
         LEFT JOIN serie s ON s.id = o.serie_id AND s.ferme_id = o.ferme_id AND s.supprime_le IS NULL
         LEFT JOIN plantation p ON p.id = o.plantation_id AND p.ferme_id = o.ferme_id AND p.supprime_le IS NULL
        WHERE o.ferme_id = ? AND o.supprime_le IS NULL`,
    ),
    lire(
      `SELECT a.id, a.zone_id, a.emplacement_id, s.fin FROM assolement a JOIN saison s ON s.id = a.saison_id AND s.ferme_id = a.ferme_id
        WHERE a.ferme_id = ? AND a.supprime_le IS NULL`,
    ),
    // Les récoltes et les emplacements qu'elles touchent (liste JSON) : de l'historique de culture.
    lire("SELECT emplacement_ids FROM evenement WHERE ferme_id = ? AND type = 'recolte' AND emplacement_ids IS NOT NULL"),
    // T111 : les arbres, les bassins et les cours.
    lire('SELECT id FROM arbre WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id FROM surface_plan WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
  ]);
  const ids = <T,>(liste: readonly Ligne[], lire: (l: Ligne, id: string) => T | null): T[] =>
    liste.flatMap((l) => {
      const id = texte(l.id);
      const v = id === null ? null : lire(l, id);
      return v === null ? [] : [v];
    });
  return {
    batiments: ids(batiments, (l, id) => ({ id, nom: texte(l.nom) ?? '', zoneId: texte(l.zone_id) })),
    zones: ids(zones, (l, id) => ({ id, nom: texte(l.nom) ?? '', parentId: texte(l.zone_parente_id) })),
    planches: ids(planches, (l, id) => {
      const zoneId = texte(l.zone_id);
      return zoneId === null ? null : { id, code: texte(l.code) ?? '', zoneId, sorte: texte(l.sorte) ?? 'planche' };
    }),
    chemins: ids(chemins, (_l, id) => ({ id })),
    arbres: ids(arbres, (_l, id) => ({ id })),
    surfaces: ids(surfaces, (_l, id) => ({ id })),
    points: ids(points, (l, id) => ({ id, nom: texte(l.nom) ?? '' })),
    lieux: ids(lieux, (l, id) => ({ id, batimentId: texte(l.batiment_id), pointId: texte(l.point_plan_id) })),
    places: ids(places, (l, id) => {
      const lieuId = texte(l.lieu_rangement_id);
      return lieuId === null ? null : { id, lieuId, nom: texte(l.nom) ?? '' };
    }),
    outils: ids(outils, (l, id) => {
      const lieuId = texte(l.lieu_rangement_id);
      return lieuId === null ? null : { id, lieuId };
    }),
    occupations: occupations.flatMap((l) => {
      const emplacementId = texte(l.emplacement_id);
      if (emplacementId === null) return [];
      const serieId = texte(l.serie_id);
      const plantationId = texte(l.plantation_id);
      return [
        {
          emplacementId,
          serie: serieId === null ? null : { id: serieId, statut: texte(l.statut) ?? '' },
          plantation: plantationId === null ? null : { id: plantationId, dateArrachage: texte(l.date_arrachage) },
        },
      ];
    }),
    assolements: ids(assolements, (l, id) => ({ id, zoneId: texte(l.zone_id), emplacementId: texte(l.emplacement_id), saisonFin: texte(l.fin) ?? '' })),
    recoltes: recoltes.flatMap((l) => {
      const e = listeDIds(l.emplacement_ids);
      return e.length === 0 ? [] : [{ emplacementIds: e }];
    }),
  };
}

/** Une liste JSON d'identifiants (texte) ; illisible : vide. */
function listeDIds(v: unknown): string[] {
  if (typeof v !== 'string') return [];
  try {
    const l: unknown = JSON.parse(v);
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Le jour de la ferme (AAAA-MM-JJ) dans son fuseau, maintenant ; fuseau illisible : le jour UTC. */
export async function jourDeLaFerme(porte: Pick<PorteDonnees, 'lire'>, fermeId: string): Promise<string> {
  const [f] = await porte.lire<Ligne>('SELECT fuseau_horaire FROM ferme WHERE id = ?', [fermeId]);
  const fuseau = texte(f?.fuseau_horaire);
  const maintenant = new Date();
  if (fuseau !== null && fuseau !== '') {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
    } catch {
      // Fuseau inconnu du navigateur : le jour UTC.
    }
  }
  return maintenant.toISOString().slice(0, 10);
}

/** Le lot d'écriture du retrait, dans l'ordre du cœur : chaque ligne reçoit `supprime_le`, par le changement que la porte connaît pour elle. */
export function changementsDuRetrait(retrait: Retrait, instant: string): ChangementPlacement[] {
  const valeurs = { supprime_le: instant };
  return retrait.ordre.map((e): ChangementPlacement => {
    switch (e.table) {
      case 'batiment':
        return { sorte: 'batiment', id: e.id, valeurs };
      case 'zone':
        return { sorte: 'zone_creation', id: e.id, valeurs };
      case 'emplacement':
        return { sorte: 'emplacement_creation', id: e.id, valeurs };
      case 'chemin':
      case 'point_plan':
      case 'lieu_rangement':
      case 'arbre':
      case 'surface_plan':
        return { sorte: e.table, id: e.id, valeurs };
    }
  });
}

export interface ProprietesConfirmationRetrait {
  readonly portee: PorteeRetrait;
  readonly porte: Pick<PorteDonnees, 'lire'>;
  readonly fermeId: string;
  /** Écrit le lot par l'éditeur, qui en garde l'annulation (« Annuler l'enregistrement »). */
  readonly ecrire: (lot: readonly ChangementPlacement[]) => Promise<void>;
  readonly fermer: () => void;
}

const FOCALISABLES = 'button:not([disabled])';

/** La confirmation du retrait : ce qui sera retiré, ce qui est gardé et pourquoi, « Retirer » et « Garder tout ». */
export function ConfirmationRetrait(p: ProprietesConfirmationRetrait): ReactElement {
  const idTitre = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [etat, setEtat] = useState<{ readonly retrait: Retrait } | { readonly echec: string } | null>(null);
  const { porte, fermeId, portee } = p;
  useEffect(() => {
    let vivant = true;
    // Le jour de la ferme, lu au moment du geste : il dit ce qui est encore actif et ce qui est de l'historique.
    Promise.all([lireFermePourRetrait(porte, fermeId), jourDeLaFerme(porte, fermeId)]).then(
      ([ferme, jour]) => {
        if (vivant) setEtat({ retrait: calculerRetrait(ferme, portee, jour) });
      },
      () => {
        if (vivant) setEtat({ echec: 'La base du téléphone n’a pas pu être lue : réessayez, puis rechargez la page si cela persiste.' });
      },
    );
    return () => {
      vivant = false;
    };
  }, [porte, fermeId, portee]);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus();
  }, [etat]);

  const retrait = etat !== null && 'retrait' in etat ? etat.retrait : null;
  const refus = etat !== null && 'echec' in etat ? etat.echec : (retrait?.refus ?? null);
  const possible = retrait !== null && refus === null && retrait.ordre.length > 0;
  const c = retrait?.comptes;

  return (
    <div className="pl-voile-modale">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-testid="confirmation-retrait"
        className="pl-modale"
        onKeyDown={(e) => {
          if (e.key === 'Escape') p.fermer();
          if (e.key === 'Tab') {
            const tous = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCALISABLES)];
            const bout = e.shiftKey ? tous[0] : tous.at(-1);
            if (bout !== undefined && document.activeElement === bout) {
              e.preventDefault();
              (e.shiftKey ? tous.at(-1) : tous[0])?.focus();
            }
          }
          // Rien de ce qui se tape dans la confirmation n'atteint l'éditeur (Ctrl+Z, Entrée).
          e.stopPropagation();
        }}
      >
        <h3 id={idTitre}>Retirer</h3>
        {etat === null && <p role="status">Lecture du plan…</p>}
        {retrait !== null && c !== undefined && (
          <>
            <p data-testid="comptes-retrait" data-batiments={c.batiments} data-zones={c.zones} data-planches={c.planches} data-chemins={c.chemins} data-points={c.points} data-lieux={c.lieux} data-arbres={c.arbres ?? 0} data-surfaces={c.surfaces ?? 0} className="pl-resume-serre">
              {retrait.resume}
            </p>
            {retrait.gardes.length > 0 && (
              <ul className="pl-import-erreurs">
                {retrait.gardes.map((g) => (
                  <li key={g.id} data-testid="garde-retrait">
                    {`Gardé : ${g.nom} (${g.raison})`}
                  </li>
                ))}
              </ul>
            )}
            <p className="pl-aide">Les séries, récoltes, saisons et l’historique de culture ne bougent pas. « Annuler l’enregistrement » rétablit tout.</p>
          </>
        )}
        {refus !== null && (
          <p role="alert" data-testid="refus-retrait" className="pl-message pl-erreur">
            {refus}
          </p>
        )}
        <div className="pl-modale-actions">
          <button
            type="button"
            className="pl-bouton pl-principal"
            disabled={!possible}
            onClick={() => {
              if (!possible) return;
              const lot = changementsDuRetrait(retrait, new Date().toISOString());
              p.fermer();
              void p.ecrire(lot);
            }}
          >
            Retirer
          </button>
          <button type="button" className="pl-bouton" onClick={p.fermer}>
            Garder tout
          </button>
        </div>
      </div>
    </div>
  );
}
