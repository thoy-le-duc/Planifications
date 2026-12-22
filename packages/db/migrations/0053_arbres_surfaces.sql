CREATE TABLE "arbre" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ferme_id" uuid NOT NULL,
	"x_m" numeric NOT NULL,
	"y_m" numeric NOT NULL,
	"rayon_m" numeric NOT NULL,
	"hauteur_m" numeric NOT NULL,
	"sorte" text NOT NULL,
	"groupe" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"supprime_le" timestamp with time zone,
	CONSTRAINT "arbre_distance" CHECK ("arbre"."x_m" * "arbre"."x_m" + "arbre"."y_m" * "arbre"."y_m" <= 25000000),
	CONSTRAINT "arbre_rayon" CHECK ("arbre"."rayon_m" BETWEEN 0.3 AND 15),
	CONSTRAINT "arbre_hauteur" CHECK ("arbre"."hauteur_m" BETWEEN 0.5 AND 40),
	CONSTRAINT "arbre_sorte" CHECK ("arbre"."sorte" IN ('feuillu', 'conifere', 'fruitier', 'noyer', 'arbuste')),
	CONSTRAINT "arbre_groupe" CHECK ("arbre"."groupe" IS NULL OR length(btrim("arbre"."groupe")) BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "surface_plan" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ferme_id" uuid NOT NULL,
	"genre" text NOT NULL,
	"nom" text NOT NULL,
	"contour" jsonb NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"supprime_le" timestamp with time zone,
	CONSTRAINT "surface_plan_genre" CHECK ("surface_plan"."genre" IN ('bassin', 'cour')),
	CONSTRAINT "surface_plan_nom" CHECK (length(btrim("surface_plan"."nom")) BETWEEN 1 AND 80),
	CONSTRAINT "surface_plan_contour_valide" CHECK (contour_zone_valide("surface_plan"."contour"))
);
--> statement-breakpoint
ALTER TABLE "arbre" ADD CONSTRAINT "arbre_ferme_id_ferme_id_fk" FOREIGN KEY ("ferme_id") REFERENCES "public"."ferme"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surface_plan" ADD CONSTRAINT "surface_plan_ferme_id_ferme_id_fk" FOREIGN KEY ("ferme_id") REFERENCES "public"."ferme"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "arbre_ferme_idx" ON "arbre" USING btree ("ferme_id");--> statement-breakpoint
CREATE INDEX "surface_plan_ferme_idx" ON "surface_plan" USING btree ("ferme_id");--> statement-breakpoint
-- T111 : les deux tables descendent sur les téléphones (règles de synchro : celles de la ferme à ses
-- membres actifs, même découpage que chemin). Seule retouche du fichier généré.
ALTER PUBLICATION powersync ADD TABLE arbre, surface_plan;
