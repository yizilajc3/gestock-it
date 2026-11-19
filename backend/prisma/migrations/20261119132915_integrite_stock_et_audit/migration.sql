-- =====================================================================
-- GESTOCK IT - Règles d'intégrité au niveau PostgreSQL
--
-- Ces règles complètent le schéma Prisma. Elles garantissent la cohérence
-- du stock et la traçabilité MÊME si l'API est contournée ou boguée :
--   1. Contraintes CHECK (quantités, seuils, champs obligatoires par type)
--   2. Solde de stock maintenu par trigger, sous verrou de ligne
--      (FOR UPDATE) : aucune sortie concurrente ne peut rendre le stock négatif
--   3. Mouvements immuables : ni suppression, ni modification ;
--      seule l'annulation (VALIDE -> ANNULE) est permise et elle extourne le stock
--   4. Stock initial figé après création (correction = régularisation)
--   5. Journal d'audit immuable (UPDATE / DELETE / TRUNCATE interdits)
--   6. Cohérence Département > Direction > Unité > Service
--   7. Vue d'état de stock recalculée depuis les mouvements
--   8. Numérotation atomique des bons
--
-- Les erreurs métier sont levées sous la forme : GESTOCK[CODE] message
-- (interprétées par le gestionnaire d'erreurs de l'API).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Contraintes CHECK
-- ---------------------------------------------------------------------
ALTER TABLE "articles"
  ADD CONSTRAINT "articles_initial_stock_chk"      CHECK ("initial_stock" >= 0),
  ADD CONSTRAINT "articles_min_threshold_chk"      CHECK ("min_threshold" >= 0),
  ADD CONSTRAINT "articles_critical_threshold_chk" CHECK ("critical_threshold" >= 0 AND "critical_threshold" <= "min_threshold"),
  ADD CONSTRAINT "articles_code_format_chk"        CHECK (length(trim("code")) > 0);

ALTER TABLE "stock_balances"
  ADD CONSTRAINT "stock_balances_quantity_chk" CHECK ("quantity" >= 0),
  ADD CONSTRAINT "stock_balances_totals_chk"   CHECK ("total_entries" >= 0 AND "total_exits" >= 0);

ALTER TABLE "stock_movement_items"
  ADD CONSTRAINT "stock_movement_items_quantity_chk"   CHECK ("quantity" > 0),
  ADD CONSTRAINT "stock_movement_items_unit_price_chk" CHECK ("unit_price" IS NULL OR "unit_price" >= 0);

ALTER TABLE "stock_movements"
  -- Une sortie exige un bénéficiaire, son rattachement complet et un motif
  ADD CONSTRAINT "stock_movements_sortie_chk" CHECK (
    "type" <> 'SORTIE' OR (
      "beneficiary_id" IS NOT NULL AND "department_id" IS NOT NULL AND "direction_id" IS NOT NULL
      AND "unit_id" IS NOT NULL AND "service_id" IS NOT NULL
      AND "reason" IS NOT NULL AND length(trim("reason")) > 0
    )
  ),
  -- Une entrée ne concerne pas de bénéficiaire
  ADD CONSTRAINT "stock_movements_entree_chk" CHECK ("type" <> 'ENTREE' OR "beneficiary_id" IS NULL),
  -- Une régularisation doit être justifiée
  ADD CONSTRAINT "stock_movements_regularisation_chk" CHECK (
    "type" <> 'REGULARISATION' OR ("reason" IS NOT NULL AND length(trim("reason")) > 0)
  ),
  -- Une annulation doit être tracée (qui, quand, pourquoi)
  ADD CONSTRAINT "stock_movements_annulation_chk" CHECK (
    "status" <> 'ANNULE' OR (
      "cancelled_at" IS NOT NULL AND "cancelled_by_id" IS NOT NULL
      AND "cancel_reason" IS NOT NULL AND length(trim("cancel_reason")) > 0
    )
  );

ALTER TABLE "document_sequences" ADD CONSTRAINT "document_sequences_last_value_chk" CHECK ("last_value" >= 0);
ALTER TABLE "email_settings"     ADD CONSTRAINT "email_settings_port_chk" CHECK ("port" BETWEEN 1 AND 65535);
ALTER TABLE "users"              ADD CONSTRAINT "users_failed_login_count_chk" CHECK ("failed_login_count" >= 0);
ALTER TABLE "attachments"        ADD CONSTRAINT "attachments_size_chk" CHECK ("size_bytes" > 0);

-- ---------------------------------------------------------------------
-- 2. Articles : création automatique du solde, stock initial figé
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_article_create_balance() RETURNS trigger AS $$
BEGIN
  INSERT INTO "stock_balances" ("article_id", "quantity", "updated_at")
  VALUES (NEW."id", NEW."initial_stock", now());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_articles_create_balance"
  AFTER INSERT ON "articles"
  FOR EACH ROW EXECUTE FUNCTION gestock_article_create_balance();

CREATE OR REPLACE FUNCTION gestock_article_protect() RETURNS trigger AS $$
BEGIN
  IF NEW."initial_stock" IS DISTINCT FROM OLD."initial_stock" THEN
    RAISE EXCEPTION 'GESTOCK[STOCK_INITIAL_FIGE] Le stock initial ne peut plus être modifié : utilisez une régularisation justifiée'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_articles_protect"
  BEFORE UPDATE ON "articles"
  FOR EACH ROW EXECUTE FUNCTION gestock_article_protect();

-- ---------------------------------------------------------------------
-- 3. Lignes de mouvement : mise à jour du stock sous verrou
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_item_apply() RETURNS trigger AS $$
DECLARE
  v_type    "MovementType";
  v_status  "MovementStatus";
  v_date    timestamptz;
  v_number  text;
  v_before  integer;
  v_delta   integer;
  v_label   text;
BEGIN
  SELECT m."type", m."status", m."movement_date", m."number"
    INTO v_type, v_status, v_date, v_number
    FROM "stock_movements" m WHERE m."id" = NEW."movement_id";

  IF v_status <> 'VALIDE' THEN
    RAISE EXCEPTION 'GESTOCK[MOUVEMENT_ANNULE] Impossible d''ajouter une ligne au mouvement annulé %', v_number
      USING ERRCODE = 'P0001';
  END IF;

  IF v_type = 'ENTREE' AND NEW."direction" <> 'ENTRANT' THEN
    RAISE EXCEPTION 'GESTOCK[SENS_INVALIDE] Une ligne d''entrée doit être de sens ENTRANT' USING ERRCODE = 'P0001';
  END IF;
  IF v_type = 'SORTIE' AND NEW."direction" <> 'SORTANT' THEN
    RAISE EXCEPTION 'GESTOCK[SENS_INVALIDE] Une ligne de sortie doit être de sens SORTANT' USING ERRCODE = 'P0001';
  END IF;

  v_delta := CASE WHEN NEW."direction" = 'ENTRANT' THEN NEW."quantity" ELSE -NEW."quantity" END;

  -- Verrou exclusif de la ligne de solde : les sorties concurrentes du même
  -- article sont sérialisées, la seconde voit le stock déjà diminué.
  SELECT b."quantity" INTO v_before
    FROM "stock_balances" b WHERE b."article_id" = NEW."article_id"
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GESTOCK[ARTICLE_INTROUVABLE] Article introuvable pour ce mouvement' USING ERRCODE = 'P0001';
  END IF;

  IF v_before + v_delta < 0 THEN
    SELECT a."code" || ' - ' || a."designation" INTO v_label FROM "articles" a WHERE a."id" = NEW."article_id";
    RAISE EXCEPTION 'GESTOCK[STOCK_INSUFFISANT] Stock insuffisant pour % : disponible %, demandé %', v_label, v_before, NEW."quantity"
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE "stock_balances" SET
    "quantity"          = "quantity" + v_delta,
    "total_entries"     = "total_entries"     + CASE WHEN v_type = 'ENTREE' THEN NEW."quantity" ELSE 0 END,
    "total_exits"       = "total_exits"       + CASE WHEN v_type = 'SORTIE' THEN NEW."quantity" ELSE 0 END,
    "total_adjustments" = "total_adjustments" + CASE WHEN v_type = 'REGULARISATION' THEN v_delta ELSE 0 END,
    "last_movement_at"  = GREATEST(COALESCE("last_movement_at", v_date), v_date),
    "updated_at"        = now()
  WHERE "article_id" = NEW."article_id";

  -- Quantités avant / après calculées par la base, jamais fournies par le client
  NEW."stock_before" := v_before;
  NEW."stock_after"  := v_before + v_delta;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_items_apply"
  BEFORE INSERT ON "stock_movement_items"
  FOR EACH ROW EXECUTE FUNCTION gestock_item_apply();

CREATE OR REPLACE FUNCTION gestock_item_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_items_immutable"
  BEFORE UPDATE OR DELETE ON "stock_movement_items"
  FOR EACH ROW EXECUTE FUNCTION gestock_item_immutable();

-- ---------------------------------------------------------------------
-- 4. Mouvements : pas de suppression, seule l'annulation est permise
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_movement_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'GESTOCK[MOUVEMENT_IMMUABLE] Un mouvement ne peut pas être supprimé : utilisez l''annulation'
      USING ERRCODE = 'P0001';
  END IF;

  IF OLD."status" = 'ANNULE' THEN
    RAISE EXCEPTION 'GESTOCK[MOUVEMENT_ANNULE] Le mouvement % est déjà annulé', OLD."number" USING ERRCODE = 'P0001';
  END IF;

  IF NEW."status" <> 'ANNULE' THEN
    RAISE EXCEPTION 'GESTOCK[MOUVEMENT_IMMUABLE] Un mouvement validé ne peut pas être modifié : seule l''annulation est autorisée'
      USING ERRCODE = 'P0001';
  END IF;

  -- Annulation : aucune donnée d'origine ne doit changer
  IF (NEW."number", NEW."type", NEW."movement_date", NEW."supplier_id", NEW."invoice_number",
      NEW."beneficiary_id", NEW."department_id", NEW."direction_id", NEW."unit_id", NEW."service_id",
      NEW."reason", NEW."observation", NEW."created_by_id", NEW."created_at")
     IS DISTINCT FROM
     (OLD."number", OLD."type", OLD."movement_date", OLD."supplier_id", OLD."invoice_number",
      OLD."beneficiary_id", OLD."department_id", OLD."direction_id", OLD."unit_id", OLD."service_id",
      OLD."reason", OLD."observation", OLD."created_by_id", OLD."created_at") THEN
    RAISE EXCEPTION 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_movements_protect"
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION gestock_movement_protect();

-- Extourne du stock lors de l'annulation (ordre des articles fixe = pas d'interblocage)
CREATE OR REPLACE FUNCTION gestock_movement_cancel() RETURNS trigger AS $$
DECLARE
  r        record;
  v_before integer;
  v_delta  integer;
BEGIN
  FOR r IN
    SELECT i."article_id", i."direction", i."quantity", a."code", a."designation"
      FROM "stock_movement_items" i JOIN "articles" a ON a."id" = i."article_id"
     WHERE i."movement_id" = NEW."id"
     ORDER BY i."article_id"
  LOOP
    -- Inverse de l'effet d'origine
    v_delta := CASE WHEN r."direction" = 'ENTRANT' THEN -r."quantity" ELSE r."quantity" END;

    SELECT b."quantity" INTO v_before FROM "stock_balances" b WHERE b."article_id" = r."article_id" FOR UPDATE;

    IF v_before + v_delta < 0 THEN
      RAISE EXCEPTION 'GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de % - % deviendrait négatif (disponible %, à retirer %)',
        r."code", r."designation", v_before, -v_delta USING ERRCODE = 'P0001';
    END IF;

    UPDATE "stock_balances" SET
      "quantity"          = "quantity" + v_delta,
      "total_entries"     = "total_entries"     - CASE WHEN NEW."type" = 'ENTREE' THEN r."quantity" ELSE 0 END,
      "total_exits"       = "total_exits"       - CASE WHEN NEW."type" = 'SORTIE' THEN r."quantity" ELSE 0 END,
      "total_adjustments" = "total_adjustments" + CASE WHEN NEW."type" = 'REGULARISATION' THEN v_delta ELSE 0 END,
      "updated_at"        = now()
    WHERE "article_id" = r."article_id";
  END LOOP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_movements_cancel"
  AFTER UPDATE OF "status" ON "stock_movements"
  FOR EACH ROW
  WHEN (OLD."status" = 'VALIDE' AND NEW."status" = 'ANNULE')
  EXECUTE FUNCTION gestock_movement_cancel();

-- ---------------------------------------------------------------------
-- 5. Journal d'audit immuable
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_audit_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'GESTOCK[AUDIT_IMMUABLE] Le journal d''audit est en lecture seule : aucune modification ni suppression n''est permise'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_audit_immutable"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION gestock_audit_immutable();

CREATE TRIGGER "trg_audit_no_truncate"
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION gestock_audit_immutable();

-- ---------------------------------------------------------------------
-- 6. Cohérence de la hiérarchie organisationnelle
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_check_org_hierarchy(
  p_department uuid, p_direction uuid, p_unit uuid, p_service uuid
) RETURNS void AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "directions" WHERE "id" = p_direction AND "department_id" = p_department) THEN
    RAISE EXCEPTION 'GESTOCK[HIERARCHIE_INVALIDE] La direction n''appartient pas au département choisi' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "units" WHERE "id" = p_unit AND "direction_id" = p_direction) THEN
    RAISE EXCEPTION 'GESTOCK[HIERARCHIE_INVALIDE] L''unité n''appartient pas à la direction choisie' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "services" WHERE "id" = p_service AND "unit_id" = p_unit) THEN
    RAISE EXCEPTION 'GESTOCK[HIERARCHIE_INVALIDE] Le service n''appartient pas à l''unité choisie' USING ERRCODE = 'P0001';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION gestock_beneficiary_hierarchy() RETURNS trigger AS $$
BEGIN
  PERFORM gestock_check_org_hierarchy(NEW."department_id", NEW."direction_id", NEW."unit_id", NEW."service_id");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_beneficiaries_hierarchy"
  BEFORE INSERT OR UPDATE OF "department_id", "direction_id", "unit_id", "service_id" ON "beneficiaries"
  FOR EACH ROW EXECUTE FUNCTION gestock_beneficiary_hierarchy();

CREATE OR REPLACE FUNCTION gestock_movement_hierarchy() RETURNS trigger AS $$
BEGIN
  IF NEW."type" = 'SORTIE' THEN
    PERFORM gestock_check_org_hierarchy(NEW."department_id", NEW."direction_id", NEW."unit_id", NEW."service_id");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_movements_hierarchy"
  BEFORE INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION gestock_movement_hierarchy();

-- Un élément de la hiérarchie ne peut pas changer de parent s'il est déjà utilisé
CREATE OR REPLACE FUNCTION gestock_org_parent_change() RETURNS trigger AS $$
DECLARE
  v_used boolean;
BEGIN
  IF TG_TABLE_NAME = 'directions' AND NEW."department_id" IS DISTINCT FROM OLD."department_id" THEN
    SELECT EXISTS (SELECT 1 FROM "units" WHERE "direction_id" = OLD."id")
        OR EXISTS (SELECT 1 FROM "beneficiaries" WHERE "direction_id" = OLD."id")
        OR EXISTS (SELECT 1 FROM "stock_movements" WHERE "direction_id" = OLD."id") INTO v_used;
  ELSIF TG_TABLE_NAME = 'units' AND NEW."direction_id" IS DISTINCT FROM OLD."direction_id" THEN
    SELECT EXISTS (SELECT 1 FROM "services" WHERE "unit_id" = OLD."id")
        OR EXISTS (SELECT 1 FROM "beneficiaries" WHERE "unit_id" = OLD."id")
        OR EXISTS (SELECT 1 FROM "stock_movements" WHERE "unit_id" = OLD."id") INTO v_used;
  ELSIF TG_TABLE_NAME = 'services' AND NEW."unit_id" IS DISTINCT FROM OLD."unit_id" THEN
    SELECT EXISTS (SELECT 1 FROM "beneficiaries" WHERE "service_id" = OLD."id")
        OR EXISTS (SELECT 1 FROM "stock_movements" WHERE "service_id" = OLD."id") INTO v_used;
  END IF;

  IF COALESCE(v_used, false) THEN
    RAISE EXCEPTION 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_directions_parent" BEFORE UPDATE OF "department_id" ON "directions"
  FOR EACH ROW EXECUTE FUNCTION gestock_org_parent_change();
CREATE TRIGGER "trg_units_parent" BEFORE UPDATE OF "direction_id" ON "units"
  FOR EACH ROW EXECUTE FUNCTION gestock_org_parent_change();
CREATE TRIGGER "trg_services_parent" BEFORE UPDATE OF "unit_id" ON "services"
  FOR EACH ROW EXECUTE FUNCTION gestock_org_parent_change();

-- ---------------------------------------------------------------------
-- 7. Vue d'état de stock
--    Recalcul indépendant depuis les mouvements VALIDÉS (les annulés sont exclus) :
--    Stock disponible = Stock initial + Entrées - Sorties + Ajustements
--    "ecart" doit toujours valoir 0 (contrôle de cohérence avec stock_balances).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW "v_stock_state" AS
WITH mv AS (
  SELECT i."article_id",
         SUM(CASE WHEN m."type" = 'ENTREE' THEN i."quantity" ELSE 0 END)::int AS total_entries,
         SUM(CASE WHEN m."type" = 'SORTIE' THEN i."quantity" ELSE 0 END)::int AS total_exits,
         SUM(CASE WHEN m."type" = 'REGULARISATION'
                  THEN CASE WHEN i."direction" = 'ENTRANT' THEN i."quantity" ELSE -i."quantity" END
                  ELSE 0 END)::int AS total_adjustments
    FROM "stock_movement_items" i
    JOIN "stock_movements" m ON m."id" = i."movement_id"
   WHERE m."status" = 'VALIDE'
   GROUP BY i."article_id"
)
SELECT a."id"                  AS article_id,
       a."code",
       a."designation",
       a."nature",
       a."status",
       c."id"                  AS category_id,
       c."name"                AS category_name,
       u."abbreviation"        AS unit_abbreviation,
       a."initial_stock",
       COALESCE(mv.total_entries, 0)     AS total_entries,
       COALESCE(mv.total_exits, 0)       AS total_exits,
       COALESCE(mv.total_adjustments, 0) AS total_adjustments,
       (a."initial_stock" + COALESCE(mv.total_entries, 0) - COALESCE(mv.total_exits, 0)
          + COALESCE(mv.total_adjustments, 0))::int AS computed_quantity,
       b."quantity"            AS available_quantity,
       (b."quantity" - (a."initial_stock" + COALESCE(mv.total_entries, 0) - COALESCE(mv.total_exits, 0)
          + COALESCE(mv.total_adjustments, 0)))::int AS ecart,
       a."min_threshold",
       a."critical_threshold",
       CASE
         WHEN b."quantity" <= 0                     THEN 'RUPTURE'
         WHEN b."quantity" <= a."critical_threshold" THEN 'CRITIQUE'
         WHEN b."quantity" <= a."min_threshold"      THEN 'FAIBLE'
         ELSE 'NORMAL'
       END AS stock_state,
       b."last_movement_at"
  FROM "articles" a
  JOIN "categories" c       ON c."id" = a."category_id"
  JOIN "units_of_measure" u ON u."id" = a."unit_of_measure_id"
  JOIN "stock_balances" b   ON b."article_id" = a."id"
  LEFT JOIN mv              ON mv."article_id" = a."id";

-- ---------------------------------------------------------------------
-- 8. Numérotation atomique des bons : BE-2026-00001, BS-2026-00001, RG-2026-00001
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gestock_next_document_number(p_prefix text, p_date timestamptz DEFAULT now())
RETURNS text AS $$
DECLARE
  v_key   text := p_prefix || '-' || to_char(p_date, 'YYYY');
  v_value integer;
BEGIN
  INSERT INTO "document_sequences" ("key", "last_value", "updated_at")
  VALUES (v_key, 1, now())
  ON CONFLICT ("key") DO UPDATE
    SET "last_value" = "document_sequences"."last_value" + 1, "updated_at" = now()
  RETURNING "last_value" INTO v_value;

  RETURN v_key || '-' || lpad(v_value::text, 5, '0');
END;
$$ LANGUAGE plpgsql;
