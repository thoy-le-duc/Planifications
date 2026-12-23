CREATE TABLE "securite"."lien_acces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sorte" text NOT NULL,
	"ferme_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"jeton_hache" text NOT NULL,
	"cree_par" uuid NOT NULL,
	"cree_le" timestamp with time zone NOT NULL,
	"expire_le" timestamp with time zone NOT NULL,
	"utilise_le" timestamp with time zone,
	"revoque_le" timestamp with time zone,
	CONSTRAINT "lien_acces_jeton_hache_unique" UNIQUE("jeton_hache"),
	CONSTRAINT "lien_acces_sorte" CHECK ("securite"."lien_acces"."sorte" IN ('invitation', 'remise_a_zero')),
	CONSTRAINT "lien_acces_role" CHECK ("securite"."lien_acces"."role" IN ('gerant', 'equipier'))
);
--> statement-breakpoint
ALTER TABLE "securite"."lien_acces" ADD CONSTRAINT "lien_acces_ferme_id_ferme_id_fk" FOREIGN KEY ("ferme_id") REFERENCES "public"."ferme"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "securite"."lien_acces" ADD CONSTRAINT "lien_acces_cree_par_utilisateur_id_fk" FOREIGN KEY ("cree_par") REFERENCES "public"."utilisateur"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lien_acces_ferme_idx" ON "securite"."lien_acces" USING btree ("ferme_id");--> statement-breakpoint
CREATE INDEX "lien_acces_cree_par_idx" ON "securite"."lien_acces" USING btree ("cree_par","cree_le");--> statement-breakpoint
CREATE INDEX "lien_acces_expire_idx" ON "securite"."lien_acces" USING btree ("expire_le");