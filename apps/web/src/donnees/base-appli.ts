/**
 * Base locale de l'appli (T11) : PowerSync ouvert pour l'utilisateur connecté, ferme active,
 * synchro et saisies en attente. Chargé à la demande par ./appli.ts : PowerSync et son WASM
 * restent hors du JavaScript de démarrage ; ils sont dans le précache du service worker, la base
 * s'ouvre donc aussi hors ligne.
 */
import type { Id } from '@planif/core';
import { creerPorte } from '@planif/sync';
import type { SessionConnexion } from '../connexion/session.ts';
import type { EtatSynchro, Fraicheur } from './connecteur.ts';
import { ETAT_DONNEES_INITIAL, type EtatDonnees, type PoigneeDonnees } from './etat-appli.ts';
import { lireFermes, suivreFermeActive } from './ferme-active.ts';
import { effacerFermesQuittees, type StockageFermes } from './fermes-quittees.ts';
import { compterEcrituresEnAttente, ouvrirBaseLocale, synchroniser, type Synchro } from './ouvrir.ts';

const SQL_GERANT = `SELECT 1 AS n FROM membre WHERE utilisateur_id = ? AND ferme_id = ? AND role = 'gerant' AND etat = 'accepte' AND supprime_le IS NULL`;

export interface OptionsBaseAppli {
  readonly session: SessionConnexion;
  readonly urlApi: string;
  /** null : appli construite sans service de synchro, la base reste locale. */
  readonly urlPowerSync: string | null;
  readonly stockage: StockageFermes;
}

export function ouvrirBaseAppli(o: OptionsBaseAppli, surEtat: (e: EtatDonnees) => void): PoigneeDonnees {
  const utilisateurId = o.session.utilisateurId;
  const { base, fermer } = ouvrirBaseLocale(utilisateurId);
  // T125 : les refus sont ceux de l'utilisateur, quelle que soit la ferme ; celle-ci ne sert à rien d'autre.
  const porteRefus = creerPorte(base, { utilisateurId: utilisateurId as Id<'Utilisateur'>, fermeId: '' as Id<'Ferme'> });
  const arrets: (() => void)[] = [];
  let fermee = false;
  let prete = false;
  let synchro: Synchro | null = null;
  // Sans service de synchro, rien ne part : le téléphone est « hors ligne » pour la synchro.
  let etat: EtatDonnees = { ...ETAT_DONNEES_INITIAL, synchro: o.urlPowerSync === null ? 'hors-ligne' : 'connexion' };
  /** Des saisies pas encore parties retiennent aussi ce qui vient du serveur : pas à jour (T143). */
  const fraicheur = (): Fraicheur => {
    const f = synchro?.fraicheur() ?? { aJour: false, le: null };
    return { ...f, aJour: f.aJour && etat.enAttente === 0 };
  };
  const publier = (changement: Partial<EtatDonnees>) => {
    if (fermee) return;
    etat = { ...etat, ...changement };
    surEtat(etat);
  };

  base.waitForReady().then(
    () => {
      if (fermee) return;
      prete = true;
      arrets.push(
        suivreFermeActive(
          base,
          { utilisateurId, stockage: o.stockage },
          (f) => {
            publier(f.etat === 'prete' ? { base: 'prete', ferme: { porte: f.porte, fermeId: f.fermeId, fraicheur } } : { base: 'sans-ferme', ferme: null });
          },
          // Ferme active illisible : l'écran dit l'échec au lieu de rester sur « Ouverture… ».
          () => {
            publier({ base: 'echec', ferme: null });
          },
        ),
      );
      const compter = () =>
        compterEcrituresEnAttente(base).then(
          (n) => {
            if (n !== etat.enAttente) publier({ enAttente: n });
          },
          (erreur: unknown) => {
            console.error('File d’envoi illisible', erreur);
          },
        );
      void compter();
      arrets.push(base.onChange({ onChange: compter }, { tables: ['ps_crud'], throttleMs: 200 }));
      if (o.urlPowerSync !== null) {
        /** T125 : ce que le stockage local garde d'une ferme quittée part aussi. Une vérification à la fois. */
        let enCours = false;
        let encore = false;
        const nettoyer = (): void => {
          encore = enCours;
          if (enCours) return;
          enCours = true;
          void effacerFermesQuittees({
            stockage: o.stockage,
            utilisateurId,
            synchronise: () => !fermee && etat.synchro === 'synchronise',
            fermesDeLaBase: async () => (await lireFermes(base, utilisateurId)).map((f) => f.id),
            fermesDuServeur: () => synchro?.fermesDuServeur() ?? Promise.resolve(null),
          })
            .catch((erreur: unknown) => {
              console.error('Fermes quittées non vérifiées', erreur);
            })
            .finally(() => {
              enCours = false;
              // Changement arrivé pendant la vérification : il compte aussi.
              if (encore) nettoyer();
            });
        };
        synchro = synchroniser(base, { session: o.session, urlApi: o.urlApi, urlPowerSync: o.urlPowerSync, stockage: o.stockage });
        arrets.push(
          synchro.surveillerEtat((s: EtatSynchro) => {
            if (s !== etat.synchro) publier({ synchro: s });
            if (s === 'synchronise') nettoyer();
          }),
          // Membre de deux fermes : celle qu'il quitte n'est pas forcément la ferme montrée.
          base.onChange({ onChange: nettoyer }, { tables: ['membre', 'ferme'] }),
        );
      }
    },
    (erreur: unknown) => {
      console.error('Base locale illisible', erreur);
      publier({ base: 'echec' });
      void fermer();
    },
  );

  return {
    compterEnAttente: () => (prete && !fermee ? compterEcrituresEnAttente(base) : Promise.resolve(null)),
    refus: {
      surveillerRefus: (rappel) => (prete && !fermee ? porteRefus.surveillerRefus(rappel) : () => undefined),
      archiverRefus: (ids) => porteRefus.archiverRefus(ids),
    },
    surveillerGerant(fermeId, rappel) {
      if (!prete || fermee) return () => undefined;
      let actif = true;
      let dernier: boolean | null = null;
      const lire = () =>
        base.getAll(SQL_GERANT, [utilisateurId, fermeId]).then(
          (l) => {
            const gerant = l.length > 0;
            if (!actif || gerant === dernier) return;
            dernier = gerant;
            rappel(gerant);
          },
          () => undefined, // Base fermée ou illisible : l'écran garde ce qu'il montre.
        );
      void lire();
      const arreter = base.onChange({ onChange: lire }, { tables: ['membre'] });
      return () => {
        actif = false;
        arreter();
      };
    },
    reprendreSynchro: () => {
      if (!fermee) synchro?.reprendre();
    },
    async fermer() {
      fermee = true;
      for (const arreter of arrets.splice(0)) arreter();
      await fermer();
    },
  };
}
