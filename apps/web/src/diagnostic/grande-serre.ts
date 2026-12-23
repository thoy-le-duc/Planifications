/**
 * T127 — la grande serre sur la page de diagnostic de la synchro (`/diagnostic/synchro.html?ferme=<id>&serre=oui`) : le gérant pose trois
 * serres collées (deux au sud, une plus longue au nord), chacune avec deux planches, les regroupe en un bâtiment par le même code que l'éditeur, puis annule par
 * l'annulation que la porte a rendue. Les listes montrent les bâtiments et les planches que CE téléphone a en base locale. Contrat : en-tête de
 * e2e-synchro/grande-serre.e2e.ts. La section se crée ici : la page n'a rien à en savoir sans le paramètre.
 */
import { regrouperEnModule } from '@planif/core/placement';
import type { ChangementPlacement, PorteDonnees } from '@planif/sync';
import { changementsDuModule, lireFermePourRegrouper } from '../ecrans/placement/regrouper-module.tsx';

export interface OptionsSectionGrandeSerre {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly afficherErreur: (message: string) => void;
}

/** [nom, chapelles, centre x, centre y, longueur] : la chapelle au nord-est manque. */
const SERRES = [
  ['Sud ouest', 1, 0, 0, 40],
  ['Sud est', 1, 9.6, 0, 40],
  ['Nord', 1, 0, 49.8, 50],
] as const;

export function brancherSectionGrandeSerre({ porte, fermeId, afficherErreur }: OptionsSectionGrandeSerre): void {
  const section = document.createElement('section');
  const liste = document.createElement('ul');
  const planches = document.createElement('ul');
  let annulation: readonly ChangementPlacement[] = [];
  const bouton = (texte: string, action: () => Promise<readonly ChangementPlacement[]>): void => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texte;
    b.addEventListener('click', () => {
      action().then(
        (a) => {
          annulation = a;
        },
        (erreur: unknown) => {
          afficherErreur(`${texte} : ${String(erreur)}`);
        },
      );
    });
    section.append(b);
  };
  bouton('Poser trois serres', () =>
    porte.placer([
      { sorte: 'origine', origine: { latitude: 44, longitude: 1.5 } },
      ...SERRES.flatMap(([nom, chapelles, x, y, longueur]): ChangementPlacement[] => {
        const zone = crypto.randomUUID();
        return [
          { sorte: 'zone_creation', id: zone, valeurs: { nom, type_abri: 'serre' } },
          { sorte: 'batiment', id: crypto.randomUUID(), valeurs: { nom, type: 'serre_chapelle', longueur_m: longueur, largeur_m: 9.6 * chapelles, hauteur_m: 5, centre_x_m: x, centre_y_m: y, orientation_deg: 0, zone_id: zone, nb_chapelles: chapelles } },
          ...[-1.5, 1.5].map((px, i): ChangementPlacement => ({ sorte: 'emplacement_creation', id: crypto.randomUUID(), valeurs: { zone_id: zone, code: `${nom} ${String(i + 1)}`, longueur_m: 30, largeur_m: 0.8, placement: { x: px, y: 2, orientation_deg: 0 } } })),
        ];
      }),
    ]),
  );
  bouton('Regrouper les trois serres', async () => {
    const ferme = await lireFermePourRegrouper(porte, fermeId);
    const noms = new Set<string>(SERRES.map(([nom]) => nom));
    const choisies = ferme.serres.filter((s) => noms.has(s.nom)).map((s) => s.id);
    const r = regrouperEnModule({ batiments: ferme.serres, zones: ferme.zones }, choisies, { nom: 'Grande serre', batimentId: crypto.randomUUID(), zoneId: crypto.randomUUID() });
    if (!r.ok) throw new Error(r.refus);
    return porte.placer(changementsDuModule(ferme, r, new Date().toISOString()));
  });
  bouton('Annuler le regroupement', () => porte.placer(annulation));
  section.append(liste, planches);
  document.body.append(section);
  porte.surveiller<Readonly<Record<string, string | null>>>(
    { sql: 'SELECT id, nom, grille_detail AS grille FROM batiment WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY nom', parametres: [fermeId], tables: ['batiment'] },
    (lignes) => {
      liste.replaceChildren(
        ...lignes.map((l) => {
          const li = document.createElement('li');
          li.dataset.testid = 'batiment-local';
          li.dataset.id = l.id ?? '';
          li.dataset.nom = l.nom ?? '';
          li.dataset.grille = l.grille ?? '';
          li.textContent = l.nom ?? '';
          return li;
        }),
      );
    },
  );
  porte.surveiller<Readonly<Record<string, string | number | null>>>(
    { sql: 'SELECT code, placement_x_m AS x, placement_y_m AS y FROM emplacement WHERE ferme_id = ? AND supprime_le IS NULL AND placement_x_m IS NOT NULL ORDER BY code', parametres: [fermeId], tables: ['emplacement'] },
    (lignes) => {
      planches.replaceChildren(
        ...lignes.map((l) => {
          const li = document.createElement('li');
          li.dataset.testid = 'planche-locale';
          li.textContent = `${String(l.code)} : ${String(l.x)} ; ${String(l.y)}`;
          return li;
        }),
      );
    },
  );
}
