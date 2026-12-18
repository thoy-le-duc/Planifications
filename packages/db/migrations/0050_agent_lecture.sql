-- T107 : rôle Postgres `agent_lecture`, celui du serveur MCP (l'agent, apps/mcp). Il se connecte,
-- lit en lecture seule par défaut (default_transaction_read_only), n'a que le droit SELECT sur les
-- tables et vues du schéma `public`, sauf les secrets de connexion (`code_connexion`,
-- `jeton_renouvellement`), et aucun droit sur les schémas `securite`, `interne` et `drizzle`.
-- Même si l'adresse de l'agent fuit, et même si l'appelant lève la lecture seule de sa session,
-- Postgres refuse toute modification des tables et vues, et du schéma (droit manquant, 42501).
-- Les objets binaires (large objects) sont fermés par 0051. Limites connues, hors T107 : le
-- rôle garde le droit TEMP de PUBLIC (tables temporaires de sa session, effacées à sa fin) et
-- peut changer ses propres réglages de session.
--
-- Aucun mot de passe ici, ni nulle part dans le dépôt : sans mot de passe, le rôle ne peut pas se
-- connecter. L'exploitant le pose lui-même dans Neon (docs/mise-en-ligne.md, étape 9) ; une
-- nouvelle migration ne le change jamais.
--
-- Le rôle est commun à tout le serveur Postgres, les droits sont propres à chaque base. Plusieurs
-- bases migrées en même temps (tests, CI) : la seconde création attend la première puis échoue
-- en doublon, échec rattrapé ; le réglage de lecture seule n'est posé que s'il manque.
--
-- Les tables ajoutées plus tard dans `public` par le rôle des migrations sont lisibles par
-- l'agent (droits par défaut), jamais modifiables. Une future table de secrets va dans le schéma
-- `securite`, ou sa migration retire le droit au rôle comme ci-dessous.
--
-- Aucune donnée touchée. Retour en arrière, sans perte : docs/modele-donnees.md, « Rôle de l'agent ».
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agent_lecture') THEN
    BEGIN
      CREATE ROLE agent_lecture LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN
      NULL;
    END;
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
     WHERE r.rolname = 'agent_lecture' AND s.setdatabase = 0
       AND 'default_transaction_read_only=on' = ANY (s.setconfig)
  ) THEN
    ALTER ROLE agent_lecture SET default_transaction_read_only = on;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO agent_lecture;
--> statement-breakpoint
DO $$
DECLARE
  relation regclass;
BEGIN
  FOR relation IN
    SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     ORDER BY c.oid
  LOOP
    EXECUTE format('GRANT SELECT ON %s TO agent_lecture', relation);
  END LOOP;
END
$$;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO agent_lecture;
--> statement-breakpoint
REVOKE SELECT ON code_connexion, jeton_renouvellement FROM agent_lecture;
