/**
 * Les réglages de l'élément choisi (T28b : position, orientation, mesures, zone abritée), dans le morceau de la zone, chargé avec l'éditeur.
 * T111 : sortis du morceau de l'éditeur, au plafond de son budget (budget.json), pour y faire la place des arbres et des surfaces.
 */
import { useId, type ReactElement } from 'react';
import type { ProprietesChamp } from './composants.tsx';
import type { Batiment, Zone } from './donnees.ts';
import type { RectanglePlace } from './gestes.ts';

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

/** Cap ramené dans [0, 360[. */
const cap = (o: number): number => (((o % 360) + 360) % 360) % 360;

export function ChampsElement({ outils: { Champ }, minimum, element, batiment, lecture, zones, surRectangle, surBatiment, surZone }: ProprietesChamps): ReactElement {
  const idZone = useId();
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
          {(batiment.type === 'serre_tunnel' || batiment.type === 'serre_chapelle') && (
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
