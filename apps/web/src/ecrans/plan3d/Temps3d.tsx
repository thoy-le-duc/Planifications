/**
 * T120 — aller dans le temps sans quitter la 3D : « ‹ avril 2027 · S15 › » (un tap ouvre les
 * mois), et « À prévoir ». Passé la dernière semaine, la saison suivante s'ouvre ; absente,
 * l'appli le dit et propose de la créer. Les planches de ce qui est à prévoir sont marquées dans
 * la scène tant que le panneau est ouvert. Morceau à part, chargé après la première image.
 */
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BufferGeometry } from 'three';
import type { PorteDonnees } from '@planif/sync';
import type { Plan, SaisonPlan } from '../plan/calculs.ts';
import type { AvisSansSaison } from '../plan/sans-saison.ts';
import { APrevoir, type ChoixAPrevoir } from './APrevoir3d.tsx';
import { lireAPrevoir, type AffichageAPrevoir } from './a-prevoir-donnees.ts';
import { annoncerFiche } from './fiche-unique.ts';
import { meilleureVueDeFerme, type Point3, type Pose } from './cadrage.ts';
import type { VolumeFiltre } from './scene.ts';
import { surbrillance } from './surbrillance.tsx';
import { allerAuMois, indexDuLundi, libelleMois, libelleTemps, moisDeSemaine, moisDesSaisons, semaineVoisine } from './temps.ts';
import './temps3d.css';

export interface ProprietesTemps3d {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly plan: Plan;
  /** Indice de la semaine affichée. */
  readonly semaine: number;
  readonly surSemaine: (n: number) => void;
  readonly saisons: readonly SaisonPlan[];
  readonly surVoirSaison: (saisonId: string) => void;
  readonly surCreerSaison?: (() => void) | undefined;
  readonly avis?: AvisSansSaison | undefined;
  readonly volumes: readonly VolumeFiltre[];
  readonly champDegres: number;
  readonly toileRef: RefObject<HTMLCanvasElement | null>;
  readonly piloteRef: RefObject<((glissement: (depart: Pose) => Pose) => void) | null>;
  /** La butte des planches (une nouvelle géométrie à chaque appel). */
  readonly forme: () => BufferGeometry;
  readonly surMarquage: (dessin: ReactNode) => void;
}

/** Hauteur (px) prise en haut de la scène : « ‹ Plan » et « Afficher » au téléphone, la ligne du temps sur ordinateur. */
const HAUT_TELEPHONE_PX = 60;
const HAUT_ORDINATEUR_PX = 120;

/** Les quatre coins et le dessus d'une planche, pour la cadrer. */
function coins(v: VolumeFiltre): Point3[] {
  const cos = Math.cos(v.angle);
  const sin = Math.sin(v.angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const dx = ((sx ?? 0) * v.longueur) / 2;
    const dz = ((sz ?? 0) * v.largeur) / 2;
    return { x: v.x + dx * cos + dz * sin, y: v.hauteurRendue, z: v.z - dx * sin + dz * cos };
  });
}

export function Temps3d({ porte, fermeId, plan, semaine, surSemaine, saisons, surVoirSaison, surCreerSaison, avis, volumes, champDegres, toileRef, piloteRef, forme, surMarquage }: ProprietesTemps3d) {
  const [ouvert, setOuvert] = useState<'rien' | 'mois' | 'prevoir'>('rien');
  // T190 : sans saison pour aujourd'hui, dit dès l'ouverture.
  const [absente, setAbsente] = useState<string | null>(avis?.texte ?? null);
  /** La semaine visée dans une autre saison, posée dès que son plan arrive. */
  const visee = useRef<{ readonly saisonId: string; readonly lundi: string } | null>(null);
  // Lire et dessiner une autre saison peut figer l'image (0,5 à 0,9 s sur la grande ferme, CPU ×4) : on le dit AVANT.
  const [attente, setAttente] = useState<string | null>(null);
  const lundis = plan.semaines.map((s) => s.lundi);
  const lundi = lundis[semaine] ?? '';
  const mois = lundi === '' ? '' : moisDeSemaine(lundi);

  // Avant la peinture : aucune image de la mauvaise semaine de la nouvelle saison.
  useLayoutEffect(() => {
    const v = visee.current;
    if (v?.saisonId !== plan.saison.id) return;
    visee.current = null;
    setAttente(null);
    surSemaine(indexDuLundi(plan.semaines.map((s) => s.lundi), v.lundi));
  }, [plan, surSemaine]);

  const aller = (cible: { readonly saisonId: string; readonly lundi: string }) => {
    setAbsente(null);
    if (cible.saisonId === plan.saison.id) surSemaine(indexDuLundi(lundis, cible.lundi));
    else {
      visee.current = cible;
      setAttente(saisons.find((s) => s.id === cible.saisonId)?.nom ?? '');
      // Deux images : l'attente est peinte avant que le travail commence.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        surVoirSaison(cible.saisonId);
      }));
    }
  };
  const voisine = (sens: 1 | -1) => {
    const v = semaineVoisine(saisons, plan.saison.id, lundis, semaine, sens);
    if (v.sorte === 'absente') setAbsente(`Aucune saison pour ${v.annee}.`);
    else aller(v);
  };

  const [lu, setLu] = useState<{ readonly mois: string; readonly donnees: AffichageAPrevoir } | null>(null);
  const prevoir = ouvert === 'prevoir';
  useEffect(() => {
    if (!prevoir || mois === '') return undefined;
    let actif = true;
    lireAPrevoir(porte, fermeId, mois).then(
      (donnees) => {
        if (actif) setLu({ mois, donnees });
      },
      (erreur: unknown) => {
        console.error('« À prévoir » illisible', erreur);
      },
    );
    return () => {
      actif = false;
    };
  }, [prevoir, porte, fermeId, mois, plan]);
  const donnees = lu !== null && lu.mois === mois ? lu.donnees : null;

  const [choix, setChoix] = useState<ChoixAPrevoir | null>(null);
  // Autre mois : le choix d'avant ne veut plus rien dire.
  const [moisDuChoix, setMoisDuChoix] = useState(mois);
  if (moisDuChoix !== mois) {
    setMoisDuChoix(mois);
    setChoix(null);
  }

  // Marques : tout ce qui est à prévoir (liseré) ; une culture ou une ligne choisie ressort seule (voile).
  const toutes = donnees === null ? [] : [...donnees.operations, ...donnees.perennes].flatMap((o) => o.planches.map((p) => p.id));
  const marquees = prevoir && donnees !== null ? [...new Set(choix?.planches ?? toutes)] : [];
  const cles = `${marquees.join(',')}|${choix === null ? '' : 'voile'}`;
  const volumesRef = useRef(volumes);
  useLayoutEffect(() => {
    volumesRef.current = volumes;
  }, [volumes]);
  useEffect(() => {
    const [liste = '', voile = ''] = cles.split('|');
    const ids = liste === '' ? [] : liste.split(',');
    const toile = toileRef.current;
    if (toile !== null) toile.dataset.planchesMarquees = String(ids.length);
    if (ids.length === 0) return undefined;
    const butte = forme();
    surMarquage(
      ids.map((id) => {
        const v = volumesRef.current.find((x) => x.id === id);
        return v === undefined ? null : <Fragment key={id}>{surbrillance(butte, { ...v, hauteur: v.hauteurRendue }, voile !== '')}</Fragment>;
      }),
    );
    return () => {
      surMarquage(null);
      butte.dispose();
    };
  }, [cles, volumes.length, plan, toileRef, forme, surMarquage]);

  const panneau = useRef<HTMLDivElement>(null);
  /** Vole pour montrer ces planches entre le haut de la scène et le panneau. */
  const cadrer = (planches: readonly string[]) => {
    const toile = toileRef.current;
    if (toile === null) return;
    const points = volumesRef.current.filter((v) => planches.includes(v.id)).flatMap(coins);
    if (points.length === 0) return;
    // T180 : la scène, pas la toile, qui peut avoir un changement de taille de retard (./Vue3d.tsx).
    const cadre = (toile.parentElement ?? toile).getBoundingClientRect();
    if (!(cadre.width > 0 && cadre.height > 0)) return;
    // Les planches tiennent entre la ligne du temps et le panneau. Panneau masqué (rectangle nul) : rien à éviter, et pas de vol.
    const boite = panneau.current?.querySelector('section')?.getBoundingClientRect();
    if (boite !== undefined && boite.height <= 0) return;
    const haut = window.matchMedia('(max-width: 1023px)').matches ? HAUT_TELEPHONE_PX : HAUT_ORDINATEUR_PX;
    const reserve = { haut: haut / cadre.height, bas: boite === undefined ? 0 : Math.max(0, cadre.bottom - boite.top) / cadre.height };
    piloteRef.current?.((depart) => {
      const azimut = Math.atan2(depart.position.x - depart.cible.x, depart.position.z - depart.cible.z);
      return meilleureVueDeFerme(points, champDegres, cadre.width / cadre.height, azimut, reserve)?.pose ?? depart;
    });
  };
  const choisir = (c: ChoixAPrevoir | null) => {
    setChoix(c);
    if (c !== null) cadrer(c.planches);
  };

  // T131 : au téléphone, le panneau couvre la ferme : à son ouverture, une fois lu, les planches marquées passent au-dessus de lui.
  // Pas à pied : ouvrir le panneau ne fait pas quitter l'allée (T122c).
  const aCadrer = useRef(false);
  useEffect(() => {
    // Panneau fermé, quel que soit le chemin (✕, Échap, les mois) : rien à cadrer. On n'efface pas la demande ici (T177) : un
    // effet en retard d'un rendu d'avant le tap, passé après lui, la perdrait. Seul le bouton la pose, à chaque ouverture.
    if (!prevoir || !aCadrer.current || donnees === null) return;
    aCadrer.current = false;
    if (toileRef.current?.dataset.aPied !== 'oui' && window.matchMedia('(max-width: 1023px)').matches) cadrer(toutes);
  });

  // La grille s'ouvre sur le mois affiché, une fois : ensuite, le doigt la fait défiler.
  const grille = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ouvert === 'mois') grille.current?.querySelector('[aria-current="date"]')?.scrollIntoView({ block: 'center' });
  }, [ouvert]);

  // Rendu à chaque semaine du déroulé : la liste des mois n'est pas refaite à chaque fois.
  const tousLesMois = useMemo(() => moisDesSaisons(saisons), [saisons]);
  const annees = useMemo(() => [...new Set(tousLesMois.map((m) => m.slice(0, 4)))], [tousLesMois]);
  const apres = tousLesMois.length === 0 ? null : String(Number(annees.at(-1)) + 1);
  if (lundi === '') return null;

  return (
    <div ref={panneau} className="plan3d-temps">
      <div className="temps-ligne">
        <button type="button" data-testid="semaine-precedente-3d" className="temps-bouton" aria-label="Semaine précédente" onClick={() => { voisine(-1); }}>
          ‹
        </button>
        <button type="button" data-testid="temps-3d" className="temps-bouton temps-mois" aria-expanded={ouvert === 'mois'} onClick={() => { setOuvert((o) => (o === 'mois' ? 'rien' : 'mois')); }}>
          {libelleTemps(lundi, plan.semaines[semaine]?.libelle ?? '')}
        </button>
        <button type="button" data-testid="semaine-suivante-3d" className="temps-bouton" aria-label="Semaine suivante" onClick={() => { voisine(1); }}>
          ›
        </button>
        <button type="button" data-testid="ouvrir-a-prevoir" className="temps-bouton temps-prevoir" aria-expanded={prevoir} onClick={() => {
          // La fiche d'une planche passe devant le panneau et le masque : elle se ferme.
          if (!prevoir) annoncerFiche('prevoir');
          aCadrer.current = !prevoir;
          setOuvert(prevoir ? 'rien' : 'prevoir');
          setChoix(null);
        }}>
          À prévoir
        </button>
      </div>
      {attente !== null && (
        <p data-testid="attente-saison-3d" role="status" className="temps-absente">
          Chargement de la saison {attente}…
        </p>
      )}
      {absente !== null && (
        <p data-testid="saison-absente-3d" role="status" className="temps-absente">
          <span>{absente}</span>
          {surCreerSaison !== undefined && (
            <button type="button" data-testid="creer-saison-3d" className="temps-bouton" onClick={surCreerSaison}>
              Créer la saison
            </button>
          )}
        </p>
      )}
      {ouvert === 'mois' && (
        <div ref={grille} className="temps-grille" role="group" aria-label="Aller à un mois">
          {annees.map((a) => (
            <div key={a}>
              <h3>{a}</h3>
              <ul>
                {tousLesMois.filter((m) => m.startsWith(a)).map((m) => (
                  <li key={m}>
                    <button
                      type="button"
                      data-testid="mois-3d"
                      data-mois={m}
                      className="temps-bouton"
                      aria-current={m === mois ? 'date' : undefined}
                      aria-label={libelleMois(m)}
                      onClick={() => {
                        setOuvert('rien');
                        const cible = allerAuMois(saisons, plan.saison.id, m);
                        if (cible !== null) aller(cible);
                      }}
                    >
                      {libelleMois(m).split(' ')[0]}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {apres !== null && surCreerSaison !== undefined && (
            <button type="button" className="temps-bouton temps-creer" onClick={surCreerSaison}>
              Créer la saison {apres}
            </button>
          )}
        </div>
      )}
      {prevoir && <APrevoir mois={mois} donnees={donnees} choisi={choix?.cle ?? null} surChoisir={choisir} surFermer={() => { setOuvert('rien'); setChoix(null); }} />}
    </div>
  );
}
