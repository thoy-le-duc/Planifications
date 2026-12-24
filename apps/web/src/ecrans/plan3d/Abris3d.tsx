/**
 * Vue 3D (T58, règle 3) — les serres et tunnels sur le jumeau : un repère par abri (petit bouton
 * HTML posé sur la toile, replacé à chaque image par la vue avec `placerPastilles`), qui dit s'il
 * est ouvert et porte la pastille du chauffage et du voile ; un tap ouvre sa fiche, où chaque
 * équipement se change en un tap (mêmes boutons, mêmes événements et même « Annuler » que le
 * panneau d'Aujourd'hui) ; le filtre « Serres » montre en couleur vive tout ce qui est ouvert.
 * La vue reçoit, par `surEtat`, de quoi dessiner les ouvrants relevés et la porte ouverte
 * (`poser`) et colorer le filtre (`colorer`). Chargé à la demande par la vue, par le relais
 * ./abris-differees.ts, à part du morceau 3D (ni three, ni fiber ici). Contrat :
 * ./test/contrat-abris.ts.
 *
 * Lecture seule de la base, sauf le tap d'un équipement (un événement `etat_abri`, hors ligne).
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { comparerAbris, etatsDesZones } from '@planif/core/abris';
import type { PorteDonnees } from '@planif/sync';
import { BoutonEquipement, jourDuTelephone, StatutEtat, useAbris, useChangerEtat } from '../aujourdhui/serres-commun.tsx';
import { COULEURS_SERRES_3D } from '../../ui/jetons.ts';
import { colorerSerres, etatsBatiments, poserOuvertures, type EtatBatiment } from './abris.ts';
import { useFicheUnique, voirZoneDePres } from './fiche-unique.ts';
import type { BatimentScene, Scene, SceneFiltree } from './scene.ts';
import '../aujourdhui/serres.css';
import './abris3d.css';

export interface EtatAbris3d {
  /** Points des repères, dans l'ordre des boutons de la couche (pour `placerPastilles`). */
  readonly reperes: readonly { readonly pastille: { readonly x: number; readonly z: number } }[];
  readonly etats: ReadonlyMap<string, EtatBatiment>;
  /** Filtre « Serres » actif. */
  readonly filtre: boolean;
  /** Pose les ouvertures des abris sur la scène (ouvrants relevés, porte ouverte). */
  readonly poser: (scene: Scene) => Scene;
  /** Filtre « Serres » sur la scène filtrée ; filtre éteint : la scène reçue elle-même. */
  readonly colorer: (filtree: SceneFiltree) => SceneFiltree;
}

export interface ProprietesAbris3d {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly batiments: readonly BatimentScene[];
  readonly couche: RefObject<HTMLDivElement | null>;
  readonly surEtat: (etat: EtatAbris3d) => void;
  /** T117 : calque « Noms » (les noms de serres sont posés sur la toile). Défaut : vrai. */
  readonly afficherNoms?: boolean;
  /** T117 : calque « Arrosage et chauffage » (pastilles du chauffage et du voile, filtre « Serres »). Défaut : vrai. */
  readonly afficherEtat?: boolean;
  /** T117 : où ranger le filtre « Serres » (la liste « Afficher ») ; absent : à sa place d'avant, en bas de la scène. */
  readonly emplacementFiltre?: HTMLElement | null;
  readonly aujourdhui?: () => string;
  readonly maintenant?: () => Date;
}

/** T113 : l'étiquette d'une serre flotte à cette hauteur au-dessus de son toit (m). */
const HAUTEUR_AU_DESSUS_TOIT_M = 0.3;
const horloge = (): Date => new Date();
/** Au-delà de ce déplacement (px), un appui sur un nom est un geste de caméra et non un tap. */
const SEUIL_GESTE_PX = 4;
const AUCUN: readonly never[] = [];

const STYLE_OUVERT = { background: COULEURS_SERRES_3D.ouverte, color: COULEURS_SERRES_3D.texte, minHeight: 44, minWidth: 44 } as const;
const STYLE_FERME = { background: COULEURS_SERRES_3D.fermee, color: COULEURS_SERRES_3D.texte, minHeight: 44, minWidth: 44 } as const;

export function Abris3d({ porte, fermeId, batiments, couche, surEtat, afficherNoms = true, afficherEtat = true, emplacementFiltre, aujourdhui = jourDuTelephone, maintenant = horloge }: ProprietesAbris3d): ReactElement {
  const { zones, evenements } = useAbris(porte, fermeId);
  const { enregistre, occupe, erreur, changer, annuler } = useChangerEtat(porte, aujourdhui);
  const [filtreVoulu, setFiltre] = useState(false);
  // T117 : le filtre « Serres » est celui du calque « Arrosage et chauffage » : calque éteint, filtre éteint.
  const filtre = afficherEtat && filtreVoulu;
  const [choisiVoulu, setChoisi] = useState<string | null>(null);
  // T117 : sans le calque « Noms », aucun nom sur la toile (et pas de fiche ouverte sur un nom disparu).
  const choisi = afficherNoms ? choisiVoulu : null;
  // T117 (règle 3) : un doigt qui glisse depuis un nom fait tourner la vue (comme pour les vannes), seul un tap ouvre la fiche.
  const geste = useRef<{ readonly id: number; readonly x: number; readonly y: number } | null>(null);
  const gesteNom = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      geste.current = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const g = geste.current;
      if (g?.id !== e.pointerId || Math.hypot(e.clientX - g.x, e.clientY - g.y) <= SEUIL_GESTE_PX) return;
      geste.current = null;
      // Un pincement est en cours (deux doigts) : la caméra le suit déjà, on n'y ajoute pas de rotation.
      if (couche.current?.parentElement?.dataset.geste === 'oui') return;
      const toile = couche.current?.parentElement?.querySelector('canvas');
      if (toile === null || toile === undefined) return;
      const commun = { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true, button: 0, buttons: e.buttons, bubbles: true, cancelable: true };
      toile.dispatchEvent(new window.PointerEvent('pointerdown', { ...commun, clientX: g.x, clientY: g.y }));
      toile.dispatchEvent(new window.PointerEvent('pointermove', { ...commun, clientX: e.clientX, clientY: e.clientY }));
    },
    onPointerUp: () => {
      geste.current = null;
    },
    onPointerCancel: () => {
      geste.current = null;
    },
  };

  // L'instant est relu à chaque changement du journal : un tap écrit maintenant est déjà passé.
  const { instant, etats } = useMemo(() => {
    const i = maintenant().toISOString();
    return { instant: i, etats: etatsBatiments(batiments, zones ?? [], evenements ?? [], i) };
  }, [batiments, zones, evenements, maintenant]);
  /** Repères dans l'ordre des noms de zone (ordre naturel), puis du bâtiment. */
  const reperes = useMemo(
    () =>
      batiments
        .flatMap((b) => {
          const e = etats.get(b.id);
          return e === undefined ? [] : [{ b, e }];
        })
        .sort((a, c) => comparerAbris({ nom: a.e.nom, id: a.e.zoneId }, { nom: c.e.nom, id: c.e.zoneId }) || (a.b.id < c.b.id ? -1 : a.b.id > c.b.id ? 1 : 0)),
    [batiments, etats],
  );

  useEffect(() => {
    surEtat({
      reperes: afficherNoms ? reperes.map(({ b }) => ({ pastille: { x: b.x, z: b.z, hauteur: b.hauteur + HAUTEUR_AU_DESSUS_TOIT_M } })) : AUCUN,
      etats,
      filtre,
      poser: (scene) => poserOuvertures(scene, etats),
      colorer: (f) => colorerSerres(f, etats, filtre),
    });
  }, [surEtat, reperes, etats, filtre, afficherNoms]);

  const repereChoisi = choisi === null ? undefined : reperes.find(({ b }) => b.id === choisi);
  // T119 : une seule fiche à la fois dans la 3D.
  useFicheUnique('abri', repereChoisi !== undefined, () => {
    setChoisi(null);
  });
  const zoneChoisie = repereChoisi === undefined ? undefined : zones?.find((z) => z.id === repereChoisi.e.zoneId);
  const equipements = useMemo(
    () => (zoneChoisie === undefined || evenements === null ? [] : (etatsDesZones(evenements, [zoneChoisie], instant).get(zoneChoisie.id) ?? [])),
    [zoneChoisie, evenements, instant],
  );

  const legende = filtre ? (
    <ul data-testid="legende-serres-3d" role="list" aria-label="État des serres" className="plan3d-legende-serres">
      <li>
        <i aria-hidden="true" style={{ background: COULEURS_SERRES_3D.ouverte }} />
        Ouverte
      </li>
      <li>
        <i aria-hidden="true" style={{ background: COULEURS_SERRES_3D.fermee }} />
        Fermée
      </li>
    </ul>
  ) : null;
  const boutonFiltre = (
    <button
      type="button"
      data-testid="filtre-serres-3d"
      aria-pressed={filtre}
      className="plan3d-bouton"
      onClick={() => {
        setFiltre((f) => !f);
      }}
    >
      Serres
    </button>
  );

  return (
    <>
      <div ref={couche} data-testid="abris-3d" data-sans-chevauchement="oui" data-evite-pastilles="oui" className="plan3d-abris">
        {(afficherNoms ? reperes : AUCUN).map(({ b, e }) => (
          <button
            key={b.id}
            type="button"
            data-testid="repere-abri-3d"
            data-batiment={b.id}
            data-zone={e.zoneId}
            data-ouvert={e.ouvert ? 'oui' : 'non'}
            data-ouverts={e.ouverts.join(',')}
            data-chauffage={e.ouvertures.chauffage ? 'oui' : 'non'}
            data-voile={e.ouvertures.voile ? 'oui' : 'non'}
            aria-label={`${e.nom} : ${e.ouvert ? 'ouverte' : 'fermée'}`}
            aria-expanded={choisi === b.id}
            className={choisi === b.id ? 'plan3d-repere-abri plan3d-repere-abri-choisi' : 'plan3d-repere-abri'}
            style={e.ouvert ? STYLE_OUVERT : STYLE_FERME}
            onClick={() => {
              setChoisi((c) => (c === b.id ? null : b.id));
            }}
            {...gesteNom}
          >
            {e.nom}
            {afficherEtat && e.ouvertures.chauffage && <i aria-hidden="true" className="plan3d-pastille-chauffage" style={{ background: COULEURS_SERRES_3D.chauffage }} />}
            {afficherEtat && e.ouvertures.voile && <i aria-hidden="true" className="plan3d-pastille-voile" style={{ background: COULEURS_SERRES_3D.voile }} />}
          </button>
        ))}
      </div>
      {afficherEtat &&
        (emplacementFiltre === undefined ? (
          <div className="plan3d-abris-outils">
            {boutonFiltre}
            {legende}
          </div>
        ) : (
          <>
            {emplacementFiltre !== null && createPortal(boutonFiltre, emplacementFiltre)}
            {legende !== null && <div className="plan3d-abris-outils">{legende}</div>}
          </>
        ))}
      {repereChoisi !== undefined && zoneChoisie !== undefined && (
        <div role="dialog" aria-label={zoneChoisie.nom} data-testid="fiche-abri-3d" className="plan3d-fiche-abri">
          <h3 className="serres-nom">{zoneChoisie.nom}</h3>
          <div className="serres-equipements">
            {equipements.map(({ equipement, etat }) => (
              <BoutonEquipement key={equipement} zone={zoneChoisie} equipement={equipement} etat={etat} occupe={occupe} surTap={(z, eq, et) => void changer(z, eq, et)} />
            ))}
          </div>
          <button
            type="button"
            data-testid="voir-de-pres"
            className="plan3d-bouton"
            onClick={() => {
              setChoisi(null);
              voirZoneDePres(zoneChoisie.id);
            }}
          >
            Voir de près
          </button>
          <button
            type="button"
            className="plan3d-bouton"
            onClick={() => {
              setChoisi(null);
            }}
          >
            Fermer
          </button>
        </div>
      )}
      <div className="plan3d-abris-statut">
        <StatutEtat enregistre={enregistre} erreur={erreur} occupe={occupe} surAnnuler={() => void annuler()} />
      </div>
    </>
  );
}

export default Abris3d;
