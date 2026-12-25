/**
 * T157 — la liste des cultures finies dont l'arrachage n'est pas noté, triée d'après le journal lu à l'ouverture. Celles
 * qui ont vraiment poussé : cochées, à la fin prévue ou à la dernière récolte. Celles que rien ne dit plantées : à part,
 * sans rien de coché, une réponse par ligne. Un seul bouton, un seul « Annuler ». Chargée au premier tap ; elle suit le
 * plan : ce qu'un autre téléphone note entre-temps en sort.
 */
import { useEffect, useMemo, useState } from 'react';
import type { PorteDonnees } from '@planif/sync';
import { jourDit } from '../../ui/jour-dit.ts';
import type { ArrachageNote } from './arrachage-serie.ts';
import { arracherEnsemble, gesteGarde, GesteCoupe, type ArrachagesNotes, type GesteGarde } from './arrachages.ts';
import type { CultureFinie } from './finies.ts';
import { rangerDejaNotees, trierFinies, type FinieDatee, type FiniesTriees } from './finies-journal.ts';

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
const compte = (n: number, mot: string): string => `${String(n)} ${mot}${pluriel(n)}`;

function planchesDites(planches: CultureFinie['planches']): string {
  const codes = planches.map((p) => p.code);
  const reste = codes.length - PLANCHES_DITES;
  return reste > 1 ? `${codes.slice(0, PLANCHES_DITES).join(', ')} et ${String(reste)} autres` : codes.join(', ');
}

/** « 3 arrachages notés, 1 culture retirée ». */
export function gesteDit(notes: number, retirees: number): string {
  return [notes > 0 ? `${compte(notes, 'arrachage')} noté${pluriel(notes)}` : '', retirees > 0 ? `${compte(retirees, 'culture')} retirée${pluriel(retirees)}` : ''].filter((x) => x !== '').join(', ');
}

/** Ce qui est libre aujourd'hui, compté sur le plan une fois le geste écrit ; jamais supposé. */
export function libresDites({ planches, libres }: Pick<ArrachagesNotes, 'planches' | 'libres'>): string {
  if (libres === planches) return planches > 1 ? `Les ${String(planches)} planches sont libres.` : 'La planche est libre.';
  if (libres === 0) return planches > 1 ? 'Aucune de ces planches n’est encore libre : une autre culture y est, ou y est peut-être encore.' : 'La planche n’est pas encore libre : une autre culture y est, ou y est peut-être encore.';
  return `${compte(libres, 'planche')} libre${pluriel(libres)} sur ${String(planches)} ; les autres portent une autre culture, ou peut-être encore.`;
}

type Reponse = 'jamais' | 'plantee';

export function CulturesFinies({ porte, fermeId, aujourdhui, finies, zoneId, surNote }: ProprietesCulturesFinies) {
  const [triees, setTriees] = useState<(FiniesTriees & { readonly partiel: boolean }) | null>(null);
  const [garde, setGarde] = useState<GesteGarde | null>(null);
  const [toute, setToute] = useState<boolean | null>(null);
  const [decochees, setDecochees] = useState<ReadonlySet<string>>(() => new Set());
  const [reponses, setReponses] = useState<ReadonlyMap<string, Reponse>>(() => new Map());
  const [dates, setDates] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** La culture dont la date se change : un champ de date par ligne coûterait trop sur des centaines. */
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let actif = true;
    const lire = async (): Promise<void> => {
      // La zone affichée d'abord, quelques dizaines de séries ; le reste de la ferme suit.
      const ici = finies.filter((f) => f.zoneId === zoneId);
      if (ici.length > 0 && ici.length < finies.length) {
        const t = await trierFinies(porte, fermeId, aujourdhui, ici);
        if (actif) setTriees((avant) => avant ?? { ...t, partiel: true });
      }
      const [t, g] = await Promise.all([trierFinies(porte, fermeId, aujourdhui, finies), gesteGarde(porte, fermeId, aujourdhui)]);
      if (!actif) return;
      setTriees({ ...t, partiel: false });
      setGarde(g);
    };
    lire().catch((erreur: unknown) => {
      console.error('Cultures finies illisibles', erreur);
      if (actif) setMessage('La liste ne se lit pas : fermez, puis rouvrez.');
    });
    return () => {
      actif = false;
    };
  }, [porte, fermeId, aujourdhui, finies, zoneId, version]);

  const montre = useMemo(() => {
    if (triees === null) return null;
    const toutes = [...triees.plantees, ...triees.jamais];
    const ici = toutes.filter((f) => f.zoneId === zoneId);
    const total = triees.partiel ? finies.length : toutes.length;
    const large = toute ?? ici.length === 0;
    const garder = (l: readonly FinieDatee[]) => (large ? l : l.filter((f) => f.zoneId === zoneId));
    return { ici, total, large, plantees: garder(triees.plantees), jamais: garder(triees.jamais) };
  }, [triees, toute, zoneId, finies]);
  if (triees === null || montre === null) return <p role={message === null ? 'status' : 'alert'}>{message ?? 'Lecture de vos saisies…'}</p>;

  const { plantees, jamais, ici, total, large } = montre;
  const cochees = plantees.filter((f) => !decochees.has(f.cle));
  const aNoter = [...cochees, ...jamais.filter((f) => reponses.get(f.cle) === 'plantee')];
  // « Jamais plantée » vaut pour toute la série, même sur deux zones.
  const aRetirer = [...new Set(jamais.filter((f) => reponses.get(f.cle) === 'jamais').map((f) => f.serieId))];
  const dateDe = (f: FinieDatee): string => dates.get(f.cle) ?? f.date;
  const dejaLa = triees.dejaNotees.reduce((n, f) => n + f.planches.length, 0);

  const cocher = (cles: readonly string[], oui: boolean): void => {
    setDecochees((d) => {
      const n = new Set(d);
      for (const c of cles) if (oui) n.delete(c);
      else n.add(c);
      return n;
    });
  };
  const repondre = (f: FinieDatee, r: Reponse): void => {
    setReponses((avant) => {
      const n = new Map(avant);
      if (n.get(f.cle) === r) n.delete(f.cle);
      else n.set(f.cle, r);
      return n;
    });
  };
  const lancer = (action: () => Promise<void>, echec: (e: unknown) => string): void => {
    if (occupe) return;
    setOccupe(true);
    setMessage(null);
    action()
      .catch((erreur: unknown) => {
        console.error('Geste groupé en échec', erreur);
        setMessage(echec(erreur));
      })
      .finally(() => {
        setOccupe(false);
        setVersion((v) => v + 1);
      });
  };
  const noter = (): void => {
    lancer(
      async () => {
        const fait = await arracherEnsemble(porte, fermeId, aujourdhui, aNoter.map((f) => ({ serieId: f.serieId, libelle: f.libelle, planches: f.planches, date: dateDe(f) })), aRetirer);
        surNote(fait.notes + fait.retirees === 0 ? null : { titre: gesteDit(fait.notes, fait.retirees), texte: libresDites(fait), annuler: fait.annuler });
      },
      (e) => (e instanceof GesteCoupe ? `Coupé en route : ${gesteDit(e.notes, e.retirees)}, pas le reste. Vous pouvez annuler ce geste, ou recommencer pour finir.` : 'Rien n’a été noté : réessayez.'),
    );
  };
  const champDate = (f: FinieDatee) => (
    <input
      type="date"
      aria-label={`Date d’arrachage, ${f.libelle}`}
      value={dateDe(f)}
      min={f.du}
      max={aujourdhui}
      onChange={(e) => {
        const choisie = e.target.value;
        if (choisie >= f.du && choisie <= aujourdhui) setDates((d) => new Map(d).set(f.cle, choisie));
      }}
    />
  );
  const actions = [aNoter.length > 0 ? `Noter ${compte(aNoter.length, 'arrachage')}` : '', aRetirer.length > 0 ? `${aNoter.length > 0 ? 'retirer' : 'Retirer'} ${compte(aRetirer.length, 'culture')}` : ''].filter((x) => x !== '').join(' et ');
  return (
    <div data-testid="finies-triees" className="plan-finies-corps" data-saisie-en-cours={occupe ? 'oui' : undefined}>
      {garde !== null && (
        <div className="plan-finies-geste">
          <p>
            Dernier geste groupé, le {jourDit(garde.le, aujourdhui)} : {gesteDit(garde.notes, garde.retirees)}.
          </p>
          <button
            type="button"
            disabled={occupe}
            onClick={() => {
              lancer(
                async () => {
                  await garde.annuler();
                },
                () => 'L’annulation n’est pas allée au bout : réessayez.',
              );
            }}
          >
            Annuler ce geste
          </button>
        </div>
      )}
      {dejaLa > 0 && (
        <div className="plan-finies-geste">
          <p>{dejaLa > 1 ? `${String(dejaLa)} planches ont déjà leur arrachage noté, sans être libérées.` : 'Une planche a déjà son arrachage noté, sans être libérée.'}</p>
          <button
            type="button"
            disabled={occupe}
            onClick={() => {
              lancer(
                async () => {
                  await rangerDejaNotees(porte, fermeId, triees.dejaNotees.map((f) => f.serieId));
                },
                () => 'Ces planches ne sont pas libérées : réessayez.',
              );
            }}
          >
            Libérer {compte(dejaLa, 'planche')}
          </button>
        </div>
      )}
      {ici.length > 0 && ici.length < total && (
        <div role="group" aria-label="Cultures à montrer" className="plan-finies-choix">
          {[[false, `${ici[0]?.zone ?? ''} (${String(ici.length)})`] as const, [true, `Toute la ferme (${String(total)})`] as const].map(([v, texte]) => (
            <button
              key={texte}
              type="button"
              aria-pressed={large === v}
              disabled={v && triees.partiel}
              onClick={() => {
                setToute(v);
              }}
            >
              {texte}
            </button>
          ))}
        </div>
      )}
      <div className="plan-finies-liste">
        {plantees.length > 0 && (
          <section>
            <p>Décochez ce qui est encore en terre. Touchez une date pour la changer.</p>
            <button
              type="button"
              className="plan-finies-tout"
              onClick={() => {
                cocher(plantees.map((f) => f.cle), cochees.length < plantees.length);
              }}
            >
              {cochees.length < plantees.length ? 'Tout cocher' : 'Tout décocher'}
            </button>
            <ul>
              {plantees.map((f) => (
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
                    champDate(f)
                  ) : (
                    <button
                      type="button"
                      data-testid="date-arrachage"
                      aria-label={`${f.libelle} : arrachée le ${jourDit(dateDe(f), aujourdhui)}, changer la date`}
                      onClick={() => {
                        setOuverte(f.cle);
                      }}
                    >
                      {jourDit(dateDe(f), aujourdhui)}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {jamais.length > 0 && (
          <section>
            <h3>Plantation jamais notée</h3>
            <p>Rien ne dit que ces cultures ont été plantées. Sans réponse, elles restent telles quelles.</p>
            <ul>
              {jamais.map((f) => (
                <li key={f.cle} data-testid="jamais-plantee" className="plan-finies-jamais">
                  <span>
                    <strong>{f.libelle}</strong>
                    <span>{planchesDites(f.planches)}</span>
                  </span>
                  <span role="group" aria-label={f.libelle}>
                    {(['jamais', 'plantee'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={reponses.get(f.cle) === r}
                        onClick={() => {
                          repondre(f, r);
                        }}
                      >
                        {r === 'jamais' ? 'Jamais plantée' : 'Plantée, arrachée depuis'}
                      </button>
                    ))}
                  </span>
                  {reponses.get(f.cle) === 'plantee' && champDate(f)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {message !== null && <p role="alert">{message}</p>}
      {total > 0 && (
        <button type="button" className="plan-modifier plan-arrache" disabled={occupe || actions === ''} onClick={noter}>
          {occupe ? 'Enregistrement…' : actions === '' ? 'Noter' : actions}
        </button>
      )}
    </div>
  );
}
