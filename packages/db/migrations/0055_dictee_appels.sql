CREATE TABLE "securite"."appel_assistant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"utilisateur_id" uuid NOT NULL,
	"cree_le" timestamp with time zone NOT NULL,
	"jetons_entree" integer,
	"jetons_sortie" integer
);
--> statement-breakpoint
CREATE INDEX "appel_assistant_utilisateur_cree_idx" ON "securite"."appel_assistant" USING btree ("utilisateur_id","cree_le");--> statement-breakpoint
CREATE INDEX "appel_assistant_cree_idx" ON "securite"."appel_assistant" USING btree ("cree_le");