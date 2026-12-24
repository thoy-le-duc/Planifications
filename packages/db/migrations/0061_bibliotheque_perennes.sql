-- Mise à jour de la bibliothèque commune (ferme_id nul), migration 0061_bibliotheque_perennes (procédure T41b).
--
-- Généré depuis packages/db/bibliotheque/depart.json par `pnpm --filter @planif/db bibliotheque 0061_bibliotheque_perennes`
-- (packages/db/src/bibliotheque.ts) : ne pas modifier à la main, bibliotheque-suites.test.ts vérifie ce
-- texte. INSERT … ON CONFLICT (id) DO UPDATE réservé aux lignes à ferme_id nul, qui ne réécrit pas une
-- ligne déjà juste ; une ligne retirée du JSON est marquée supprimée (supprime_le), jamais effacée.
-- Les copies faites par les fermes ne changent pas.
--
-- Changements :
-- « Asparagacées » (famille) : ajoutée
-- « Paeoniacées » (famille) : ajoutée
-- « Actinidiacées » (famille) : ajoutée
-- « asperge » (espece) : ajoutée
-- « kiwi » (espece) : ajoutée
-- « pivoine » (espece) : ajoutée
INSERT INTO famille (id, ferme_id, nom, delai_retour_minimal_ans, delai_retour_conseille_ans) VALUES
  ('4cd7a832-2193-c144-1459-ae65a093b337'::uuid, NULL, 'Asparagacées', 8, 10),
  ('a6922152-d800-9cbd-b52c-30d3970e2567'::uuid, NULL, 'Paeoniacées', 5, 8),
  ('b0fac2a6-af12-1b43-4982-7d86bc90b801'::uuid, NULL, 'Actinidiacées', 0, 0)
ON CONFLICT (id) DO UPDATE SET nom = EXCLUDED.nom, delai_retour_minimal_ans = EXCLUDED.delai_retour_minimal_ans, delai_retour_conseille_ans = EXCLUDED.delai_retour_conseille_ans, supprime_le = NULL, modifie_le = now()
WHERE famille.ferme_id IS NULL AND (famille.nom, famille.delai_retour_minimal_ans, famille.delai_retour_conseille_ans, famille.supprime_le) IS DISTINCT FROM (EXCLUDED.nom, EXCLUDED.delai_retour_minimal_ans, EXCLUDED.delai_retour_conseille_ans, NULL::timestamptz);
--> statement-breakpoint
INSERT INTO espece (id, ferme_id, famille_id, nom, categorie, perenne, unite_recolte, delai_retour_minimal_ans, delai_retour_conseille_ans, profil_croissance) VALUES
  ('3fc6838d-0c91-267c-62fe-a6a019da45fd'::uuid, NULL, '4cd7a832-2193-c144-1459-ae65a093b337'::uuid, 'asperge', 'legume', true, 'kg', NULL, NULL, NULL),
  ('3f610017-98cd-75a5-ea1c-bc1f4fa47f87'::uuid, NULL, 'b0fac2a6-af12-1b43-4982-7d86bc90b801'::uuid, 'kiwi', 'fruit', true, 'kg', NULL, NULL, NULL),
  ('a0513246-7bf0-728e-cda6-acc6d98e5cc4'::uuid, NULL, 'a6922152-d800-9cbd-b52c-30d3970e2567'::uuid, 'pivoine', 'fleur', true, 'botte', NULL, NULL, NULL)
ON CONFLICT (id) DO UPDATE SET famille_id = EXCLUDED.famille_id, nom = EXCLUDED.nom, categorie = EXCLUDED.categorie, perenne = EXCLUDED.perenne, unite_recolte = EXCLUDED.unite_recolte, delai_retour_minimal_ans = EXCLUDED.delai_retour_minimal_ans, delai_retour_conseille_ans = EXCLUDED.delai_retour_conseille_ans, profil_croissance = EXCLUDED.profil_croissance, supprime_le = NULL, modifie_le = now()
WHERE espece.ferme_id IS NULL AND (espece.famille_id, espece.nom, espece.categorie, espece.perenne, espece.unite_recolte, espece.delai_retour_minimal_ans, espece.delai_retour_conseille_ans, espece.profil_croissance, espece.supprime_le) IS DISTINCT FROM (EXCLUDED.famille_id, EXCLUDED.nom, EXCLUDED.categorie, EXCLUDED.perenne, EXCLUDED.unite_recolte, EXCLUDED.delai_retour_minimal_ans, EXCLUDED.delai_retour_conseille_ans, EXCLUDED.profil_croissance, NULL::timestamptz);
