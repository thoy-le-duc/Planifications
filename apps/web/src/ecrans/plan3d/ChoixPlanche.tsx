/**
 * T119 — toucher une planche dans la 3D : le choix, la surbrillance, la fiche, et le glissement de
 * caméra qui dégage la planche de dessous la fiche. Un morceau à part (./planche-differee.ts),
 * chargé après la première image : le morceau 3D n'en garde que le branchement.
 *
 * La surbrillance (voile et liseré jaunes, par-dessus la bâche et les arbres) est rendue à la vue
 * (`surSurbrillance`), seulement tant qu'une planche est choisie ; rien ne s'anime : aucune image
 * quand rien ne change. Aucun import de three à l'exécution (il découperait le morceau 3D en deux,
 * plus lourd) : la forme des planches est donnée par la vue.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BufferGeometry, Camera } from 'three';
import type { PorteDonnees } from '@planif/sync';
import type { Plan } from '../plan/calculs.ts';
import { mondeDe, plancheVisee, planchesEnVue, type Monde } from './allee.ts';
import { useAPied, type Marcheur, type PiloteVue } from './APied.tsx';
import { plancheAuDoigt, type VolumeTouchable } from './choix-planche.ts';
import { surbrillance } from './surbrillance.tsx';
import { FichePlanche, type DemandePlantation, type ProprietesFichePlanche, type StadeAffiche } from './FichePlanche.tsx';
import { useFicheUnique, useVoirDePres } from './fiche-unique.ts';
import type { BoiteZone } from './pointage.ts';
import type { Scene, VolumeFiltre } from './scene.ts';
import type { Point3 } from './cadrage.ts';

/** Un tap franc sur la toile (point en pixels de la toile), avec la caméra et le cadre affichés quand le doigt s'est posé (T122b), et la boîte
 *  que son rayon touche ; vrai : pris ici, pas de vol. */
export type Toucher = (tap: { readonly x: number; readonly y: number; readonly camera: Camera; readonly cadre: { readonly width: number; readonly height: number } }, touchee: BoiteZone | null) => boolean;

export interface ProprietesChoixPlanche {
  readonly porte: PorteDonnees;
  readonly plan: Plan;
  readonly semaine: number;
  readonly volumes: readonly VolumeFiltre[];
  readonly plants: readonly ((StadeAffiche & { readonly surelevationM: number; readonly hauteurM: number; readonly structureM: number }) | null)[] | null;
  /** T122c : ce qui arrête un marcheur (bâtiments, arbres). */
  readonly decor: Pick<Scene, 'batiments' | 'arbres'>;
  /** La caméra de la dernière image. */
  readonly cameraRef: RefObject<Camera | null>;
  readonly toileRef: RefObject<HTMLCanvasElement | null>;
  readonly toucherRef: RefObject<Toucher | null>;
  readonly piloteRef: RefObject<PiloteVue | null>;
  readonly marcheRef: RefObject<Marcheur | null>;
  readonly fermeId?: string | undefined;
  /** T148 : pour « ses » travaux sur la planche. */
  readonly utilisateurId?: string | undefined;
  /** Donné au gérant qui peut écrire ; c'est aussi lui qui déclare une planche hors-sol (T152). */
  /** « Pérenne » est réservé au gérant. */
  readonly gerant?: boolean;
  readonly surPlanter?: ((d: DemandePlantation) => void) | undefined;
  readonly surDicter?: ((emplacementId: string) => void) | undefined;
  /** T157 : « Arraché ? » depuis la fiche. */
  readonly surArracher?: ProprietesFichePlanche['surArracher'];
  /** T105 : planche choisie dès l'ouverture (« Voir dans la 3D » après une dictée). */
  readonly depart?: string | null | undefined;
  /** La butte des planches (une nouvelle géométrie à chaque appel). */
  readonly forme: () => BufferGeometry;
  readonly surSurbrillance: (dessin: ReactNode) => void;
}

/** T148 : ce qu'il y a à faire sur la planche, chargé à la première planche touchée. */
const TravailPlanche = lazy(() => import('./TravailPlanche.tsx').then((m) => ({ default: m.TravailPlanche })));

/** T152 : « Fraises hors-sol ? Le déclarer », chargé à la demande. */
const DeclarerHorsSol = lazy(() => import('../hors-sol/index.ts'));

/** La planche telle qu'on la voit : à plat si elle est vide, surélevée pour une gouttière hors-sol. */
const vue = (v: VolumeFiltre, surelevation: number): VolumeTouchable => ({ id: v.id, x: v.x, z: v.z, longueur: v.longueur, largeur: v.largeur, angle: v.angle, hauteur: v.hauteurRendue + surelevation });

/** La fiche occupe au plus le bas de la scène : une planche dessinée sous cette part de la hauteur remonte… */
const PART_LIMITE = 0.36;
/** … jusqu'à cette part. */
const PART_VISEE = 0.28;

/**
 * De combien glisser la caméra (à plat, sans la tourner) pour que le point ne soit pas sous la
 * fiche ; `null` s'il est déjà au-dessus.
 */
function degagement(camera: Camera, point: Point3): { readonly x: number; readonly z: number } | null {
  camera.updateMatrixWorld();
  const p = camera.position.clone().set(point.x, point.y, point.z).project(camera);
  if (p.y > 1 - 2 * PART_LIMITE) return null;
  // Le point du même plan horizontal que l'on voit aujourd'hui là où la planche doit venir.
  const rayon = camera.position.clone().set(p.x, 1 - 2 * PART_VISEE, 0.5).unproject(camera).sub(camera.position);
  const t = (point.y - camera.position.y) / rayon.y;
  return t > 0 ? { x: point.x - (camera.position.x + rayon.x * t), z: point.z - (camera.position.z + rayon.z * t) } : null;
}

export function ChoixPlanche({ porte, plan, semaine, volumes, plants, decor, cameraRef, toileRef, toucherRef, piloteRef, marcheRef, fermeId, utilisateurId, gerant = true, surPlanter, surArracher, surDicter, depart = null, forme, surSurbrillance }: ProprietesChoixPlanche) {
  const [choisie, setChoisie] = useState<string | null>(depart);
  const rang = choisie === null ? -1 : volumes.findIndex((v) => v.id === choisie);
  const volume = volumes[rang] ?? null;
  const montre = volume === null ? null : vue(volume, plants?.[rang]?.surelevationM ?? 0);
  /** Le bouton de la liste qui a ouvert la fiche (clavier) : le focus y revient à la fermeture. */
  const [origine, setOrigine] = useState<HTMLElement | null>(null);
  const depuisListe = useRef(depart !== null);
  // T105 : « Voir dans la 3D » : la caméra vient sur la planche, comme depuis la liste.
  // T142 : la 3D peut s'ouvrir sur le début du plan ; la caméra attend que la planche y soit (jamais, si elle n'est pas placée).
  const departEnScene = depart !== null && volumes.some((v) => v.id === depart);
  useEffect(() => {
    if (departEnScene) piloteRef.current?.({ sorte: 'planche', id: depart });
  }, [depart, departEnScene, piloteRef]);
  // T143 : la planche demandée n'est pas dessinée (pas placée, T91) : sa fiche s'ouvre quand même, au lieu d'une vue muette.
  const affichee = volume?.id ?? (choisie !== null && choisie === depart ? choisie : null);
  useFicheUnique('planche', affichee !== null, () => {
    setChoisie(null);
  });

  // T122c : à hauteur d'homme, dans l'allée.
  const { batiments, arbres } = decor;
  // Calculé au premier besoin : le déroulé de la saison, vu d'en haut, ne le paie pas à chaque semaine.
  const lireMonde = useMemo(() => {
    let monde: Monde | null = null;
    return () =>
      (monde ??= mondeDe({
        planches: volumes.map((v, i) => {
          const p = plants?.[i];
          return { ...v, haut: v.hauteurRendue + (p === undefined || p === null ? 0 : p.surelevationM + Math.max(p.hauteurM, p.structureM)) };
        }),
        batiments,
        arbres,
      }));
  }, [volumes, plants, batiments, arbres]);
  const aPied = useAPied({
    get monde() {
      return lireMonde();
    },
    toileRef, piloteRef, marcheRef, surTap: (e) => {
      const camera = cameraRef.current;
      const cadre = toileRef.current?.getBoundingClientRect();
      if (camera !== null && cadre !== undefined) toucherRef.current?.({ x: e.clientX - cadre.left, y: e.clientY - cadre.top, camera, cadre }, null);
    } });
  const voirDePres = (sorte: 'planche' | 'zone', id: string): void => {
    setChoisie(null);
    aPied.entrer({ sorte, id });
  };
  useVoirDePres((zoneId) => {
    voirDePres('zone', zoneId);
  });

  // La liste des planches (l'alternative à la toile) ouvre la même fiche, et la caméra vient sur la planche.
  useEffect(() => {
    const surClic = (e: MouseEvent) => {
      const bouton = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-testid="element-liste-3d"] button') : null;
      const id = bouton?.parentElement?.dataset.id;
      if (bouton === null || id === undefined) return;
      depuisListe.current = true;
      setOrigine(bouton);
      setChoisie(id);
      piloteRef.current?.({ sorte: 'planche', id });
    };
    document.addEventListener('click', surClic);
    return () => {
      document.removeEventListener('click', surClic);
    };
  }, [piloteRef]);

  useLayoutEffect(() => {
    toucherRef.current = ({ x, y, camera, cadre }, touchee) => {
      // Un bâtiment qui n'abrite rien (magasin, hangar) cache ce qui est derrière lui ; une serre, non.
      const opaque = touchee !== null && touchee.zoneId === '' && touchee.batimentId !== undefined;
      const point = camera.position.clone();
      // Au sol, le feuillage répond pour sa planche ; et ce qu'un bâtiment cache ne se touche pas.
      const auSol = marcheRef.current !== null;
      const enVue = auSol ? planchesEnVue(lireMonde(), camera.position) : null;
      const vers = point.clone().set((x / cadre.width) * 2 - 1, 1 - (y / cadre.height) * 2, 0.5).unproject(camera).sub(camera.position);
      const id = opaque
        ? null
        : (auSol ? plancheVisee(lireMonde(), camera.position, vers) : null) ??
          plancheAuDoigt(
            { x, y },
            volumes.flatMap((v, i) => (enVue === null || enVue.has(v.id) ? [vue(v, plants?.[i]?.surelevationM ?? 0)] : [])),
            (px, py, pz) => {
              point.set(px, py, pz).project(camera);
              // Devant le plan proche seulement : le pointage coupe ce qui passe derrière la caméra.
              return point.z >= -1 && point.z < 1 ? { x: ((point.x + 1) / 2) * cadre.width, y: ((1 - point.y) / 2) * cadre.height } : null;
            },
          );
      depuisListe.current = false;
      setOrigine(null);
      setChoisie(id);
      // Fiche ouverte, un tap à côté la ferme, sans vol.
      return id !== null || choisie !== null;
    };
    return () => {
      toucherRef.current = null;
    };
  });

  const { x, z, longueur, largeur, angle, hauteur } = montre ?? { x: 0, z: 0, longueur: 0, largeur: 0, angle: 0, hauteur: 0 };
  const id = montre?.id ?? null;
  useEffect(() => {
    const toile = toileRef.current;
    if (toile !== null) toile.dataset.plancheChoisie = id ?? '';
    if (id === null) return undefined;
    const butte = forme();
    surSurbrillance(surbrillance(butte, { id, x, z, longueur, largeur, angle, hauteur }));
    return () => {
      surSurbrillance(null);
      butte.dispose();
    };
  }, [id, x, z, longueur, largeur, angle, hauteur, toileRef, forme, surSurbrillance]);

  // Au choix seulement : ni la semaine, ni une plantation ne déplacent la caméra (la vue reste où elle est).
  useEffect(() => {
    const camera = cameraRef.current;
    // T122c : au sol, la caméra ne bouge pas toute seule.
    if (camera === null || montre === null || depuisListe.current || marcheRef.current !== null) return;
    const d = degagement(camera, { x: montre.x, y: montre.hauteur, z: montre.z });
    if (d === null) return;
    const glisse = (p: Point3): Point3 => ({ x: p.x + d.x, y: p.y, z: p.z + d.z });
    piloteRef.current?.((depart) => ({ position: glisse(depart.position), cible: glisse(depart.cible) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choisie]);

  // T152 : à part de la fiche ; le bandeau « Annuler » lui survit.
  const [horsSol, setHorsSol] = useState<{ readonly plancheId: string; readonly numero: number } | null>(null);
  const declarerHorsSol = (plancheId: string): void => {
    setHorsSol((h) => ({ plancheId, numero: (h?.numero ?? 0) + 1 }));
  };

  // T148 : gardé une fois chargé, fiche fermée comprise : « Annuler » reste au-dessus de la 3D.
  const [travaille, setTravaille] = useState(false);
  if (affichee !== null && !travaille) setTravaille(true);
  const [hoteTravail, setHoteTravail] = useState<HTMLElement | null>(null);
  const [nommees, setNommees] = useState<readonly string[]>([]);
  const fermerFiche = (): void => {
    setChoisie(null);
    origine?.focus();
  };

  const code = affichee === null ? null : plan.lignes.find((l) => l.sorte === 'emplacement' && l.id === affichee);
  return (
    <>
      <p role="status" className="plan3d-annonce-fiche">
        {code?.sorte === 'emplacement' ? `Fiche de la planche ${code.code} ouverte` : ''}
      </p>
      {aPied.commandes}
      {affichee !== null && (
        <FichePlanche
          porte={porte}
          plan={plan}
          plancheId={affichee}
          semaine={semaine}
          occupationId={volume?.occupationId ?? null}
          stade={plants?.[rang]}
          surPlanter={surPlanter}
          surVoirDePres={
            volume === null
              ? undefined
              : () => {
                  voirDePres('planche', volume.id);
                }
          }
          surDicter={surDicter}
          surArracher={surArracher}
          surDeclarerHorsSol={surPlanter === undefined || fermeId === undefined ? undefined : declarerHorsSol}
          prendreFocus={origine !== null}
          surFermer={fermerFiche}
          hoteTravail={setHoteTravail}
          nommees={plan.semaineCourante === semaine ? nommees : undefined}
          gerant={gerant}
        />
      )}
      {travaille && fermeId !== undefined && (
        <Suspense fallback={null}>
          <TravailPlanche
            porte={porte}
            fermeId={fermeId}
            utilisateurId={utilisateurId}
            plancheId={affichee}
            hote={hoteTravail}
            surFermer={fermerFiche}
            horsSemaine={plan.semaineCourante !== semaine}
            surNommees={setNommees}
            surAller={(id) => {
              depuisListe.current = true;
              setOrigine(null);
              setChoisie(id);
              piloteRef.current?.({ sorte: 'planche', id });
            }}
          />
        </Suspense>
      )}
      {horsSol !== null && fermeId !== undefined && (
        <Suspense fallback={null}>
          <DeclarerHorsSol
            key={horsSol.numero}
            porte={porte}
            fermeId={fermeId}
            plancheId={horsSol.plancheId}
            surFermer={() => {
              setHorsSol(null);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
