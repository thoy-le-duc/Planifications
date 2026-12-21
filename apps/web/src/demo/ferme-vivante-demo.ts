/**
 * T103 — la ferme de démo « vit » : de quoi voir dans la 3D, dès l'ouverture, un chauffage en marche (serre à chapelles), un
 * voile tiré (tunnel 1) et une vanne qui arrose (serre des fraises), à côté d'une vanne qui n'arrose pas. Pur : prend les lignes
 * de la démo (après ./placement-demo.ts) et en rend de nouvelles ; ce sont des saisies fictives, datées par rapport à l'instant
 * du remplissage (jamais envoyées nulle part). Après un jour, l'apport est fini : la vanne ne « arrose » plus, comme dans une
 * vraie ferme (rien n'est inventé sans saisie).
 */
import type { Ligne } from './fusion.ts';
import { FERME_DEMO, UTILISATEUR_DEMO } from './identite.ts';

type Tables = ReadonlyMap<string, readonly Ligne[]>;

const id = (n: number): string => `0192f0c1-de00-7000-8000-${n.toString(16).padStart(12, '0')}`;
const MINUTE_MS = 60_000;
const texte = (v: string | number | null | undefined): string => (v === null || v === undefined ? '' : String(v));

/** Ligne d'un événement du journal (format du schéma local). */
function evenement(n: number, type: string, jour: string, horodatage: string, detail: object): Ligne {
  return { id: id(n), ferme_id: FERME_DEMO, type, date: jour, horodatage, auteur_id: UTILISATEUR_DEMO, source: 'tap', serie_id: null, campagne_id: null, emplacement_ids: '[]', note: null, photos: '[]', remplace_sorte: null, remplace_evenement_id: null, detail: JSON.stringify(detail), cree_le: horodatage, origine_id: null };
}

/** Les lignes de `tables` plus les saisies de la ferme vivante ; sans la zone ou la planche voulue, la saisie est sautée. */
export function ajouterFermeVivante(tables: Tables, jour: string, maintenant: Date): Map<string, Ligne[]> {
  const sortie = new Map<string, Ligne[]>();
  for (const [nom, lignes] of tables) sortie.set(nom, [...lignes]);
  const zone = (nom: string): string | undefined => (sortie.get('zone') ?? []).filter((z) => !z.zone_parente_id).map((z) => [texte(z.nom), texte(z.id)] as const).find(([n]) => n === nom)?.[1];
  const planche = (code: string): string | undefined => (sortie.get('emplacement') ?? []).map((e) => [texte(e.code), texte(e.id)] as const).find(([c]) => c === code)?.[1];
  const depuis = (minutes: number): string => new Date(maintenant.getTime() - minutes * MINUTE_MS).toISOString();
  const ajouter = (table: string, lignes: readonly Ligne[]): void => {
    sortie.set(table, [...(sortie.get(table) ?? []), ...lignes]);
  };

  // États des serres : chauffage de la serre à chapelles, voile du tunnel 1.
  const chapelles = zone('Serre M1');
  const tunnel1 = zone('Tunnel 1');
  if (chapelles !== undefined) ajouter('evenement', [evenement(0xe1, 'etat_abri', jour, depuis(180), { zoneId: chapelles, equipement: 'chauffage', actif: true })]);
  if (tunnel1 !== undefined) ajouter('evenement', [evenement(0xe2, 'etat_abri', jour, depuis(120), { zoneId: tunnel1, equipement: 'voile', actif: true })]);

  // Vannes : V1 arrose la serre des fraises (apport commencé il y a 20 min, 60 min), V2 le tunnel 1 (rien en cours).
  const creeLe = depuis(60 * 24 * 30);
  const fraises = planche('S1-G01');
  const planchesTunnel = ['T1-P01', 'T1-P02', 'T1-P03', 'T1-P04'].flatMap((c) => planche(c) ?? []);
  const vannes: Ligne[] = [];
  const liens: Ligne[] = [];
  const horo = { cree_le: creeLe, modifie_le: creeLe, supprime_le: null };
  const lien = (n: number, vanne: string, emplacement: string): Ligne => ({ id: id(n), ferme_id: FERME_DEMO, secteur_irrigation_id: vanne, emplacement_id: emplacement, du: '2020-01-01', au: null, ...horo });
  if (fraises !== undefined) {
    vannes.push({ id: id(0xe3), ferme_id: FERME_DEMO, numero_vanne: 1, nom: 'V1', debit_litres_heure: 600, adresse_modbus: null, placement_x_m: null, placement_y_m: null, ...horo });
    liens.push(lien(0xe5, id(0xe3), fraises));
    ajouter('evenement', [evenement(0xe7, 'irrigation', jour, depuis(20), { secteurIrrigationId: id(0xe3), dureeMinutes: 60 })]);
  }
  if (planchesTunnel.length > 0) {
    vannes.push({ id: id(0xe4), ferme_id: FERME_DEMO, numero_vanne: 2, nom: 'V2', debit_litres_heure: 900, adresse_modbus: null, placement_x_m: null, placement_y_m: null, ...horo });
    planchesTunnel.forEach((p, i) => liens.push(lien(0xe6 + 0x10 + i, id(0xe4), p)));
  }
  ajouter('secteur_irrigation', vannes);
  ajouter('secteur_emplacement', liens);
  return sortie;
}
