/**
 * T112b : la fiche « Regrouper en un module » (docs/backlog/T112b-module-enregistre.md), chargée à la demande par le menu « Ajouter » du
 * morceau de la zone : elle n'alourdit pas le morceau de l'éditeur (budget.json). Contrat du DOM : ./test/contrat-module.ts.
 *
 * À l'ouverture, elle lit la ferme ouverte dans la base locale (lignes de cette ferme seulement, non supprimées). On coche des serres (celles
 * qui ont une grille : le cœur refuse les autres) ; le
 * cœur (`regrouperEnModule`) dit aussitôt ce que sera le module, ou pourquoi il est refusé. L'écran ajoute ce que le cœur ne voit pas : une
 * zone qui disparaît (celle qui abritait une serre) ne doit porter ni planche ni historique de culture (jamais de planche sans zone).
 * Rien n'est écrit avant « Regrouper » : un seul lot par `porte.placer` (par l'éditeur, qui en garde l'annulation) — le module et sa zone,
 * les zones gardées (même id, donc mêmes planches et même historique) sous la zone du module avec leurs chapelles, leurs planches placées
 * recalées dans le repère du module, puis les anciennes serres et leurs zones retirées (suppression douce). La porte rejoue les règles.
 *
 * N'importe pas le morceau de l'éditeur : des types, React et le cœur.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { depuisRepereZone, lireCouverture, lireGrilleDetail, regrouperEnModule, versRepereZone, type BatimentPourModule, type ModuleCree, type RepereZone, type ZonePourModule } from '@planif/core/placement';
import type { EquipementAbri, TypeAbri } from '@planif/core';
import { equipementsDeZone, validerEquipementsAbri, type ZoneAbri } from '@planif/core/abris';
import type { ChangementPlacement, PorteDonnees } from '@planif/sync';

const TYPES_ABRI: readonly TypeAbri[] = ['plein_champ', 'tunnel', 'serre', 'hors_sol'];
type Ligne = Readonly<Record<string, unknown>>;
const texte = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const mm = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const cap = (v: number): number => mm((((v % 360) + 360) % 360) % 360);

/** Une serre de la ferme (tunnel ou chapelle), telle que le cœur la regroupe. */
interface SerreLue extends BatimentPourModule {
  readonly type: string;
}

interface PlancheLue {
  readonly id: string;
  readonly zoneId: string;
  readonly placement: { readonly x: number; readonly y: number; readonly orientation_deg: number } | null;
}

/** Ce que la fiche lit de la ferme ouverte. */
export interface FermePourRegrouper {
  readonly serres: readonly SerreLue[];
  readonly zones: readonly ZonePourModule[];
  readonly planches: readonly PlancheLue[];
  /** Zones qui ont des assolements (historique de culture), non supprimés. */
  readonly zonesAvecHistorique: ReadonlySet<string>;
  /** T112c : zones qu'un événement d'état d'abri de la ferme désigne (annulations comprises) ; absent : aucune. */
  readonly zonesAvecEtatAbri?: ReadonlySet<string>;
  /** T127 : le type d'abri et les équipements réglés de chaque zone (nuls : ceux du type) ; absent : rien de réglé. */
  readonly abris?: ReadonlyMap<string, Pick<ZoneAbri, 'typeAbri' | 'equipementsAbri'>>;
}

/** Les lignes de la ferme `fermeId` dont le regroupement a besoin, non supprimées. Chaque requête filtre la ferme. */
export async function lireFermePourRegrouper(porte: Pick<PorteDonnees, 'lire'>, fermeId: string): Promise<FermePourRegrouper> {
  const lire = (sql: string): Promise<Ligne[]> => porte.lire<Ligne>(sql, [fermeId]);
  const [batiments, zones, emplacements, assolements, etatsAbri] = await Promise.all([
    lire(
      `SELECT id, nom, type, centre_x_m, centre_y_m, orientation_deg, longueur_m, largeur_m, hauteur_m, nb_chapelles, nb_troncons, largeur_allee_m, grille_detail, couverture, zone_id
         FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL AND type IN ('serre_tunnel', 'serre_chapelle') AND nb_chapelles IS NOT NULL ORDER BY nom, id`,
    ),
    lire('SELECT id, nom, zone_parente_id, chapelle_debut, chapelle_fin, troncon, type_abri, equipements_abri FROM zone WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT id, zone_id, placement_x_m, placement_y_m, orientation_deg FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id'),
    lire('SELECT DISTINCT zone_id FROM assolement WHERE ferme_id = ? AND supprime_le IS NULL AND zone_id IS NOT NULL'),
    // T112c : l'historique d'état d'abri (le détail illisible ne désigne rien : json_extract n'est jamais appelé sur un texte qui n'est pas du JSON).
    lire(
      `SELECT DISTINCT lower(CASE WHEN json_valid(detail) THEN json_extract(detail, '$.zoneId') END) AS zone_id
         FROM evenement WHERE ferme_id = ? AND type = 'etat_abri'`,
    ),
  ]);
  const serres = batiments.flatMap((b): SerreLue[] => {
    const [id, nom, type] = [texte(b.id), texte(b.nom), texte(b.type)];
    const [x, y, o, l, L, h] = [b.centre_x_m, b.centre_y_m, b.orientation_deg, b.longueur_m, b.largeur_m, b.hauteur_m].map(nombre);
    if (id === null || nom === null || type === null || x == null || y == null || o == null || l == null || L == null || h == null) return [];
    const detail = lireGrilleDetail(b.grille_detail);
    return [
      {
        id,
        nom,
        type,
        centre: { x, y },
        orientationDeg: o,
        longueurM: l,
        largeurM: L,
        hauteurM: h,
        nbChapelles: nombre(b.nb_chapelles),
        nbTroncons: nombre(b.nb_troncons),
        largeurAlleeM: nombre(b.largeur_allee_m),
        ...(detail === null ? {} : { grilleDetail: detail }),
        couverture: lireCouverture('serre_chapelle', b.couverture),
        zoneId: texte(b.zone_id),
      },
    ];
  });
  const zonesLues = zones.flatMap((z): ZonePourModule[] => {
    const id = texte(z.id);
    if (id === null) return [];
    const zone: ZonePourModule = { id, nom: texte(z.nom) ?? '', parentId: texte(z.zone_parente_id) };
    // T127 : une serre déjà regroupée se regroupe encore : ses zones gardent leurs chapelles.
    return (z.chapelle_debut ?? z.troncon) == null ? [zone] : [{ ...zone, chapelleDebut: nombre(z.chapelle_debut), chapelleFin: nombre(z.chapelle_fin), troncon: nombre(z.troncon) }];
  });
  const planches = emplacements.flatMap((e): PlancheLue[] => {
    const [id, zoneId] = [texte(e.id), texte(e.zone_id)];
    if (id === null || zoneId === null) return [];
    const [x, y, o] = [nombre(e.placement_x_m), nombre(e.placement_y_m), nombre(e.orientation_deg)];
    return [{ id, zoneId, placement: x === null || y === null || o === null ? null : { x, y, orientation_deg: o } }];
  });
  const abris = new Map(
    zones.flatMap((z): [string, Pick<ZoneAbri, 'typeAbri' | 'equipementsAbri'>][] => {
      const [id, typeAbri] = [texte(z.id), TYPES_ABRI.find((t) => t === z.type_abri)];
      if (id === null || typeAbri === undefined) return [];
      const lus = z.equipements_abri == null ? null : validerEquipementsAbri(z.equipements_abri);
      return [[id, { typeAbri, equipementsAbri: lus?.ok === true ? lus.valeur : null }]];
    }),
  );
  return {
    abris,
    serres,
    zones: zonesLues,
    planches,
    zonesAvecHistorique: new Set(assolements.flatMap((a) => texte(a.zone_id) ?? [])),
    zonesAvecEtatAbri: new Set(etatsAbri.flatMap((e) => texte(e.zone_id) ?? [])),
  };
}

/**
 * T127 : les équipements d'abri de la serre regroupée. Ceux réglés sur les serres d'avant s'ils sont les mêmes partout (une serre sans
 * réglage a ceux de son type) ; `null` : rien n'était réglé ; 'differents' : ils ne se reprennent pas, l'aperçu le dit.
 */
export function equipementsDuModule(ferme: FermePourRegrouper, r: ModuleCree): readonly EquipementAbri[] | null | 'differents' {
  const abris = r.avant.batiments.flatMap((b) => (b.zoneId === null ? [] : (ferme.abris?.get(b.zoneId) ?? [])));
  if (abris.every((a) => a.equipementsAbri === null)) return null;
  const [premiers = [], ...autres] = abris.map(equipementsDeZone);
  return autres.every((l) => l.join() === premiers.join()) ? premiers : 'differents';
}

const pluriel = (n: number, un: string): string => `${String(n)} ${un}${n > 1 ? 's' : ''}`;

/** L'aperçu : « 3 serres regroupées : 6 chapelles × 3 tronçons, 18 zones », puis les allées s'il y en a (« allées de 4,70 m ») ; T127 : celui du cœur pour une grille détaillée. */
export function apercuDuModule(r: ModuleCree, ferme?: FermePourRegrouper): string {
  const forme = apercuDeLaForme(r);
  return ferme !== undefined && equipementsDuModule(ferme, r) === 'differents'
    ? `${forme} Équipements (ouvrants, portes, chauffage, voile) différents d’une serre à l’autre : à régler de nouveau sur la serre regroupée.`
    : forme;
}

function apercuDeLaForme(r: ModuleCree): string {
  const b = r.batiment;
  // T127 : une grille détaillée se dit en clair : tronçons, allées, découpe.
  if (b.grilleDetail != null) return `${r.resume}.`;
  const tete = `${pluriel(r.batimentsRetires.length, 'serre')} regroupées : ${pluriel(b.nbChapelles ?? 1, 'chapelle')} × ${pluriel(b.nbTroncons ?? 1, 'tronçon')}, ${pluriel(r.zones.length, 'zone')}`;
  const allee = (b.nbTroncons ?? 1) > 1 && (b.largeurAlleeM ?? 0) > 0 ? ` ; allées de ${(b.largeurAlleeM ?? 0).toFixed(2).replace('.', ',')} m` : '';
  return `${tete}${allee}.`;
}

/**
 * Le refus de l'écran : une zone qui disparaît porte encore des planches ou un historique de culture, ou (T112c) un historique d'état
 * d'abri au journal (la porte et le serveur refusent de la retirer), ou null.
 */
export function refusDesZonesRetirees(ferme: FermePourRegrouper, r: ModuleCree): string | null {
  for (const id of r.zonesRetirees) {
    if (ferme.zonesAvecEtatAbri?.has(id.toLowerCase()) === true) {
      const nom = ferme.zones.find((z) => z.id === id)?.nom ?? 'Une zone';
      return `« ${nom} » a un historique d’état d’abri au journal (ouvrants, portes, chauffage, voile) : elle ne peut pas disparaître dans un regroupement, pour garder cet historique.`;
    }
    if (!ferme.planches.some((p) => p.zoneId === id) && !ferme.zonesAvecHistorique.has(id)) continue;
    const nom = ferme.zones.find((z) => z.id === id)?.nom ?? 'Une zone';
    return `« ${nom} » porte encore des planches ou un historique de culture à elle : rangez-les dans l’une de ses sous-zones avant de regrouper (jamais de planche sans zone).`;
  }
  return null;
}

/**
 * Le lot du regroupement, dans un ordre que la porte et le serveur acceptent : la zone du module, le module, les zones gardées sous lui
 * (avec leurs chapelles), leurs planches placées recalées dans le repère du module, puis les serres et les zones retirées.
 */
export function changementsDuModule(ferme: FermePourRegrouper, r: ModuleCree, instant: string): ChangementPlacement[] {
  const b = r.batiment;
  const tunnels = r.avant.batiments.every((x) => ferme.serres.find((s) => s.id === x.id)?.type === 'serre_tunnel');
  const equipements = equipementsDuModule(ferme, r);
  const lot: ChangementPlacement[] = [
    {
      sorte: 'zone_creation',
      id: r.zoneModule.id,
      valeurs: { nom: r.zoneModule.nom, type_abri: tunnels ? 'tunnel' : 'serre', zone_parente_id: r.zoneModule.parentId, ...(equipements === null || equipements === 'differents' ? {} : { equipements_abri: equipements }) },
    },
    {
      sorte: 'batiment',
      id: b.id,
      valeurs: {
        nom: b.nom,
        type: tunnels ? 'serre_tunnel' : 'serre_chapelle',
        longueur_m: mm(b.longueurM),
        largeur_m: mm(b.largeurM),
        hauteur_m: mm(b.hauteurM),
        centre_x_m: mm(b.centre.x),
        centre_y_m: mm(b.centre.y),
        orientation_deg: cap(b.orientationDeg),
        zone_id: r.zoneModule.id,
        nb_chapelles: b.nbChapelles,
        nb_troncons: b.nbTroncons,
        largeur_allee_m: b.largeurAlleeM,
        ...(b.grilleDetail == null ? {} : { grille_detail: b.grilleDetail }),
        ...(b.couverture == null ? {} : { couverture: lireCouverture('serre_chapelle', b.couverture) }),
      },
    },
  ];
  for (const z of r.zones) {
    lot.push({ sorte: 'zone_creation', id: z.id, valeurs: { zone_parente_id: z.parentId, chapelle_debut: z.chapelleDebut, chapelle_fin: z.chapelleFin, troncon: z.troncon } });
  }
  // Les planches placées gardent leur place sur le terrain : du repère de leur ancienne serre à celui du module.
  const module: RepereZone = { centre: b.centre, orientationDeg: b.orientationDeg };
  const ancienneParente = new Map(r.avant.zones.map((z) => [z.id, z.parentId]));
  for (const z of r.zones) {
    const serre = r.avant.batiments.find((s) => s.zoneId !== null && (s.zoneId === z.id || s.zoneId === ancienneParente.get(z.id)));
    if (serre === undefined) continue;
    const ancien: RepereZone = { centre: serre.centre, orientationDeg: serre.orientationDeg };
    for (const p of ferme.planches) {
      if (p.zoneId !== z.id || p.placement === null) continue;
      const local = versRepereZone(module, depuisRepereZone(ancien, p.placement));
      lot.push({ sorte: 'emplacement', id: p.id, placement: { x: mm(local.x), y: mm(local.y), orientation_deg: cap(p.placement.orientation_deg + serre.orientationDeg - b.orientationDeg) } });
    }
  }
  for (const id of r.batimentsRetires) lot.push({ sorte: 'batiment', id, valeurs: { supprime_le: instant } });
  for (const id of r.zonesRetirees) lot.push({ sorte: 'zone_creation', id, valeurs: { supprime_le: instant } });
  return lot;
}

export interface ProprietesFicheModule {
  readonly porte: Pick<PorteDonnees, 'lire'>;
  readonly fermeId: string;
  readonly nouvelId: () => string;
  /** Écrit le lot par l'éditeur, qui en garde l'annulation (« Annuler l'enregistrement »). */
  readonly ecrire: (lot: readonly ChangementPlacement[]) => Promise<void>;
  readonly fermer: () => void;
}

const FOCALISABLES = 'button:not([disabled]), input:not([disabled])';

/** La fiche : les serres à cocher, le nom du module, l'aperçu ou le refus, « Regrouper » et « Annuler ». */
export function FicheModule(p: ProprietesFicheModule): ReactElement {
  const idTitre = useId();
  const idNom = useId();
  const ref = useRef<HTMLDivElement>(null);
  const { porte, fermeId, nouvelId } = p;
  const [etat, setEtat] = useState<{ readonly ferme: FermePourRegrouper } | { readonly echec: string } | null>(null);
  const [choisies, setChoisies] = useState<readonly string[]>([]);
  const [nom, setNom] = useState('');
  // T127 : le lot s'écrit (plusieurs secondes sur une grande ferme) : la fiche reste, le dit, et ne se touche plus.
  const [enCours, setEnCours] = useState(false);
  // Les identifiants du module, tirés une fois à l'ouverture de la fiche.
  const [ids] = useState(() => ({ batimentId: nouvelId(), zoneId: nouvelId() }));
  useEffect(() => {
    let vivant = true;
    lireFermePourRegrouper(porte, fermeId).then(
      (ferme) => {
        if (vivant) setEtat({ ferme });
      },
      () => {
        if (vivant) setEtat({ echec: 'La base du téléphone n’a pas pu être lue : réessayez, puis rechargez la page si cela persiste.' });
      },
    );
    return () => {
      vivant = false;
    };
  }, [porte, fermeId]);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input')?.focus();
  }, [etat]);

  const ferme = etat !== null && 'ferme' in etat ? etat.ferme : null;
  const calcul = useMemo(() => {
    if (ferme === null || choisies.length < 2) return null;
    // L'aperçu ne dépend pas du nom : sans nom, « Regrouper » reste seulement désactivé.
    const r = regrouperEnModule({ batiments: ferme.serres, zones: ferme.zones }, choisies, { nom: nom.trim() === '' ? 'Module' : nom.trim(), ...ids });
    if (!r.ok) return { refus: r.refus };
    const refus = refusDesZonesRetirees(ferme, r);
    return refus === null ? { module: r } : { refus };
  }, [ferme, choisies, nom, ids]);
  const refus = etat !== null && 'echec' in etat ? etat.echec : calcul !== null && 'refus' in calcul ? calcul.refus : null;
  const module = calcul !== null && 'module' in calcul ? calcul.module : null;
  const possible = ferme !== null && module !== null && refus === null && nom.trim() !== '' && !enCours;

  return (
    <div className="pl-voile-modale">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        data-testid="fiche-module"
        className="pl-modale"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !enCours) p.fermer();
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
        <h3 id={idTitre}>Regrouper en un module</h3>
        <label htmlFor={idNom}>Nom du module</label>
        <input
          id={idNom}
          data-testid="nom-module"
          type="text"
          className="pl-champ"
          maxLength={200}
          value={nom}
          onChange={(e) => {
            setNom(e.target.value);
          }}
        />
        {etat === null && <p role="status">Lecture du plan…</p>}
        {ferme !== null && (
          <fieldset className="pl-choix-serres">
            <legend>Serres à regrouper (alignées, même largeur de chapelle)</legend>
            {ferme.serres.length === 0 && <p className="pl-aide">Aucune serre à chapelles sur le plan : donnez d’abord leur grille aux serres, dans leur fiche.</p>}
            {ferme.serres.map((s) => (
              <label key={s.id} className="pl-choix-serre">
                <input
                  type="checkbox"
                  data-testid="choix-serre-module"
                  data-id={s.id}
                  checked={choisies.includes(s.id)}
                  onChange={(e) => {
                    const coche = e.target.checked;
                    setChoisies((c) => (coche ? [...c.filter((x) => x !== s.id), s.id] : c.filter((x) => x !== s.id)));
                  }}
                />
                {s.nom}
              </label>
            ))}
          </fieldset>
        )}
        {ferme !== null && choisies.length < 2 && <p className="pl-aide">Cochez au moins deux serres.</p>}
        {module !== null && refus === null && (
          <p role="status" data-testid="apercu-module" data-zones={module.zones.length} className="pl-resume-serre">
            {enCours ? 'Regroupement en cours…' : apercuDuModule(module, ferme ?? undefined)}
          </p>
        )}
        {refus !== null && (
          <p role="alert" data-testid="refus-module" className="pl-message pl-erreur">
            {refus}
          </p>
        )}
        <p className="pl-aide">Les zones gardent leurs planches et leur historique. « Annuler l’enregistrement » remet les serres d’avant.</p>
        <div className="pl-modale-actions">
          <button
            type="button"
            className="pl-bouton pl-principal"
            disabled={!possible}
            onClick={() => {
              if (!possible) return;
              const lot = changementsDuModule(ferme, { ...module, batiment: { ...module.batiment, nom: nom.trim() }, zoneModule: { ...module.zoneModule, nom: nom.trim() } }, new Date().toISOString());
              setEnCours(true);
              // Un refus de la porte se lit dans l'éditeur.
              void p.ecrire(lot).finally(p.fermer);
            }}
          >
            Regrouper
          </button>
          <button type="button" className="pl-bouton" disabled={enCours} onClick={p.fermer}>
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
