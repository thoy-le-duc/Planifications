/**
 * Les réglages de l'élément choisi (T28b : position, orientation, mesures, zone abritée), dans le morceau de la zone, chargé avec l’éditeur,
 * et les poignées de l'élément choisi.
 * T111 : sortis du morceau de l'éditeur, au plafond de son budget (budget.json), pour y faire la place des arbres et des surfaces.
 */
import { useId, type ReactElement } from 'react';
import type { Couverture } from '@planif/core/placement';
import type { ProprietesChamp } from './composants.tsx';
import type { Batiment, Zone } from './donnees.ts';
import type { Cote, RectanglePlace } from './gestes.ts';
import type { Point } from './tuiles.ts';

/** Écart (px) entre le bout avant d'un élément et sa poignée de rotation. */
const DECALAGE_POIGNEE_PX = 28;

/** Poignées d'un rectangle, en pixels de l'écran : rotation (au-delà du bout avant) et quatre côtés. */
export function positionsPoignees(versEcran: (p: Point) => Point, mpp: number, r: RectanglePlace, decalageCote: number): { rotation: Point; cotes: readonly { cote: Cote; p: Point }[] } {
  const c = versEcran(r.centre);
  const t = (r.orientationDeg * Math.PI) / 180;
  const avant = { x: Math.sin(t), y: -Math.cos(t) };
  const droite = { x: Math.cos(t), y: Math.sin(t) };
  const demiL = r.longueurM / mpp / 2;
  const demiW = r.largeurM / mpp / 2;
  const sur = (axe: Point, d: number): Point => ({ x: c.x + axe.x * d, y: c.y + axe.y * d });
  // Au doigt, les poignées de côté sont décalées vers l'extérieur : leur zone à toucher (44 px) ne couvre pas le milieu d'un bâtiment étroit.
  const dehors = (axe: Point, signe: 1 | -1, demi: number): Point => sur(axe, signe * (demi + decalageCote));
  return {
    rotation: sur(avant, demiL + DECALAGE_POIGNEE_PX),
    cotes: [
      { cote: 'avant', p: dehors(avant, 1, demiL) },
      { cote: 'arriere', p: dehors(avant, -1, demiL) },
      { cote: 'droite', p: dehors(droite, 1, demiW) },
      { cote: 'gauche', p: dehors(droite, -1, demiW) },
    ],
  };
}

export interface ProprietesChamps {
  readonly outils: { readonly Champ: (p: ProprietesChamp) => ReactElement };
  /** Dimension minimale (m) d'un bâtiment. */
  readonly minimum: number;
  readonly element: { readonly sorte: string; readonly libelle: string; readonly rect: RectanglePlace };
  readonly batiment: Batiment | undefined;
  readonly lecture: boolean;
  readonly zones: readonly Zone[];
  readonly surRectangle: (r: RectanglePlace) => void;
  readonly surBatiment: (patch: Partial<Batiment>) => void;
  readonly surZone: (zoneId: string) => void;
}

/** T128 : les couvertures, dans l'ordre de la liste, en mots simples ; une serre ou un autre bâtiment. */
const COUVERTURES: { readonly serre: readonly (readonly [Couverture, string])[]; readonly autre: readonly (readonly [Couverture, string])[] } = {
  serre: [['bache', 'Bâche'], ['verre', 'Verre'], ['verre_solaire', 'Verre et panneaux solaires']],
  autre: [['tuile', 'Tuiles'], ['tole_rouge', 'Tôle rouge'], ['tole_grise', 'Tôle grise'], ['solaire', 'Panneaux solaires']],
};

/** Cap ramené dans [0, 360[. */
const cap = (o: number): number => (((o % 360) + 360) % 360) % 360;

export function ChampsElement({ outils: { Champ }, minimum, element, batiment, lecture, zones, surRectangle, surBatiment, surZone }: ProprietesChamps): ReactElement {
  const idZone = useId();
  const idCouverture = useId();
  const serre = batiment?.type === 'serre_tunnel' || batiment?.type === 'serre_chapelle';
  const couvertures = COUVERTURES[serre ? 'serre' : 'autre'];
  const r = element.rect;
  const planche = element.sorte === 'planche';
  return (
    <>
      <h3>{element.libelle.split(',')[0]}</h3>
      <Champ etiquette="x (m)" valeur={r.centre.x} desactive={lecture} surChange={(x) => { surRectangle({ ...r, centre: { x, y: r.centre.y } }); }} />
      <Champ etiquette="y (m)" valeur={r.centre.y} desactive={lecture} surChange={(y) => { surRectangle({ ...r, centre: { x: r.centre.x, y } }); }} />
      <Champ etiquette="Orientation (°)" valeur={r.orientationDeg} desactive={lecture} surChange={(o) => { surRectangle({ ...r, orientationDeg: cap(o) }); }} />
      <Champ etiquette="Longueur (m)" valeur={r.longueurM} desactive={lecture || planche} minimum={minimum} surChange={(longueurM) => { surRectangle({ ...r, longueurM }); }} />
      <Champ etiquette="Largeur (m)" valeur={r.largeurM} desactive={lecture || planche} minimum={minimum} surChange={(largeurM) => { surRectangle({ ...r, largeurM }); }} />
      {batiment !== undefined && (
        <>
          <Champ etiquette="Hauteur (m)" valeur={batiment.hauteurM} desactive={lecture} surChange={(hauteurM) => { surBatiment({ hauteurM }); }} />
          <div className="pl-champ">
            <label htmlFor={idCouverture}>Couverture</label>
            <select
              id={idCouverture}
              value={batiment.couverture ?? ''}
              disabled={lecture}
              onChange={(e) => {
                surBatiment({ couverture: couvertures.find(([v]) => v === e.target.value)?.[0] ?? null });
              }}
            >
              <option value="">Comme aujourd’hui</option>
              {couvertures.map(([v, libelle]) => (
                <option key={v} value={v}>
                  {libelle}
                </option>
              ))}
            </select>
          </div>
          {serre && (
          <div className="pl-champ">
            <label htmlFor={idZone}>Zone abritée</label>
            <select
              id={idZone}
              value={batiment.zoneId ?? ''}
              disabled={lecture}
              onChange={(e) => {
                surZone(e.target.value);
              }}
            >
              <option value="">Aucune</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.nom}
                </option>
              ))}
            </select>
          </div>
          )}
        </>
      )}
    </>
  );
}
