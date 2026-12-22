/**
 * T111 — section « Arbres et bassins » de la page de diagnostic de la synchro (`/diagnostic/synchro.html?ferme=<id>&decor=oui`) : le gérant
 * pose le point de départ du plan, un arbre et un bassin en UN appel de `porte.placer` (donc un seul envoi), puis les retire par l'annulation
 * que la porte a rendue. Les deux listes montrent ce que CE téléphone a en base locale. Contrat : en-tête de e2e-synchro/decor.e2e.ts.
 */
import type { ChangementPlacement, PorteDonnees } from '@planif/sync';

export interface OptionsSectionDecor {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly afficherErreur: (message: string) => void;
}

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof type)) throw new Error(`élément #${id} absent`);
  return e;
}

const CONTOUR = [
  { x: 0, y: 0 },
  { x: 12.5, y: 0 },
  { x: 12.5, y: 8 },
  { x: 0, y: 8 },
] as const;

export function brancherSectionDecor({ porte, fermeId, afficherErreur }: OptionsSectionDecor): void {
  element('section-decor', HTMLElement).hidden = false;
  const lister = (id: string, table: 'arbre' | 'surface_plan', colonnes: string): void => {
    const liste = element(id, HTMLUListElement);
    porte.surveiller<Readonly<Record<string, unknown>>>(
      { sql: `SELECT ${colonnes} FROM ${table} WHERE ferme_id = ? AND supprime_le IS NULL ORDER BY id`, parametres: [fermeId], tables: [table] },
      (lignes) => {
        liste.replaceChildren(
          ...lignes.map((l) => {
            const li = document.createElement('li');
            li.dataset.testid = id;
            for (const [c, v] of Object.entries(l)) li.dataset[c] = String(v);
            li.textContent = Object.values(l).map(String).join(' · ');
            return li;
          }),
        );
      },
    );
  };
  lister('arbre-local', 'arbre', 'id, sorte, rayon_m AS rayon, hauteur_m AS hauteur, groupe');
  lister('surface-locale', 'surface_plan', 'id, genre, nom, contour');

  let annulation: readonly ChangementPlacement[] = [];
  element('poser-decor', HTMLButtonElement).addEventListener('click', () => {
    porte
      .placer([
        { sorte: 'origine', origine: { latitude: 44, longitude: 1.5 } },
        { sorte: 'arbre', id: crypto.randomUUID(), valeurs: { x_m: 5.25, y_m: -3, rayon_m: 2.5, hauteur_m: 7, sorte: 'noyer', groupe: 'Rangée d’essai' } },
        { sorte: 'surface_plan', id: crypto.randomUUID(), valeurs: { genre: 'bassin', nom: 'Bassin d’essai', contour: CONTOUR } },
      ])
      .then(
        (a) => {
          annulation = a;
        },
        (erreur: unknown) => {
          afficherErreur(`Pose impossible : ${String(erreur)}`);
        },
      );
  });
  element('retirer-decor', HTMLButtonElement).addEventListener('click', () => {
    porte.placer(annulation).catch((erreur: unknown) => {
      afficherErreur(`Retrait impossible : ${String(erreur)}`);
    });
  });
}
