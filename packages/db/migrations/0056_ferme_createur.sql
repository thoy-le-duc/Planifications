CREATE TABLE "securite"."ferme_createur" (
	"ferme_id" uuid PRIMARY KEY NOT NULL,
	"utilisateur_id" uuid NOT NULL,
	"modifie_le" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "securite"."ferme_createur" ADD CONSTRAINT "ferme_createur_ferme_id_ferme_id_fk" FOREIGN KEY ("ferme_id") REFERENCES "public"."ferme"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "securite"."ferme_createur" ADD CONSTRAINT "ferme_createur_utilisateur_id_utilisateur_id_fk" FOREIGN KEY ("utilisateur_id") REFERENCES "public"."utilisateur"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- T125 : créateur des fermes existantes, l'auteur de la plus ancienne adhésion de gérant (adhésions
-- supprimées comprises). Seule retouche du fichier généré ; rien d'autre n'est modifié.
INSERT INTO "securite"."ferme_createur" ("ferme_id", "utilisateur_id", "modifie_le")
SELECT DISTINCT ON (m."ferme_id") m."ferme_id", m."utilisateur_id", now()
  FROM "membre" m WHERE m."role" = 'gerant' ORDER BY m."ferme_id", m."cree_le", m."id";
