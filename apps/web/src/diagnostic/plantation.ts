/**
 * T142 — une plantation pérenne sur la page de diagnostic de la synchro
 * (`/diagnostic/synchro.html?ferme=<id>&perenne=oui`) : l'asperge de la bibliothèque commune, plantée en
 * 2019 (année seule) sur toutes les planches de la ferme par les ordres de l'appli, puis annulée ; une planche
 * arrachée à part, puis l'arrachage annulé (T154). La liste montre ce que CE téléphone a en base locale.
 * Contrats : en-têtes de e2e-synchro/plantation.e2e.ts et arrachage.e2e.ts.
 */
import { libellePlantee } from '@planif/core/plantation';
import type { PorteDonnees } from '@planif/sync';
import { jourDuTelephone } from '../ecrans/aujourdhui/jour.ts';
import { ordresPlantation, ordresSuppressionPlantation, preparerArrachages, type Changement } from '../ecrans/plantation/ecritures.ts';

export interface OptionsSectionPlantation {
  readonly porte: PorteDonnees;
  readonly fermeId: string;
  readonly afficherErreur: (message: string) => void;
}

export function brancherSectionPlantation({ porte, fermeId, afficherErreur }: OptionsSectionPlantation): void {
  const section = document.createElement('section');
  const liste = document.createElement('ul');
  let id = '';
  let arrachage: Changement | null = null;
  const bouton = (texte: string, action: () => Promise<void>): void => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texte;
    b.addEventListener('click', () => {
      action().catch((erreur: unknown) => {
        afficherErreur(`${texte} : ${String(erreur)}`);
      });
    });
    section.append(b);
  };
  bouton('Planter les asperges', async () => {
    const [espece] = await porte.lire<{ readonly id: string }>("SELECT id FROM espece WHERE ferme_id IS NULL AND nom = 'asperge' AND perenne = 1");
    if (espece === undefined) throw new Error('asperge absente de la bibliothèque');
    const planches = await porte.lire<{ readonly id: string; readonly longueur_m: number }>('SELECT id, longueur_m FROM emplacement WHERE ferme_id = ? ORDER BY code', [fermeId]);
    const plantation = { especeId: espece.id, varieteId: null, nombrePlants: null, datePlantation: '2019-01-01', precisionDate: 'annee', emplacements: planches.map((p) => ({ id: p.id, longueurM: p.longueur_m })) } as unknown as Parameters<typeof ordresPlantation>[1];
    const prepares = ordresPlantation(fermeId, plantation);
    id = prepares.id;
    await porte.ecrireEnsemble(prepares.ordres);
  });
  bouton('Annuler la plantation', async () => {
    await porte.ecrireEnsemble(await ordresSuppressionPlantation(porte, id));
  });
  bouton('Arracher une planche', async () => {
    const [premiere] = await porte.lire<{ readonly emplacement_id: string }>('SELECT o.emplacement_id FROM occupation o JOIN emplacement e ON e.id = o.emplacement_id WHERE o.plantation_id = ? AND o.supprime_le IS NULL ORDER BY e.code LIMIT 1', [id]);
    if (premiere === undefined) throw new Error('aucune planche plantée');
    const prepare = await preparerArrachages(porte, [{ plantationId: id, date: jourDuTelephone(), emplacementIds: [premiere.emplacement_id] }]);
    await porte.ecrireEnsemble(prepare.ordres);
    arrachage = prepare;
  });
  bouton('Annuler l’arrachage', async () => {
    if (arrachage === null) throw new Error('aucun arrachage à annuler');
    await porte.ecrireEnsemble(await arrachage.retablir());
  });
  section.append(liste);
  document.body.append(section);
  porte.surveiller<Readonly<Record<string, unknown>>>(
    {
      sql: `SELECT p.id, p.date_plantation, p.precision_date, p.date_arrachage, e.nom,
              (SELECT count(*) FROM occupation o WHERE o.plantation_id = p.id AND o.supprime_le IS NULL AND o.prevu_au = '9999-12-31') AS planches
            FROM plantation p JOIN espece e ON e.id = p.espece_id WHERE p.ferme_id = ? AND p.supprime_le IS NULL ORDER BY p.id`,
      parametres: [fermeId],
      tables: ['plantation', 'occupation', 'espece'],
    },
    (lignes) => {
      liste.replaceChildren(
        ...lignes.map((l) => {
          const li = document.createElement('li');
          li.dataset.testid = 'plantation-locale';
          li.dataset.precision = String(l.precision_date);
          li.dataset.planches = String(l.planches);
          li.dataset.arrachage = typeof l.date_arrachage === 'string' ? l.date_arrachage : '';
          li.textContent = `${String(l.nom)}, ${libellePlantee(String(l.date_plantation), String(l.precision_date))}`;
          return li;
        }),
      );
    },
  );
}
