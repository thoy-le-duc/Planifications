CREATE TABLE "mouvement_produit_phyto" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ferme_id" uuid NOT NULL,
	"produit_phyto_id" uuid NOT NULL,
	"date" date NOT NULL,
	"quantite" numeric(12, 6) NOT NULL,
	"unite" text NOT NULL,
	"motif" text NOT NULL,
	"mouvement_annule_id" uuid,
	"numero_lot" text,
	"note" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mouvement_produit_phyto_unite" CHECK ("mouvement_produit_phyto"."unite" IN ('L', 'kg')),
	CONSTRAINT "mouvement_produit_phyto_motif" CHECK ("mouvement_produit_phyto"."motif" IN ('achat', 'perte', 'inventaire', 'annulation')),
	CONSTRAINT "mouvement_produit_phyto_quantite" CHECK (CASE "mouvement_produit_phyto"."motif" WHEN 'achat' THEN "mouvement_produit_phyto"."quantite" > 0 WHEN 'perte' THEN "mouvement_produit_phyto"."quantite" < 0 WHEN 'inventaire' THEN "mouvement_produit_phyto"."quantite" >= 0 ELSE "mouvement_produit_phyto"."quantite" = 0 END),
	CONSTRAINT "mouvement_produit_phyto_annulation" CHECK (("mouvement_produit_phyto"."motif" = 'annulation') = ("mouvement_produit_phyto"."mouvement_annule_id" IS NOT NULL) AND "mouvement_produit_phyto"."mouvement_annule_id" IS DISTINCT FROM "mouvement_produit_phyto"."id"),
	CONSTRAINT "mouvement_produit_phyto_numero_lot" CHECK (length("mouvement_produit_phyto"."numero_lot") <= 100),
	CONSTRAINT "mouvement_produit_phyto_note" CHECK (length("mouvement_produit_phyto"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "mouvement_produit_phyto" ADD CONSTRAINT "mouvement_produit_phyto_ferme_id_ferme_id_fk" FOREIGN KEY ("ferme_id") REFERENCES "public"."ferme"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvement_produit_phyto" ADD CONSTRAINT "mouvement_produit_phyto_produit_phyto_id_produit_phyto_id_fk" FOREIGN KEY ("produit_phyto_id") REFERENCES "public"."produit_phyto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mouvement_produit_phyto" ADD CONSTRAINT "mouvement_produit_phyto_annule_fk" FOREIGN KEY ("mouvement_annule_id") REFERENCES "public"."mouvement_produit_phyto"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mouvement_produit_phyto_ferme_idx" ON "mouvement_produit_phyto" USING btree ("ferme_id");--> statement-breakpoint
CREATE INDEX "mouvement_produit_phyto_produit_idx" ON "mouvement_produit_phyto" USING btree ("produit_phyto_id");--> statement-breakpoint
-- T195, ajouté au fichier généré. Ajout seul, comme evenement et mouvement_stock (même fonction).
CREATE TRIGGER mouvement_produit_phyto_ajout_seul
  BEFORE UPDATE OR DELETE ON mouvement_produit_phyto
  FOR EACH ROW EXECUTE FUNCTION refuser_modification_journal();
--> statement-breakpoint
CREATE TRIGGER mouvement_produit_phyto_ajout_seul_truncate
  BEFORE TRUNCATE ON mouvement_produit_phyto
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_modification_journal();
--> statement-breakpoint
-- Les mouvements descendent sur les téléphones des membres actifs de la ferme (powersync/sync-config.yaml).
ALTER PUBLICATION powersync ADD TABLE mouvement_produit_phyto;
