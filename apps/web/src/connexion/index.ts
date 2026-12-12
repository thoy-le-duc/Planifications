/**
 * Connexion (T09) : écran, client HTTP, session gardée sur le téléphone.
 * N'importe ni jose ni PowerSync : il est dans le JavaScript de démarrage.
 */
export {
  creerClientConnexion,
  normaliserEmail,
  urlApi,
  type ClientConnexion,
  type OptionsClient,
  type ResultatDemande,
  type ResultatMotDePasse,
  type ResultatVerification,
} from './client.ts';
export {
  CLE_EFFACEMENT_EN_ATTENTE,
  DELAI_DECONNEXION_MS,
  MESSAGE_EFFACEMENT_EN_ATTENTE,
  deconnecter,
  deconnecterAvecConfirmation,
  effacementsEnAttente,
  messagePerteSaisies,
  reprendreEffacements,
  retirerEffacementEnAttente,
  type OptionsConfirmation,
  type OptionsDeconnexion,
} from './deconnexion.ts';
export { EcranConnexion, type ProprietesEcranConnexion } from './EcranConnexion.tsx';
export {
  CLE_SESSION,
  effacerSession,
  enregistrerSession,
  lireSession,
  stockageNavigateur,
  surveillerSession,
  type OptionsSurveillance,
  type SessionConnexion,
} from './session.ts';
