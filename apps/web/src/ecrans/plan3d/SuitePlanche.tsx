/**
 * T144 — la planche d'un bout à l'autre, à la semaine affichée : ce qui est pris, ce qui est libre et de quand
 * à quand, et « Planter à la suite », qui part du premier mètre libre. Même règle que le remplissage (cœur).
 * Rien pour une gouttière : ses pains n'ont pas de place. Contrat : ./fiche-bande.test.tsx.
 */
import { useEffect, useState } from 'react';
import { bandePlanche, type MorceauDeBande } from '@planif/core/remplissage';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../aujourdhui/jour.ts';
import { versEmplacement, versOccupation, type LigneLocale, type Plan } from '../plan/calculs.ts';
import { avecJournal, lireJournalReel, seriesDe } from '../plan/journal-reel.ts';
import { semaineDe } from '../serie/calculs.ts';
import { libreEnClair } from '../serie/remplissage.ts';
import type { DemandePlantation } from './FichePlanche.tsx';

interface Lue {
  readonly plan: Plan;
  readonly plancheId: string;
  readonly longueurCm: number;
  readonly bandeAu: (jour: string) => readonly MorceauDeBande[];
  /** Occupations dont la position n'est pas notée. */
  readonly supposees: ReadonlySet<string>;
}

async function lire(porte: PorteDonnees, plan: Plan, plancheId: string): Promise<Lue | null> {
  const [emplacements, lignes] = await Promise.all([
    porte.lire<LigneLocale>('SELECT * FROM emplacement WHERE id = ? AND supprime_le IS NULL', [plancheId]),
    porte.lire<LigneLocale>('SELECT o.*, p.precision_date, s.statut AS statut_serie FROM occupation o LEFT JOIN plantation p ON p.id = o.plantation_id LEFT JOIN serie s ON s.id = o.serie_id WHERE o.emplacement_id = ? AND o.supprime_le IS NULL', [plancheId]),
  ]);
  const [ligne] = emplacements;
  if (ligne === undefined) return null;
  const emplacement = versEmplacement(ligne);
  const journal = await lireJournalReel(porte, emplacement.fermeId, seriesDe(lignes));
  const occupations = avecJournal(lignes.map((l) => versOccupation(l, emplacement, l.precision_date === 'annee')), journal, jourDuTelephone(), lignes.map((l) => [String(l.serie_id), l.statut_serie] as const), [emplacement]);
  return { plan, plancheId, longueurCm: Math.round(emplacement.longueurM * 100), bandeAu: (jour) => bandePlanche(emplacement, occupations, jour), supposees: new Set(occupations.flatMap((o) => (o.positionM === null ? [o.id] : []))) };
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 3 mars » ; « 3 mars 2028 » quand ce n'est pas l'année affichée. */
function jourEnClair(date: string, annee: string): string {
  const [a = '', m, j] = date.split('-');
  return `${Number(j) === 1 ? '1er' : String(Number(j))} ${MOIS[Number(m) - 1] ?? ''}${a === annee ? '' : ` ${a}`}`;
}
function quandLibre(m: Extract<MorceauDeBande, { sorte: 'libre' }>, annee: string): string {
  if (m.du !== null && m.au !== null) return ` du ${jourEnClair(m.du, annee)} au ${jourEnClair(m.au, annee)}`;
  if (m.du !== null) return ` depuis le ${jourEnClair(m.du, annee)}`;
  return m.au === null ? '' : ` jusqu’au ${jourEnClair(m.au, annee)}`;
}

export interface ProprietesSuitePlanche {
  readonly porte: PorteDonnees;
  readonly plan: Plan;
  readonly plancheId: string;
  readonly semaine: number;
  readonly surPlanter?: ((d: DemandePlantation) => void) | undefined;
}

export function SuitePlanche({ porte, plan, plancheId, semaine, surPlanter }: ProprietesSuitePlanche) {
  const [lue, setLue] = useState<Lue | null>(null);
  useEffect(() => {
    let actif = true;
    lire(porte, plan, plancheId).then(
      (l) => {
        if (actif) setLue(l);
      },
      (erreur: unknown) => {
        console.error('Fiche de planche : bande illisible', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, plan, plancheId]);

  const lundi = plan.semaines[semaine]?.lundi;
  if (lue?.plan !== plan || lue.plancheId !== plancheId || lundi === undefined) return null;
  const bande = lue.bandeAu(lundi);
  if (bande.length === 0) return null;
  const annee = lundi.slice(0, 4);
  const libres = bande.filter((m) => m.sorte === 'libre');
  const finDeSemaine = plan.semaines[semaine + 1]?.lundi;
  // Libre toute la semaine affichée, sur une planche déjà commencée : vide, « Planter ici » suffit.
  // Ce que le cœur ne dit ni pris ni libre : deux cultures notées au même endroit.
  const incertain = lue.longueurCm - bande.reduce((n, m) => n + m.aCm - m.deCm, 0);
  const suite = incertain > 0 || libres.length === bande.length ? undefined : libres.find((m) => m.au === null || finDeSemaine === undefined || m.au >= finDeSemaine);
  return (
    <div data-testid="fiche-bande" className="fiche-suite">
      <span className="fiche-bande" aria-hidden="true">
        {bande.map((m) => (
          <i key={m.deCm} data-testid={`bande-${m.sorte}`} data-de={m.deCm / 100} data-a={m.aCm / 100} className={`fiche-bande-${m.sorte}`} style={{ flexGrow: m.aCm - m.deCm }} />
        ))}
        {incertain > 0 && <i className="fiche-bande-incertain" style={{ flexGrow: incertain }} />}
      </span>
      {incertain > 0 && <span className="fiche-incertain">Deux cultures sont notées au même endroit : place à vérifier sur la planche.</span>}
      {libres.map((m) => (
        <span key={m.deCm}>
          {libreEnClair(m.aCm - m.deCm, 'cm')}
          {quandLibre(m, annee)}
          {m.aVerifier === true && ', peut-être encore occupé'}
        </span>
      ))}
      {libres.length > 0 && bande.some((m) => m.sorte === 'pris' && lue.supposees.has(m.occupationId)) && <span className="fiche-supposee">Place exacte de la culture pas notée : supposée au début de la planche.</span>}
      {surPlanter !== undefined && suite !== undefined && (
        <button
          type="button"
          data-testid="planter-a-la-suite"
          className="fiche-planter"
          onClick={() => {
            surPlanter({ emplacementId: plancheId, saisonId: plan.saison.id, semaine: semaineDe(lundi), quantite: (suite.aCm - suite.deCm) / 100, positionM: suite.deCm / 100 });
          }}
        >
          Planter à la suite
        </button>
      )}
    </div>
  );
}
