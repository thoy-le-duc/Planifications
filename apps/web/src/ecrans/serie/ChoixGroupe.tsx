/**
 * T144 — choisir les planches d'une série par groupe : une zone, une chapelle, des cases, « les N à droite »
 * (même règle que les plantations pérennes, T142). Le résultat s'ajoute à la liste, dans l'ordre des codes.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { choisirPlanches, type SurPlan } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import { ERREURS_CHOIX } from '../plantation/calculs.ts';
import { lirePlantables } from '../plantation/donnees.ts';
import { comparerNoms, type Bibliotheque, type PlancheLue } from './calculs.ts';

export interface ProprietesChoixGroupe {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly jour: string;
  readonly bib: Bibliotheque;
  /** Celles que la culture peut prendre, triées par code. */
  readonly possibles: readonly PlancheLue[];
  readonly choisies: readonly string[];
  readonly surChoisir: (ids: readonly string[]) => void;
  readonly surCocher: (id: string, coche: boolean) => void;
}

interface Groupe {
  readonly id: string;
  readonly nom: string;
  readonly chapelle: boolean;
  readonly planches: readonly PlancheLue[];
}

/** Chaque zone avec ses planches et celles de ses chapelles. */
function groupesDe(bib: Bibliotheque, possibles: readonly PlancheLue[]): readonly Groupe[] {
  const parentes = new Map(bib.hierarchie.zones.map((z) => [z.id as string, z.zoneParenteId as string | null]));
  const dans = (zoneId: string, id: string): boolean => {
    for (let z: string | null = zoneId, n = 0; z !== null && n < 10; z = parentes.get(z) ?? null, n += 1) if (z === id) return true;
    return false;
  };
  return [...bib.zones]
    .map(([id, nom]) => ({ id, nom, chapelle: (parentes.get(id) ?? null) !== null, planches: possibles.filter((p) => dans(p.zoneId, id)) }))
    .filter((g) => g.planches.length > 0)
    .sort((a, b) => comparerNoms(a.nom, b.nom));
}

export function ChoixGroupe({ porte, fermeId, jour, bib, possibles, choisies, surChoisir, surCocher }: ProprietesChoixGroupe) {
  const [cases, setCases] = useState(false);
  const [surPlan, setSurPlan] = useState<ReadonlyMap<string, SurPlan>>(new Map());
  const [nombre, setNombre] = useState('');
  const [zoneDite, setZoneDite] = useState<string | null>(null);
  const [droiteVers, setDroiteVers] = useState<'nord' | 'sud' | null>(null);
  const [cote, setCote] = useState<'droite' | 'gauche' | null>(null);
  const [erreur, setErreur] = useState<{ readonly texte: string; readonly estOuest: boolean } | null>(null);
  const idNombre = useId();

  useEffect(() => {
    let actif = true;
    lirePlantables(porte, fermeId, jour, bib).then(
      ({ planches }) => {
        if (actif) setSurPlan(new Map(planches.flatMap((p) => (p.surPlan === null ? [] : [[p.id, p.surPlan] as const]))));
      },
      (e: unknown) => {
        console.error('Formulaire de série : places du plan illisibles', e);
      },
    );
    return () => {
      actif = false;
    };
  }, [porte, fermeId, jour, bib]);

  const groupes = useMemo(() => groupesDe(bib, possibles), [bib, possibles]);
  // « À droite » se compte dans une zone dont des planches sont sur le plan.
  const placees = groupes.filter((g) => g.planches.filter((p) => surPlan.has(p.id)).length > 1);
  const zone = placees.find((g) => g.id === zoneDite) ?? placees.find((g) => g.planches.some((p) => choisies.includes(p.id))) ?? placees[0];

  function prendre(c: 'droite' | 'gauche', vers: 'nord' | 'sud' | null): void {
    if (zone === undefined) return;
    setCote(c);
    const r = choisirPlanches(zone.planches.map((p) => ({ id: p.id, code: p.code, surPlan: surPlan.get(p.id) ?? null })), [{ sorte: 'cote', cote: c, nombre: Number(nombre) }], vers === null ? {} : { droiteVers: vers });
    if (r.ok) {
      setErreur(null);
      surChoisir(r.groupes[0] ?? []);
      return;
    }
    const codes = r.planches.flatMap((id) => zone.planches.find((p) => p.id === id)?.code ?? []);
    const estOuest = r.erreur === 'rangs_est_ouest';
    setErreur({ estOuest, texte: `${ERREURS_CHOIX[r.erreur]}${codes.length > 0 && !estOuest ? ` En cause : ${codes.join(', ')}.` : ''}` });
  }

  return (
    <>
      <div className="serie-groupes" role="group" aria-label="Prendre un groupe de planches">
        <button
          type="button"
          className="serie-bouton-leger"
          aria-expanded={cases}
          onClick={() => {
            setCases(!cases);
          }}
        >
          Choisir des planches
        </button>
        {groupes.map((g) => (
          <button
            key={g.id}
            type="button"
            className="serie-bouton-leger"
            onClick={() => {
              setErreur(null);
              surChoisir(g.planches.map((p) => p.id));
            }}
          >
            Toute la {g.chapelle ? 'chapelle' : 'zone'} {g.nom} ({g.planches.length})
          </button>
        ))}
      </div>
      {cases && (
        <div className="serie-cases" role="group" aria-label="Planches à cocher">
          {groupes
            .map((g) => ({ ...g, planches: g.planches.filter((p) => p.zoneId === g.id) }))
            .filter((g) => g.planches.length > 0)
            .flatMap((g) => [
              <h4 key={g.id}>{g.nom}</h4>,
              ...g.planches.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={choisies.includes(p.id)}
                    onChange={(e) => {
                      surCocher(p.id, e.target.checked);
                    }}
                  />
                  {p.code}
                </label>
              )),
            ])}
        </div>
      )}
      {zone !== undefined && (
        <div className="serie-cote">
          {placees.length > 1 && (
            <select
              aria-label="Zone où compter"
              className="serie-champ"
              value={zone.id}
              onChange={(e) => {
                setZoneDite(e.target.value);
                setErreur(null);
                setDroiteVers(null);
              }}
            >
              {placees.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nom}
                </option>
              ))}
            </select>
          )}
          <input
            id={idNombre}
            aria-label="Nombre à droite"
            type="number"
            inputMode="numeric"
            min={1}
            max={zone.planches.length}
            placeholder="3"
            className="serie-champ"
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value);
              setErreur(null);
            }}
          />
          {(['droite', 'gauche'] as const).map((c) => (
            <button
              key={c}
              type="button"
              className="serie-bouton-leger"
              disabled={!/^[1-9]\d*$/.test(nombre)}
              onClick={() => {
                prendre(c, droiteVers);
              }}
            >
              Prendre à {c}
            </button>
          ))}
        </div>
      )}
      {erreur !== null && (
        <p role="status" className="serie-erreur">
          {erreur.texte}
        </p>
      )}
      {(erreur?.estOuest === true || droiteVers !== null) && (
        <div className="serie-cote">
          {(['nord', 'sud'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className="serie-bouton-leger"
              aria-pressed={droiteVers === v}
              onClick={() => {
                setDroiteVers(v);
                if (cote !== null) prendre(cote, v);
              }}
            >
              Droite = {v}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
