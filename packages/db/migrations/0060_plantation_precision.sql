ALTER TABLE "plantation" ALTER COLUMN "nombre_plants" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "plantation" ADD COLUMN "precision_date" text DEFAULT 'jour' NOT NULL;--> statement-breakpoint
ALTER TABLE "plantation" ADD CONSTRAINT "plantation_precision_connue" CHECK ("plantation"."precision_date" IN ('jour', 'annee'));--> statement-breakpoint
ALTER TABLE "plantation" ADD CONSTRAINT "plantation_annee_au_premier_janvier" CHECK ("plantation"."precision_date" <> 'annee' OR (EXTRACT(MONTH FROM "plantation"."date_plantation") = 1 AND EXTRACT(DAY FROM "plantation"."date_plantation") = 1));