-- T107 (relecture) : suites du rôle `agent_lecture` (0050).
--
-- 1. Objets binaires (large objects). Par défaut, PUBLIC peut exécuter lo_create, lo_creat,
--    lo_from_bytea, lo_put et lowrite : un rôle qui lève la lecture seule de sa session pourrait
--    créer des objets binaires en boucle et remplir le disque, sans toucher à aucune table. Ni
--    l'API, ni la synchro, ni le serveur MCP ne s'en servent : le droit est retiré à PUBLIC
--    (lo_import est déjà réservé au propriétaire du serveur, retiré aussi par prudence). Chez un
--    hébergeur où le rôle des migrations n'est pas propriétaire de ces fonctions (Neon :
--    `neondb_owner`), Postgres ne retire rien et ne le signale que par un avertissement : la
--    migration ne s'arrête pas, mais émet un avertissement explicite (RAISE WARNING) si le rôle
--    de l'agent peut encore en créer. Vérification à la main : docs/mise-en-ligne.md, étape 9.
-- 2. Délai maximal d'une requête du rôle : 10 secondes (statement_timeout), contre les lectures
--    trop lourdes. Posé seulement s'il manque ; plusieurs bases migrées en même temps peuvent
--    modifier le réglage du rôle à la fois (« tuple concurrently updated ») : on réessaie.
--
-- Aucune donnée touchée. Retour en arrière : docs/modele-donnees.md, « Rôle de l'agent ».
DO $$
DECLARE
  fonction text;
  fonctions text[] := ARRAY['lo_create(oid)', 'lo_creat(integer)', 'lo_from_bytea(oid,bytea)', 'lo_put(oid,bigint,bytea)', 'lowrite(integer,bytea)', 'lo_import(text)', 'lo_import(text,oid)'];
BEGIN
  FOREACH fonction IN ARRAY fonctions LOOP
    BEGIN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fonction);
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
    IF has_function_privilege('agent_lecture', fonction, 'EXECUTE') THEN
      RAISE WARNING 'T107 : le rôle agent_lecture peut encore exécuter %, le droit de PUBLIC n''a pas pu être retiré (le rôle des migrations n''est pas propriétaire de la fonction). À retirer par le propriétaire du serveur : REVOKE EXECUTE ON FUNCTION % FROM PUBLIC', fonction, fonction;
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
DO $$
BEGIN
  FOR essai IN 1..20 LOOP
    EXIT WHEN EXISTS (
      SELECT FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
       WHERE r.rolname = 'agent_lecture' AND s.setdatabase = 0
         AND 'statement_timeout=10s' = ANY (s.setconfig)
    );
    IF essai = 20 THEN
      RAISE EXCEPTION 'T107 : statement_timeout du rôle agent_lecture impossible à poser';
    END IF;
    BEGIN
      ALTER ROLE agent_lecture SET statement_timeout = '10s';
    EXCEPTION WHEN OTHERS THEN
      PERFORM pg_sleep(0.05 * essai);
    END;
  END LOOP;
END
$$;
