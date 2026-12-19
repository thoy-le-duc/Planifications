ALTER TABLE "zone" ADD COLUMN "chapelle_debut" integer;--> statement-breakpoint
ALTER TABLE "zone" ADD COLUMN "chapelle_fin" integer;--> statement-breakpoint
ALTER TABLE "zone" ADD COLUMN "troncon" integer;--> statement-breakpoint
ALTER TABLE "zone" ADD CONSTRAINT "zone_chapelle_debut" CHECK ("zone"."chapelle_debut" >= 1 AND "zone"."chapelle_debut" <= 100);--> statement-breakpoint
ALTER TABLE "zone" ADD CONSTRAINT "zone_chapelle_fin" CHECK ("zone"."chapelle_fin" >= 1 AND "zone"."chapelle_fin" <= 100);--> statement-breakpoint
ALTER TABLE "zone" ADD CONSTRAINT "zone_troncon" CHECK ("zone"."troncon" >= 1 AND "zone"."troncon" <= 50);--> statement-breakpoint
ALTER TABLE "zone" ADD CONSTRAINT "zone_chapelles" CHECK (("zone"."chapelle_debut" IS NULL) = ("zone"."chapelle_fin" IS NULL) AND ("zone"."chapelle_debut" IS NULL OR "zone"."chapelle_debut" <= "zone"."chapelle_fin"));