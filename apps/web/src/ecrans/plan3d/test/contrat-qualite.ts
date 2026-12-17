/**
 * T101 — contrat des qualités « Champ » et « Belle » de la vue 3D (docs/backlog/T101-rendu-belle.md).
 *
 * Dans la barre d'outils, à côté de la vitesse de lecture : `qualite-3d`, une liste « Auto », « Belle », « Champ » (valeurs
 * `auto`, `belle`, `champ`). Le choix manuel prime et reste mémorisé sur l'appareil (`localStorage`, clé CLE_REGLAGE_QUALITE).
 * `vue-3d` porte : `data-qualite` = qualité dessinée ('belle' | 'champ'), `data-qualite-reglage` = valeur de la liste,
 * `data-qualite-mesure` = 'attente' (la mesure des 60 premières images n'a pas eu lieu), 'faite' ou 'sans' (choix manuel).
 * Un navigateur piloté (`navigator.webdriver`) ne mesure pas, pour ne pas dessiner d'images en plus pendant les mesures des
 * autres essais : il reste en « Champ » ; pour mesurer quand même, l'essai pose `localStorage[CLE_MESURE_FORCEE] = '1'`.
 */
export const TESTID_QUALITE = { liste: 'qualite-3d', message: 'message-qualite-3d' } as const;

export const ATTRIBUTS_QUALITE = {
  qualite: 'data-qualite',
  reglage: 'data-qualite-reglage',
  mesure: 'data-qualite-mesure',
} as const;
