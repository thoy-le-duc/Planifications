-- T107 (relecture) : suites du rôle `agent_lecture` (0050).
--
-- 1. Fonctions qui écrivent sans toucher à aucune table, exécutables par PUBLIC par défaut, même
--    dans une transaction en lecture seule pour certaines :
--    - objets binaires (lo_create, lo_creat, lo_from_bytea, lo_put, lowrite, lo_import) : un rôle
--      qui lève la lecture seule de sa session pourrait en créer en boucle et remplir le disque ;
--    - pg_logical_emit_message (toutes ses signatures, lues dans pg_proc : leur nombre change
--      d'une version de Postgres à l'autre) : écrit dans le WAL, même en READ ONLY, et le slot
--      de réplication de PowerSync retiendrait ce WAL.
--    Ni l'API ni le serveur MCP ne s'en servent : le droit est retiré à PUBLIC. PowerSync, lui,
--    appelle pg_logical_emit_message (points de contrôle d'écriture, keepalive) avec son rôle de
--    réplication (`powersync_role`, non superutilisateur chez Neon) : chaque rôle de réplication
--    existant (rolreplication, hors superutilisateurs et hors agent_lecture) reçoit donc le droit
--    sur toutes les signatures, sinon la synchro de toutes les fermes casserait. Un rôle de
--    réplication créé plus tard reçoit le même droit à sa création (docs/mise-en-ligne.md,
--    étape 2, « Créer l'utilisateur de synchro »).
--    Chez un hébergeur où le rôle des migrations n'est pas propriétaire de ces fonctions (Neon :
--    `neondb_owner`), Postgres peut ne rien retirer : la migration ne s'arrête pas, mais émet un
--    avertissement explicite (RAISE WARNING, avec l'erreur reçue) pour chaque fonction encore
--    exécutable par l'agent. Vérification à la main : docs/mise-en-ligne.md, étape 9.
-- 2. Réglages du rôle (défense en plus des droits, que le rôle peut contourner pour lui-même) :
--    10 secondes au plus par requête, 30 secondes au plus en transaction inactive, 10 minutes au
--    plus de session inactive, et 3 connexions à la fois au plus (un agent ne peut pas tenir
--    des dizaines de connexions ni de verrous consultatifs). Posés seulement s'ils manquent ;
--    plusieurs bases migrées en même temps modifient le même rôle (« tuple concurrently
--    updated ») : on réessaie.
--
-- Aucune donnée touchée. Retour en arrière : docs/modele-donnees.md, « Rôle de l'agent ».
DO $$
DECLARE
  fonction regprocedure;
  role_synchro name;
  erreur text;
BEGIN
  FOR fonction IN
    SELECT p.oid::regprocedure FROM pg_proc p
     WHERE p.pronamespace = 'pg_catalog'::regnamespace
       AND p.proname IN ('lo_create', 'lo_creat', 'lo_from_bytea', 'lo_put', 'lowrite', 'lo_import', 'pg_logical_emit_message')
     ORDER BY p.oid
  LOOP
    erreur := 'aucune erreur : Postgres n''a rien retiré, le rôle des migrations n''est pas propriétaire de la fonction';
    BEGIN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', fonction);
    EXCEPTION WHEN OTHERS THEN
      erreur := SQLERRM;
    END;
    IF fonction::oid IN (SELECT oid FROM pg_proc WHERE proname = 'pg_logical_emit_message') THEN
      FOR role_synchro IN
        SELECT r.rolname FROM pg_roles r
         WHERE r.rolreplication AND NOT r.rolsuper AND r.rolname <> 'agent_lecture'
         ORDER BY r.rolname
      LOOP
        BEGIN
          EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %I', fonction, role_synchro);
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'T107 : droit d''exécuter % non rendu au rôle de réplication % (%). À rendre par le propriétaire du serveur, sinon la synchro PowerSync casse : GRANT EXECUTE ON FUNCTION % TO %', fonction, role_synchro, SQLERRM, fonction, role_synchro;
        END;
        IF NOT has_function_privilege(role_synchro, fonction, 'EXECUTE') THEN
          RAISE WARNING 'T107 : le rôle de réplication % ne peut pas exécuter %, la synchro PowerSync casserait. À rendre par le propriétaire du serveur : GRANT EXECUTE ON FUNCTION % TO %', role_synchro, fonction, fonction, role_synchro;
        END IF;
      END LOOP;
    END IF;
    IF has_function_privilege('agent_lecture', fonction, 'EXECUTE') THEN
      RAISE WARNING 'T107 : le rôle agent_lecture peut encore exécuter % (%). À retirer par le propriétaire du serveur : REVOKE EXECUTE ON FUNCTION % FROM PUBLIC', fonction, erreur, fonction;
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
  erreur text := '';
  ok boolean;
BEGIN
  FOR essai IN 1..20 LOOP
    SELECT r.rolconnlimit = 3 AND COALESCE((
             SELECT s.setconfig @> ARRAY['statement_timeout=10s', 'idle_in_transaction_session_timeout=30s', 'idle_session_timeout=10min']
               FROM pg_db_role_setting s WHERE s.setrole = r.oid AND s.setdatabase = 0), false)
      INTO ok FROM pg_roles r WHERE r.rolname = 'agent_lecture';
    EXIT WHEN ok;
    IF essai = 20 THEN
      RAISE EXCEPTION 'T107 : réglages du rôle agent_lecture impossibles à poser : %', erreur;
    END IF;
    BEGIN
      ALTER ROLE agent_lecture CONNECTION LIMIT 3;
      ALTER ROLE agent_lecture SET statement_timeout = '10s';
      ALTER ROLE agent_lecture SET idle_in_transaction_session_timeout = '30s';
      ALTER ROLE agent_lecture SET idle_session_timeout = '10min';
    EXCEPTION WHEN OTHERS THEN
      erreur := SQLERRM;
      PERFORM pg_sleep(0.05 * essai);
    END;
  END LOOP;
END
$$;
