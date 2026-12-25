/**
 * T157 — la liste des cultures finies dont l'arrachage n'est pas noté : tout coché, la fin prévue comme date, un seul
 * bouton. Chargée au premier tap. La liste suit le plan : ce qu'un autre téléphone note entre-temps en sort.
 */
import { useMemo, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { jourDit } from '../../ui/jour-dit.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import type { CultureFinie } from './finies.ts';

export interface ProprietesCulturesFinies {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly aujourdhui: string;
  readonly finies: readonly CultureFinie[];
  /** La zone affichée : proposée d'abord quand la ferme en a plusieurs à noter. */
  readonly zoneId: string | null;
  /** Noté ; null : tout l'était déjà. */
  readonly surNote: (note: ArrachageNote | null) => void;
}

const PLANCHES_DITES = 4;
const pluriel = (n: number): string => (n > 1 ? 's' : '');

function planchesDites(planches: CultureFinie['planches']): string {
  const codes = planches.map((p) => p.code);
  const reste = codes.length - PLANCHES_DITES;
  return reste > 1 ? `${codes.slice(0, PLANCHES_DITES).join(', ')} et ${String(reste)} autres` : codes.join(', ');
}

export function CulturesFinies({ porte, fermeId, aujourdhui, finies, zoneId, surNote }: ProprietesCulturesFinies) {
  const deLaZone = useMemo(() => finies.filter((f) => f.zoneId === zoneId), [finies, zoneId]);
  const [toute, setToute] = useState(deLaZone.length === 0);
  const [decochees, setDecochees] = useState<ReadonlySet<string>>(() => new Set());
  const [dates, setDates] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** La culture dont la date se change : un champ de date par ligne coûterait trop sur des centaines. */
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const montrees = toute || deLaZone.length === 0 ? finies : deLaZone;
  const cochees = montrees.filter((f) => !decochees.has(f.cle));
  const cocher = (cles: readonly string[], oui: boolean): void => {
    setDecochees((d) => {
      const n = new Set(d);
      for (const c of cles) if (oui) n.delete(c);
      else n.add(c);
      return n;
    });
  };
  const noter = (): void => {
    if (occupe || cochees.length === 0) return;
    setOccupe(true);
    setMessage(null);
    import('./arrachages.ts')
      .then((m) => m.arracherEnsemble(porte, fermeId, aujourdhui, cochees.map((f) => ({ serieId: f.serieId, libelle: f.libelle, planches: f.planches, date: dates.get(f.cle) ?? f.fin }))))
      .then(
        ({ notes, annuler }) => {
          surNote(notes === 0 ? null : { titre: `${String(notes)} arrachage${pluriel(notes)} noté${pluriel(notes)}`, texte: cochees.length === 1 ? (cochees[0]?.libelle ?? '') : 'Les planches sont libres depuis la fin prévue.', annuler });
        },
        (erreur: unknown) => {
          console.error('Arrachages non notés', erreur);
          setMessage('Rien n’a été noté : réessayez.');
          setOccupe(false);
        },
      );
  };
  return (
    <div className="plan-finies-corps" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      <p>Décochez ce qui est encore en terre. Chaque arrachage est noté à la fin prévue ; touchez une date pour la changer.</p>
      {deLaZone.length > 0 && deLaZone.length < finies.length && (
        <div role="group" aria-label="Cultures à montrer" className="plan-finies-choix">
          {[
            [false, `${deLaZone[0]?.zone ?? ''} (${String(deLaZone.length)})`] as const,
            [true, `Toute la ferme (${String(finies.length)})`] as const,
          ].map(([v, texte]) => (
            <button
              key={texte}
              type="button"
              aria-pressed={toute === v}
              onClick={() => {
                setToute(v);
              }}
            >
              {texte}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="plan-finies-tout"
        onClick={() => {
          cocher(montrees.map((f) => f.cle), cochees.length < montrees.length);
        }}
      >
        {cochees.length < montrees.length ? 'Tout cocher' : 'Tout décocher'}
      </button>
      <ul className="plan-finies-liste">
        {montrees.map((f) => {
          const date = dates.get(f.cle) ?? f.fin;
          return (
            <li key={f.cle} data-testid="culture-finie">
              <label>
                <input
                  type="checkbox"
                  checked={!decochees.has(f.cle)}
                  onChange={(e) => {
                    cocher([f.cle], e.target.checked);
                  }}
                />
                <span>
                  <strong>{f.libelle}</strong>
                  <span>{planchesDites(f.planches)}</span>
                </span>
              </label>
              {ouverte === f.cle ? (
                <input
                  type="date"
                  aria-label={`Date d’arrachage, ${f.libelle}`}
                  value={date}
                  min={f.du}
                  max={aujourdhui}
                  onChange={(e) => {
                    const choisie = e.target.value;
                    if (choisie >= f.du && choisie <= aujourdhui) setDates((d) => new Map(d).set(f.cle, choisie));
                  }}
                />
              ) : (
                <button
                  type="button"
                  data-testid="date-arrachage"
                  aria-label={`${f.libelle} : arrachée le ${jourDit(date, aujourdhui)}, changer la date`}
                  onClick={() => {
                    setOuverte(f.cle);
                  }}
                >
                  {jourDit(date, aujourdhui)}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {message !== null && <p role="alert">{message}</p>}
      <button type="button" className="plan-modifier plan-arrache" disabled={occupe || cochees.length === 0} onClick={noter}>
        {occupe ? 'Enregistrement…' : `Noter ${String(cochees.length)} arrachage${pluriel(cochees.length)}`}
      </button>
    </div>
  );
}
