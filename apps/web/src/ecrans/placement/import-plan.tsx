/**
 * T95 : la fiche « Importer un plan » (docs/backlog/T95-importer-un-plan.md), chargée à la demande par l'éditeur (au toucher de
 * « Importer un plan ») et rendue par le menu « Ajouter » (./zone-ecran.tsx) : elle n'alourdit ni le démarrage ni le morceau de
 * l'éditeur (budget.json). Contrat du DOM : ./test/contrat-import.ts ; format du fichier : docs/plan-prepare.md.
 *
 * Le fichier se choisit sur l'appareil et se lit en local (`File.text()`) : aucun envoi, aucun stockage hors du brouillon. Sa lecture
 * est celle du cœur (`lirePlanPrepare`, toutes les erreurs avec leur chemin) ; s'y ajoutent les noms de zones déjà pris dans la ferme
 * (rien n'est renommé en silence) et ce que l'appli refuserait à l'enregistrement (`refusDeLAppli`). Tout texte du fichier est rendu
 * comme du texte par React, jamais comme du HTML.
 *
 * « Poser au centre de la vue » n'écrit rien : il met au brouillon de l'éditeur, comme la fiche de la serre (T89) et la duplication
 * (T90), les zones (parentes d'abord), les planches, les bâtiments avec leur grille et les contours ; le plan posé par le cœur
 * (`poserPlan`). Un seul « Enregistrer » de l'éditeur écrit tout (`avecCreation`), et l'annulation de l'éditeur le défait.
 *
 * N'importe pas le morceau de l'éditeur : des types, React, le cœur et le morceau de la zone (./zone-ecran.tsx).
 */
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import {
  ECRITURES_MAX_PLAN,
  TAILLE_MAX_PLAN_OCTETS,
  centreDuPlan,
  lirePlanPrepare,
  poserPlan,
  refusDeLAppli,
  repereZone,
  validerContour,
  versRepereZone,
  zonesEnConflit,
  zonesSansContour,
  type PlanPrepare,
  type RepereZone,
} from '@planif/core/placement';
// Par le morceau de la zone, déjà chargé avec l'éditeur : pas de morceau partagé de plus à citer (comme ./duplication.tsx).
import { ajouterCreation } from './zone-ecran.tsx';
import type { CreationSerre, GrilleCreee, PlancheCreee } from './creation-serre.ts';
import type { Batiment, Planche, Zone } from './donnees.ts';
import type { Point } from './tuiles.ts';

/** Écritures au plus par enregistrement (ECRITURES_MAX_PAR_LOT du cœur ; ECRITURES_MAX_PLAN lui est égal). */
const ECRITURES_MAX = ECRITURES_MAX_PLAN;
/** Orientation du plan saisie : de 0 à 359°. */
const ORIENTATION_MAX = 359;

const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const cap = (v: number): number => {
  const c = mm(((v % 360) + 360) % 360);
  return c >= 360 ? 0 : c;
};
const pluriel = (n: number, un: string): string => `${String(n)} ${un}${n > 1 ? 's' : ''}`;
const estSerre = (t: string): boolean => t === 'serre_tunnel' || t === 'serre_chapelle';

// ── Ce que « Poser » met au brouillon (pur) ──────────────────────────────────────────────────────

/**
 * Écritures de l'enregistrement du plan : une création par zone, par planche et par bâtiment, et le contour de chaque zone qui en
 * a un dans l'appli. C'est le lot que `avecCreation` donnera à `porte.placer` (réserve 1 du testeur : les contours comptent).
 */
export function ecrituresDuPlan(plan: PlanPrepare): number {
  return plan.zones.length + plan.planches.length + plan.batiments.length + (plan.zones.length - zonesSansContour(plan).size);
}

export interface ResultatImport {
  readonly creation: CreationSerre;
  readonly batiments: readonly Batiment[];
  /** Les planches placées (repère de leur zone, comme T89). */
  readonly planches: readonly Planche[];
  /** Contour de chaque zone qui en a un, repère de la ferme, au millimètre. */
  readonly contours: ReadonlyMap<string, readonly Point[]>;
  /** Le premier bâtiment, à choisir. */
  readonly premier: string | null;
}

/** Les zones du plan, chaque parente avant ses sous-zones (le plan lu n'a pas de boucle). */
function zonesEnOrdre(plan: PlanPrepare): PlanPrepare['zones'] {
  const rangees: PlanPrepare['zones'][number][] = [];
  const vues = new Set<string>();
  for (let restantes = [...plan.zones]; restantes.length > 0; ) {
    const pretes = restantes.filter((z) => z.parent === null || vues.has(z.parent));
    if (pretes.length === 0) break;
    for (const z of pretes) {
      rangees.push(z);
      vues.add(z.ref);
    }
    restantes = restantes.filter((z) => !vues.has(z.ref));
  }
  return rangees;
}

const aire = (c: readonly (readonly [number, number])[]): number =>
  Math.abs(c.reduce((s, [x, y], i) => s + x * (c[(i + 1) % c.length]?.[1] ?? 0) - (c[(i + 1) % c.length]?.[0] ?? 0) * y, 0)) / 2;
/** Surface écrite : positive et sous le plafond de la base (10 km²), sinon inconnue. */
const surface = (v: number): number | null => (v > 0 && v <= 10_000_000 ? mm(v) : null);

/** Le plan posé au brouillon (le plan est accepté : ni erreur, ni conflit, ni refus de l'appli). */
export function preparerImport(plan: PlanPrepare, pose: { readonly centre: Point; readonly orientationDeg: number }, nouvelId: () => string): ResultatImport {
  const posee = poserPlan(plan, pose);
  const ids = new Map(plan.zones.map((z) => [z.ref, nouvelId()]));
  const idDe = (ref: string | null): string | null => (ref === null ? null : (ids.get(ref) ?? null));
  const sansContour = zonesSansContour(plan);
  const parRef = new Map(plan.zones.map((z, i) => [z.ref, { z, i }]));

  // Bâtiments : posés, avec leur grille (comme T89), chacun abritant sa zone.
  const grilles: Record<string, GrilleCreee> = {};
  const batiments: Batiment[] = plan.batiments.map((b, i) => {
    const p = posee.batiments[i];
    const id = nouvelId();
    // L'allée au millimètre, comme la base l'exige (les mesures du bâtiment le sont aussi à l'écriture).
    const allee = b.grille?.largeur_allee_m;
    const grille: GrilleCreee = { nb_chapelles: b.grille?.nb_chapelles ?? null, nb_troncons: b.grille?.nb_troncons ?? null, largeur_allee_m: allee === undefined ? null : mm(allee) };
    grilles[id] = grille;
    return {
      id,
      nom: b.nom.trim(),
      type: b.type,
      centre: { x: mm(p?.centre.x ?? 0), y: mm(p?.centre.y ?? 0) },
      orientationDeg: cap(p?.orientationDeg ?? 0),
      longueurM: b.longueurM,
      largeurM: b.largeurM,
      hauteurM: b.hauteurM,
      zoneId: idDe(b.zone),
      nouveau: true,
      ligne: { ...grille },
    };
  });
  const abri = new Map(plan.batiments.flatMap((b, i) => (b.zone === null ? [] : [[b.zone, i] as const])));

  // Type d'abri : celui du fichier ; sinon celui de la serre qui abrite la zone, ou de la zone parente (comme T89).
  const types = new Map<string, string | null>();
  const ordre = zonesEnOrdre(plan);
  for (const z of ordre) {
    const b = abri.get(z.ref);
    const serre = b === undefined ? undefined : plan.batiments[b];
    const herite = serre !== undefined && estSerre(serre.type) ? (serre.type === 'serre_tunnel' ? 'tunnel' : 'serre') : z.parent === null ? null : (types.get(z.parent) ?? null);
    types.set(z.ref, z.typeAbri ?? herite);
  }

  const contours = new Map<string, readonly Point[]>();
  const reperes = new Map<string, RepereZone>();
  const surfaces: Record<string, number> = {};
  const zones: Zone[] = ordre.map((z) => {
    const id = idDe(z.ref) ?? '';
    const b = abri.get(z.ref);
    const batiment = b === undefined ? undefined : batiments[b];
    if (batiment !== undefined) {
      reperes.set(z.ref, { centre: batiment.centre, orientationDeg: batiment.orientationDeg });
      const s = surface(batiment.longueurM * batiment.largeurM);
      if (s !== null) surfaces[id] = s;
    } else if (!sansContour.has(z.ref)) {
      // Le contour tel que l'éditeur l'écrira (au millimètre, sens antihoraire) : son repère est celui des planches de la zone.
      const contour = (posee.zones[parRef.get(z.ref)?.i ?? -1]?.contour ?? []).map((p) => ({ x: mm(p.x), y: mm(p.y) }));
      contours.set(id, contour);
      const ecrit = validerContour(contour);
      const r = ecrit.ok ? repereZone({ contour: ecrit.valeur }) : null;
      if (r !== null) reperes.set(z.ref, r);
    }
    const s = b === undefined ? surface(aire(z.contour)) : null;
    if (s !== null) surfaces[id] = s;
    return { id, nom: z.nom.trim(), contour: null, parenteId: idDe(z.parent), typeAbri: types.get(z.ref) ?? null };
  });
  // Les cases d'une serre (sous-zones sans contour) gardent leurs planches dans le repère de la serre, comme la fiche de T89.
  for (const z of ordre) {
    if (reperes.has(z.ref) || z.parent === null) continue;
    const b = abri.get(z.parent);
    const serre = b === undefined ? undefined : batiments[b];
    if (serre !== undefined && sansContour.has(z.ref)) reperes.set(z.ref, { centre: serre.centre, orientationDeg: serre.orientationDeg });
  }
  // T91 : une sous-zone sans repère à elle garde ses planches dans celui de sa zone racine.
  const racine = (ref: string): string => {
    let r = ref;
    for (let k = 0, p = parRef.get(r)?.z.parent ?? null; p !== null && k <= plan.zones.length; k++, p = parRef.get(r)?.z.parent ?? null) r = p;
    return r;
  };
  const repereDe = (ref: string): RepereZone | undefined => reperes.get(ref) ?? reperes.get(racine(ref));

  const creees: PlancheCreee[] = [];
  const planches: Planche[] = [];
  plan.planches.forEach((p, i) => {
    const id = nouvelId();
    const zoneId = idDe(p.zone) ?? '';
    const code = p.code.trim();
    creees.push({ id, zoneId, code, longueurM: p.longueurM, largeurM: p.largeurM });
    const r = repereDe(p.zone);
    const place = posee.planches[i];
    // Sans repère (zone ni placée ni abritée), la planche est créée sans placement : on la place ensuite dans l'éditeur.
    if (r === undefined || place === undefined) return;
    const local = versRepereZone(r, place.centre);
    planches.push({ id, zoneId, code, longueurM: p.longueurM, largeurM: p.largeurM, placement: { x: mm(local.x), y: mm(local.y), orientation_deg: cap(place.orientationDeg - r.orientationDeg) } });
  });

  return { creation: { grilles, zones, surfaces, planches: creees, reprises: [] }, batiments, planches, contours, premier: batiments[0]?.id ?? null };
}

// ── Le dessin de l'aperçu ────────────────────────────────────────────────────────────────────────

/** Les 4 coins d'un rectangle, repère du fichier (y vers le sud) : longueur au cap θ, largeur à sa droite. */
function coins(r: { readonly x: number; readonly y: number; readonly longueurM: number; readonly largeurM: number; readonly orientationDeg: number }): string {
  const t = (r.orientationDeg * Math.PI) / 180;
  const [ux, uy] = [Math.sin(t) * (r.longueurM / 2), -Math.cos(t) * (r.longueurM / 2)];
  const [vx, vy] = [Math.cos(t) * (r.largeurM / 2), Math.sin(t) * (r.largeurM / 2)];
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a = 0, b = 0]) => `${String(mm(r.x + a * ux + b * vx))},${String(mm(r.y + a * uy + b * vy))}`).join(' ');
}

/** Un dessin simple du plan (le repère du fichier est celui du SVG : y vers le bas, le sud). */
function Dessin({ plan }: { readonly plan: PlanPrepare }): ReactElement {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const z of plan.zones) {
    for (const [x, y] of z.contour) {
      xs.push(x);
      ys.push(y);
    }
  }
  for (const r of [...plan.batiments, ...plan.planches]) {
    const d = Math.max(r.longueurM, r.largeurM) / 2;
    xs.push(r.x - d, r.x + d);
    ys.push(r.y - d, r.y + d);
  }
  const c = centreDuPlan(plan);
  const [x0, x1, y0, y1] = xs.length === 0 ? [c.x - 1, c.x + 1, c.y - 1, c.y + 1] : [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const marge = Math.max(x1 - x0, y1 - y0, 1) * 0.04;
  const vue = [x0 - marge, y0 - marge, x1 - x0 + 2 * marge, y1 - y0 + 2 * marge].map((v) => String(mm(v))).join(' ');
  return (
    <svg data-testid="dessin-import-plan" className="pl-import-dessin" viewBox={vue} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Dessin du plan, le nord en haut">
      {plan.zones.map((z) => (
        <polygon key={`z${z.ref}`} className="pl-import-zone" points={z.contour.map(([x, y]) => `${String(x)},${String(y)}`).join(' ')} vectorEffect="non-scaling-stroke" />
      ))}
      {plan.batiments.map((b) => (
        <polygon key={`b${b.ref}`} className="pl-import-batiment" points={coins(b)} vectorEffect="non-scaling-stroke" />
      ))}
      {plan.planches.map((p, i) => (
        // Deux planches peuvent porter le même code dans deux zones : le rang les distingue.
        <polygon key={`p${String(i)}`} className="pl-import-planche" points={coins(p)} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

// ── La fiche ─────────────────────────────────────────────────────────────────────────────────────

type Etat<T> = (maj: (avant: T) => T) => void;

/**
 * Ce que la fiche fait dans l'éditeur, dans cet ordre (le tableau de « Dupliquer », reçu du menu « Ajouter ») : se fermer ; à
 * « Poser », mettre au brouillon les bâtiments, les planches, la création ; choisir le premier bâtiment ; les changements déjà au
 * brouillon (comptés avec ceux du plan contre 500) ; les contours.
 */
export type EditeurDeLImport = readonly [
  fermer: () => void,
  batiments: Etat<ReadonlyMap<string, Batiment>>,
  planches: Etat<ReadonlyMap<string, Planche>>,
  creation: Etat<CreationSerre | null>,
  choisir: (id: string) => void,
  deja: number,
  contours: Etat<ReadonlyMap<string, readonly Point[]>>,
];

export interface ProprietesFicheImport {
  /** Les zones de la ferme (celles du brouillon comprises), nulles tant qu'elles ne sont pas lues : un nom pris n'est pas importé. */
  readonly zones: readonly Zone[] | null;
  /** Centre de la vue, repère de la ferme. */
  readonly centre: Point;
  readonly nouvelId: () => string;
  readonly editeur: EditeurDeLImport;
}

/** Ce que la fiche sait du fichier choisi. */
type Lu = { readonly etat: 'vide' } | { readonly etat: 'lecture' } | { readonly etat: 'refus'; readonly erreurs: readonly string[] } | { readonly etat: 'plan'; readonly plan: PlanPrepare };

/** Les raisons de refuser un plan lu dans cette ferme : noms de zones déjà pris, puis limites de l'appli. */
function refusDansLaFerme(plan: PlanPrepare, zones: readonly Zone[] | null): string[] {
  // Sans les zones de la ferme, les conflits de noms ne se vérifient pas : rien n'est importé.
  if (zones === null) return ['zones : les zones de la ferme ne sont pas encore lues, réessayez dans un instant'];
  const conflits = zonesEnConflit(
    plan,
    zones.map((z) => z.nom),
  );
  return [
    ...(conflits.length === 0
      ? []
      : [`zones : ${conflits.length > 1 ? 'ces noms sont déjà ceux de zones' : 'ce nom est déjà celui d’une zone'} de la ferme : ${conflits.map((n) => `« ${n} »`).join(', ')}. Renommez-les dans le fichier : rien n’est renommé à votre place.`]),
    ...refusDeLAppli(plan),
  ];
}

/** Un nombre saisi (virgule ou point) ; vide ou illisible : NaN. */
const lu = (texte: string): number => (texte.trim() === '' ? Number.NaN : Number(texte.trim().replace(',', '.')));

const FOCALISABLES = 'button:not([disabled]), input:not([disabled])';

/** La fiche « Importer un plan ». */
export function FicheImport(p: ProprietesFicheImport): ReactElement {
  const [fermer, batiments, planches, creation, choisir, deja, contours] = p.editeur;
  const idTitre = useId();
  const idAide = useId();
  const ref = useRef<HTMLDivElement>(null);
  // Le dernier fichier choisi : une lecture plus ancienne qui finit après lui est ignorée.
  const tour = useRef(0);
  const [fichier, setFichier] = useState<Lu>({ etat: 'vide' });
  const [orientation, setOrientation] = useState('0');
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
  }, []);

  function choisirFichier(f: File | undefined): void {
    const n = ++tour.current;
    if (f === undefined) {
      setFichier({ etat: 'vide' });
      return;
    }
    // Plus de 1 Mo : refusé avant toute lecture.
    if (f.size > TAILLE_MAX_PLAN_OCTETS) {
      setFichier({ etat: 'refus', erreurs: ['fichier : plus de 1 Mo, il n’est pas lu (coupez le plan en plusieurs fichiers)'] });
      return;
    }
    setFichier({ etat: 'lecture' });
    f.text().then(
      (texte) => {
        if (n !== tour.current) return;
        const r = lirePlanPrepare(texte);
        setFichier(r.ok ? { etat: 'plan', plan: r.plan } : { etat: 'refus', erreurs: r.erreurs });
      },
      () => {
        if (n === tour.current) setFichier({ etat: 'refus', erreurs: ['fichier : illisible sur cet appareil'] });
      },
    );
  }

  const plan = fichier.etat === 'plan' ? fichier.plan : null;
  const erreurs = fichier.etat === 'refus' ? fichier.erreurs : plan === null ? [] : refusDansLaFerme(plan, p.zones);
  const accepte = plan !== null && erreurs.length === 0 ? plan : null;
  const cap0 = lu(orientation);
  const ecritures = accepte === null ? 0 : ecrituresDuPlan(accepte) + deja;
  const raison =
    accepte === null
      ? null
      : !(cap0 >= 0 && cap0 <= ORIENTATION_MAX)
        ? `L’orientation va de 0 à ${String(ORIENTATION_MAX)}°.`
        : ecritures > ECRITURES_MAX
          ? deja > 0
            ? `Avec les changements déjà au brouillon, l’enregistrement demanderait ${String(ecritures)} écritures, ${String(ECRITURES_MAX)} au plus : enregistrez d’abord, puis importez ce plan.`
            : `Ce plan demande ${String(ecritures)} écritures en un seul enregistrement (contours compris), ${String(ECRITURES_MAX)} au plus : coupez le plan en deux fichiers.`
          : null;

  function poser(): void {
    // Le bouton est désactivé dans ces cas ; la garde reste (réserve 1 : rien au brouillon au-delà de 500 écritures).
    if (accepte === null || raison !== null) return;
    const r = preparerImport(accepte, { centre: p.centre, orientationDeg: cap0 }, p.nouvelId);
    fermer();
    batiments((avant) => new Map([...avant, ...r.batiments.map((b): [string, Batiment] => [b.id, b])]));
    planches((avant) => new Map([...avant, ...r.planches.map((x): [string, Planche] => [x.id, x])]));
    creation((avant) => ajouterCreation(avant, r.creation));
    contours((avant) => new Map([...avant, ...r.contours]));
    if (r.premier !== null) choisir(r.premier);
  }

  return (
    <div className="pl-voile-modale">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-testid="fiche-import-plan"
        className="pl-modale"
        onKeyDown={(e) => {
          if (e.key === 'Escape') fermer();
          if (e.key === 'Tab') {
            const tous = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCALISABLES)];
            const bout = e.shiftKey ? tous[0] : tous.at(-1);
            if (bout !== undefined && document.activeElement === bout) {
              e.preventDefault();
              (e.shiftKey ? tous.at(-1) : tous[0])?.focus();
            }
          }
          // Rien de ce qui se tape dans la fiche n'atteint l'éditeur (Ctrl+Z, Entrée).
          e.stopPropagation();
        }}
      >
        <h3 id={idTitre}>Importer un plan</h3>
        <label className="pl-champ">
          <span>Fichier du plan (.json)</span>
          <input
            type="file"
            accept=".json,application/json"
            data-testid="fichier-plan"
            onChange={(e) => {
              choisirFichier(e.currentTarget.files?.[0]);
            }}
          />
        </label>
        {fichier.etat === 'lecture' && <p role="status">Lecture du fichier…</p>}
        {erreurs.length > 0 && (
          <div role="alert" data-testid="erreurs-import-plan" className="pl-message pl-erreur">
            <p>Ce plan n’est pas importé, rien n’est changé :</p>
            <ul className="pl-import-erreurs">
              {erreurs.map((m, i) => (
                // Deux erreurs peuvent avoir le même texte : le rang les distingue.
                <li key={i} data-testid="erreur-import-plan">
                  {m}
                </li>
              ))}
            </ul>
          </div>
        )}
        {accepte !== null && (
          <>
            <p data-testid="nom-import-plan" className="pl-resume-serre">
              {accepte.nom}
            </p>
            <p data-testid="compte-import-plan" data-batiments={accepte.batiments.length} data-zones={accepte.zones.length} data-planches={accepte.planches.length}>
              {`${pluriel(accepte.batiments.length, 'bâtiment')}, ${pluriel(accepte.zones.length, 'zone')}, ${pluriel(accepte.planches.length, 'planche')}`}
            </p>
            <Dessin plan={accepte} />
            <label className="pl-champ">
              <span>Orientation du plan (°)</span>
              <input
                aria-label="Orientation du plan (°)"
                type="number"
                min={0}
                max={ORIENTATION_MAX}
                step="any"
                inputMode="decimal"
                autoComplete="off"
                value={orientation}
                onChange={(e) => {
                  setOrientation(e.target.value);
                }}
              />
            </label>
            {raison !== null && (
              <p id={idAide} data-testid="aide-import-plan" className="pl-aide">
                {raison}
              </p>
            )}
            <p className="pl-aide">Le plan se pose au centre de la vue, tourné de l’orientation choisie. Rien n’est écrit avant « Enregistrer ».</p>
          </>
        )}
        <div className="pl-modale-actions">
          {accepte !== null && (
            <button type="button" className="pl-bouton pl-principal" disabled={raison !== null} aria-describedby={raison === null ? undefined : idAide} onClick={poser}>
              Poser au centre de la vue
            </button>
          )}
          <button
            type="button"
            className="pl-bouton"
            onClick={() => {
              fermer();
            }}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
