CREATE TABLE "securite"."echec_mot_de_passe" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"cree_le" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "securite"."demande_ip" DROP CONSTRAINT "demande_ip_action";--> statement-breakpoint
ALTER TABLE "utilisateur" ADD COLUMN "mot_de_passe_hache" text;--> statement-breakpoint
CREATE INDEX "echec_mot_de_passe_email_cree_idx" ON "securite"."echec_mot_de_passe" USING btree ("email","cree_le");--> statement-breakpoint
CREATE INDEX "echec_mot_de_passe_cree_idx" ON "securite"."echec_mot_de_passe" USING btree ("cree_le");--> statement-breakpoint
ALTER TABLE "securite"."demande_ip" ADD CONSTRAINT "demande_ip_action" CHECK ("securite"."demande_ip"."action" IN ('code', 'verifier', 'mot_de_passe'));