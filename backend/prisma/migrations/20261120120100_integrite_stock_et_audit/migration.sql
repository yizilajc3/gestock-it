-- =====================================================================
-- GESTOCK IT - Règles d'intégrité au niveau de la base (MariaDB / MySQL)
--
-- Ces règles complètent le schéma Prisma. Elles garantissent la cohérence
-- du stock et la traçabilité MÊME si l'API est contournée ou boguée :
--   1. Contraintes CHECK (quantités, seuils, champs obligatoires par type)
--   2. Solde de stock maintenu par trigger, sous verrou de ligne
--      (SELECT ... FOR UPDATE) : aucune sortie concurrente ne peut rendre
--      le stock négatif
--   3. Mouvements immuables : ni suppression, ni modification ;
--      seule l'annulation (VALIDE -> ANNULE) est permise et elle extourne le stock
--   4. Stock initial figé après création (correction = régularisation)
--   5. Journal d'audit immuable (UPDATE / DELETE interdits par trigger,
--      TRUNCATE bloqué par la table de garde audit_logs_truncate_guard)
--   6. Cohérence Département > Direction > Unité > Service
--   7. Vue d'état de stock recalculée depuis les mouvements
--   8. Numérotation atomique des bons
--
-- Les erreurs métier sont levées (SIGNAL SQLSTATE '45000') sous la forme :
--   GESTOCK[CODE] message        (interprétées par le gestionnaire d'erreurs de l'API)
-- Toutes les dates écrites par la base sont en UTC (UTC_TIMESTAMP), comme celles de Prisma.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Contraintes CHECK
-- ---------------------------------------------------------------------
ALTER TABLE `articles`
  ADD CONSTRAINT `articles_initial_stock_chk`      CHECK (`initial_stock` >= 0),
  ADD CONSTRAINT `articles_min_threshold_chk`      CHECK (`min_threshold` >= 0),
  ADD CONSTRAINT `articles_critical_threshold_chk` CHECK (`critical_threshold` >= 0 AND `critical_threshold` <= `min_threshold`),
  ADD CONSTRAINT `articles_code_format_chk`        CHECK (CHAR_LENGTH(TRIM(`code`)) > 0);

ALTER TABLE `stock_balances`
  ADD CONSTRAINT `stock_balances_quantity_chk` CHECK (`quantity` >= 0),
  ADD CONSTRAINT `stock_balances_totals_chk`   CHECK (`total_entries` >= 0 AND `total_exits` >= 0);

ALTER TABLE `stock_movement_items`
  ADD CONSTRAINT `stock_movement_items_quantity_chk`   CHECK (`quantity` > 0),
  ADD CONSTRAINT `stock_movement_items_unit_price_chk` CHECK (`unit_price` IS NULL OR `unit_price` >= 0);

ALTER TABLE `stock_movements`
  -- Une sortie exige un bénéficiaire, son rattachement complet et un motif
  ADD CONSTRAINT `stock_movements_sortie_chk` CHECK (
    `type` <> 'SORTIE' OR (
      `beneficiary_id` IS NOT NULL AND `department_id` IS NOT NULL AND `direction_id` IS NOT NULL
      AND `unit_id` IS NOT NULL AND `service_id` IS NOT NULL
      AND `reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`reason`)) > 0
    )
  ),
  -- Une entrée ne concerne pas de bénéficiaire
  ADD CONSTRAINT `stock_movements_entree_chk` CHECK (`type` <> 'ENTREE' OR `beneficiary_id` IS NULL),
  -- Une régularisation doit être justifiée
  ADD CONSTRAINT `stock_movements_regularisation_chk` CHECK (
    `type` <> 'REGULARISATION' OR (`reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`reason`)) > 0)
  ),
  -- Une annulation doit être tracée (qui, quand, pourquoi)
  ADD CONSTRAINT `stock_movements_annulation_chk` CHECK (
    `status` <> 'ANNULE' OR (
      `cancelled_at` IS NOT NULL AND `cancelled_by_id` IS NOT NULL
      AND `cancel_reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`cancel_reason`)) > 0
    )
  );

ALTER TABLE `document_sequences` ADD CONSTRAINT `document_sequences_last_value_chk` CHECK (`last_value` >= 0);
ALTER TABLE `email_settings`     ADD CONSTRAINT `email_settings_port_chk` CHECK (`port` BETWEEN 1 AND 65535);
ALTER TABLE `users`              ADD CONSTRAINT `users_failed_login_count_chk` CHECK (`failed_login_count` >= 0);
ALTER TABLE `attachments`        ADD CONSTRAINT `attachments_size_chk` CHECK (`size_bytes` > 0);

-- ---------------------------------------------------------------------
-- 2. Articles : création automatique du solde, stock initial figé
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_articles_create_balance`
AFTER INSERT ON `articles`
FOR EACH ROW
BEGIN
  INSERT INTO `stock_balances` (`article_id`, `quantity`, `total_entries`, `total_exits`, `total_adjustments`, `updated_at`)
  VALUES (NEW.`id`, NEW.`initial_stock`, 0, 0, 0, UTC_TIMESTAMP(3));
END;

CREATE TRIGGER `trg_articles_protect`
BEFORE UPDATE ON `articles`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`initial_stock` <=> OLD.`initial_stock`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[STOCK_INITIAL_FIGE] Le stock initial ne peut plus être modifié : utilisez une régularisation justifiée';
  END IF;
END;

-- ---------------------------------------------------------------------
-- 3. Lignes de mouvement : mise à jour du stock sous verrou
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_items_apply`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW
BEGIN
  DECLARE v_type   VARCHAR(20);
  DECLARE v_status VARCHAR(20);
  DECLARE v_date   DATETIME(3);
  DECLARE v_number VARCHAR(30);
  DECLARE v_before INT DEFAULT NULL;
  DECLARE v_delta  INT;
  DECLARE v_label  VARCHAR(300);
  DECLARE v_msg    VARCHAR(500);

  SELECT m.`type`, m.`status`, m.`movement_date`, m.`number`
    INTO v_type, v_status, v_date, v_number
    FROM `stock_movements` m WHERE m.`id` = NEW.`movement_id`;

  IF v_status <> 'VALIDE' THEN
    SET v_msg = CONCAT('GESTOCK[MOUVEMENT_ANNULE] Impossible d''ajouter une ligne au mouvement annulé ', v_number);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF v_type = 'ENTREE' AND NEW.`direction` <> 'ENTRANT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[SENS_INVALIDE] Une ligne d''entrée doit être de sens ENTRANT';
  END IF;
  IF v_type = 'SORTIE' AND NEW.`direction` <> 'SORTANT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[SENS_INVALIDE] Une ligne de sortie doit être de sens SORTANT';
  END IF;

  SET v_delta = IF(NEW.`direction` = 'ENTRANT', NEW.`quantity`, -NEW.`quantity`);

  -- Verrou exclusif de la ligne de solde : les sorties concurrentes du même
  -- article sont sérialisées, la seconde voit le stock déjà diminué.
  SELECT b.`quantity` INTO v_before
    FROM `stock_balances` b WHERE b.`article_id` = NEW.`article_id`
    FOR UPDATE;

  IF v_before IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[ARTICLE_INTROUVABLE] Article introuvable pour ce mouvement';
  END IF;

  IF v_before + v_delta < 0 THEN
    SELECT CONCAT(a.`code`, ' - ', LEFT(a.`designation`, 120)) INTO v_label FROM `articles` a WHERE a.`id` = NEW.`article_id`;
    SET v_msg = CONCAT('GESTOCK[STOCK_INSUFFISANT] Stock insuffisant pour ', v_label, ' : disponible ', v_before, ', demandé ', NEW.`quantity`);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  UPDATE `stock_balances` SET
    `quantity`          = `quantity` + v_delta,
    `total_entries`     = `total_entries`     + IF(v_type = 'ENTREE', NEW.`quantity`, 0),
    `total_exits`       = `total_exits`       + IF(v_type = 'SORTIE', NEW.`quantity`, 0),
    `total_adjustments` = `total_adjustments` + IF(v_type = 'REGULARISATION', v_delta, 0),
    `last_movement_at`  = GREATEST(COALESCE(`last_movement_at`, v_date), v_date),
    `updated_at`        = UTC_TIMESTAMP(3)
  WHERE `article_id` = NEW.`article_id`;

  -- Quantités avant / après calculées par la base, jamais fournies par le client
  SET NEW.`stock_before` = v_before;
  SET NEW.`stock_after`  = v_before + v_delta;
END;

CREATE TRIGGER `trg_items_no_update`
BEFORE UPDATE ON `stock_movement_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation';
END;

CREATE TRIGGER `trg_items_no_delete`
BEFORE DELETE ON `stock_movement_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation';
END;

-- ---------------------------------------------------------------------
-- 4. Mouvements : pas de suppression, seule l'annulation est permise
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_movements_no_delete`
BEFORE DELETE ON `stock_movements`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un mouvement ne peut pas être supprimé : utilisez l''annulation';
END;

CREATE TRIGGER `trg_movements_protect`
BEFORE UPDATE ON `stock_movements`
FOR EACH ROW
BEGIN
  DECLARE v_msg VARCHAR(500);

  IF OLD.`status` = 'ANNULE' THEN
    SET v_msg = CONCAT('GESTOCK[MOUVEMENT_ANNULE] Le mouvement ', OLD.`number`, ' est déjà annulé');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF NEW.`status` <> 'ANNULE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un mouvement validé ne peut pas être modifié : seule l''annulation est autorisée';
  END IF;

  -- Annulation : aucune donnée d'origine ne doit changer
  IF NOT (NEW.`number` <=> OLD.`number` AND NEW.`type` <=> OLD.`type`
      AND NEW.`movement_date` <=> OLD.`movement_date` AND NEW.`supplier_id` <=> OLD.`supplier_id`
      AND NEW.`invoice_number` <=> OLD.`invoice_number` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id` AND NEW.`direction_id` <=> OLD.`direction_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;

-- Extourne du stock lors de l'annulation (ordre des articles fixe = pas d'interblocage)
CREATE TRIGGER `trg_movements_cancel`
AFTER UPDATE ON `stock_movements`
FOR EACH ROW
BEGIN
  DECLARE v_done      INT DEFAULT 0;
  DECLARE v_article   CHAR(36);
  DECLARE v_direction VARCHAR(20);
  DECLARE v_quantity  INT;
  DECLARE v_code      VARCHAR(30);
  DECLARE v_label     VARCHAR(200);
  DECLARE v_before    INT;
  DECLARE v_delta     INT;
  DECLARE v_msg       VARCHAR(500);
  DECLARE cur CURSOR FOR
    SELECT i.`article_id`, i.`direction`, i.`quantity`, a.`code`, LEFT(a.`designation`, 120)
      FROM `stock_movement_items` i JOIN `articles` a ON a.`id` = i.`article_id`
     WHERE i.`movement_id` = NEW.`id`
     ORDER BY i.`article_id`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  IF OLD.`status` = 'VALIDE' AND NEW.`status` = 'ANNULE' THEN
    OPEN cur;
    items: LOOP
      FETCH cur INTO v_article, v_direction, v_quantity, v_code, v_label;
      IF v_done = 1 THEN LEAVE items; END IF;

      -- Inverse de l'effet d'origine
      SET v_delta = IF(v_direction = 'ENTRANT', -v_quantity, v_quantity);
      SELECT b.`quantity` INTO v_before FROM `stock_balances` b WHERE b.`article_id` = v_article FOR UPDATE;

      IF v_before + v_delta < 0 THEN
        SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de ', v_code, ' - ', v_label,
                           ' deviendrait négatif (disponible ', v_before, ', à retirer ', -v_delta, ')');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      UPDATE `stock_balances` SET
        `quantity`          = `quantity` + v_delta,
        `total_entries`     = `total_entries`     - IF(NEW.`type` = 'ENTREE', v_quantity, 0),
        `total_exits`       = `total_exits`       - IF(NEW.`type` = 'SORTIE', v_quantity, 0),
        `total_adjustments` = `total_adjustments` + IF(NEW.`type` = 'REGULARISATION', v_delta, 0),
        `updated_at`        = UTC_TIMESTAMP(3)
      WHERE `article_id` = v_article;
    END LOOP;
    CLOSE cur;
  END IF;
END;

-- ---------------------------------------------------------------------
-- 5. Journal d'audit immuable
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_audit_no_update`
BEFORE UPDATE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AUDIT_IMMUABLE] Le journal d''audit est en lecture seule : aucune modification ni suppression n''est permise';
END;

CREATE TRIGGER `trg_audit_no_delete`
BEFORE DELETE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AUDIT_IMMUABLE] Le journal d''audit est en lecture seule : aucune modification ni suppression n''est permise';
END;

-- ---------------------------------------------------------------------
-- 6. Cohérence de la hiérarchie organisationnelle
-- ---------------------------------------------------------------------
CREATE PROCEDURE `gestock_check_org_hierarchy`(
  IN p_department CHAR(36), IN p_direction CHAR(36), IN p_unit CHAR(36), IN p_service CHAR(36)
)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM `directions` WHERE `id` = p_direction AND `department_id` = p_department) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] La direction n''appartient pas au département choisi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM `units` WHERE `id` = p_unit AND `direction_id` = p_direction) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] L''unité n''appartient pas à la direction choisie';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM `services` WHERE `id` = p_service AND `unit_id` = p_unit) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] Le service n''appartient pas à l''unité choisie';
  END IF;
END;

CREATE TRIGGER `trg_beneficiaries_hierarchy_insert`
BEFORE INSERT ON `beneficiaries`
FOR EACH ROW
BEGIN
  CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`direction_id`, NEW.`unit_id`, NEW.`service_id`);
END;

CREATE TRIGGER `trg_beneficiaries_hierarchy_update`
BEFORE UPDATE ON `beneficiaries`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id` AND NEW.`direction_id` <=> OLD.`direction_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id`) THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`direction_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END;

-- Sortie incomplète : la contrainte CHECK stock_movements_sortie_chk signale les champs manquants
CREATE TRIGGER `trg_movements_hierarchy`
BEFORE INSERT ON `stock_movements`
FOR EACH ROW
BEGIN
  IF NEW.`type` = 'SORTIE'
     AND NEW.`department_id` IS NOT NULL AND NEW.`direction_id` IS NOT NULL
     AND NEW.`unit_id` IS NOT NULL AND NEW.`service_id` IS NOT NULL THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`direction_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END;

-- Un élément de la hiérarchie ne peut pas changer de parent s'il est déjà utilisé
CREATE TRIGGER `trg_directions_parent`
BEFORE UPDATE ON `directions`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id`)
     AND (EXISTS (SELECT 1 FROM `units` WHERE `direction_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `beneficiaries` WHERE `direction_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `direction_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
END;

CREATE TRIGGER `trg_units_parent`
BEFORE UPDATE ON `units`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`direction_id` <=> OLD.`direction_id`)
     AND (EXISTS (SELECT 1 FROM `services` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `beneficiaries` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `unit_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
END;

CREATE TRIGGER `trg_services_parent`
BEFORE UPDATE ON `services`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`unit_id` <=> OLD.`unit_id`)
     AND (EXISTS (SELECT 1 FROM `beneficiaries` WHERE `service_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `service_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
END;

-- ---------------------------------------------------------------------
-- 7. Vue d'état de stock
--    Recalcul indépendant depuis les mouvements VALIDÉS (les annulés sont exclus) :
--    Stock disponible = Stock initial + Entrées - Sorties + Ajustements
--    `ecart` doit toujours valoir 0 (contrôle de cohérence avec stock_balances).
-- ---------------------------------------------------------------------
-- SQL SECURITY INVOKER : la vue s'exécute avec les droits du lecteur (restauration
-- possible sur un autre serveur ou sous un autre compte)
CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_stock_state` AS
SELECT a.`id`                  AS article_id,
       a.`code`,
       a.`designation`,
       a.`nature`,
       a.`status`,
       c.`id`                  AS category_id,
       c.`name`                AS category_name,
       u.`abbreviation`        AS unit_abbreviation,
       a.`initial_stock`,
       CAST(COALESCE(mv.total_entries, 0) AS SIGNED)     AS total_entries,
       CAST(COALESCE(mv.total_exits, 0) AS SIGNED)       AS total_exits,
       CAST(COALESCE(mv.total_adjustments, 0) AS SIGNED) AS total_adjustments,
       CAST(a.`initial_stock` + COALESCE(mv.total_entries, 0) - COALESCE(mv.total_exits, 0)
            + COALESCE(mv.total_adjustments, 0) AS SIGNED) AS computed_quantity,
       b.`quantity`            AS available_quantity,
       CAST(b.`quantity` - (a.`initial_stock` + COALESCE(mv.total_entries, 0) - COALESCE(mv.total_exits, 0)
            + COALESCE(mv.total_adjustments, 0)) AS SIGNED) AS ecart,
       a.`min_threshold`,
       a.`critical_threshold`,
       CASE
         WHEN b.`quantity` <= 0                      THEN 'RUPTURE'
         WHEN b.`quantity` <= a.`critical_threshold` THEN 'CRITIQUE'
         WHEN b.`quantity` <= a.`min_threshold`      THEN 'FAIBLE'
         ELSE 'NORMAL'
       END AS stock_state,
       b.`last_movement_at`
  FROM `articles` a
  JOIN `categories` c       ON c.`id` = a.`category_id`
  JOIN `units_of_measure` u ON u.`id` = a.`unit_of_measure_id`
  JOIN `stock_balances` b   ON b.`article_id` = a.`id`
  LEFT JOIN (
    SELECT i.`article_id`,
           SUM(IF(m.`type` = 'ENTREE', i.`quantity`, 0)) AS total_entries,
           SUM(IF(m.`type` = 'SORTIE', i.`quantity`, 0)) AS total_exits,
           SUM(IF(m.`type` = 'REGULARISATION', IF(i.`direction` = 'ENTRANT', i.`quantity`, -i.`quantity`), 0)) AS total_adjustments
      FROM `stock_movement_items` i
      JOIN `stock_movements` m ON m.`id` = i.`movement_id`
     WHERE m.`status` = 'VALIDE'
     GROUP BY i.`article_id`
  ) mv ON mv.`article_id` = a.`id`;

-- ---------------------------------------------------------------------
-- 8. Numérotation atomique des bons : BE-2026-00001, BS-2026-00001, RG-2026-00001
--    (l'année est celle de la date du mouvement, en UTC)
-- ---------------------------------------------------------------------
CREATE FUNCTION `gestock_next_document_number`(p_prefix VARCHAR(10), p_date DATETIME(3))
RETURNS VARCHAR(30)
NOT DETERMINISTIC
MODIFIES SQL DATA
BEGIN
  DECLARE v_key   VARCHAR(30) DEFAULT CONCAT(p_prefix, '-', YEAR(COALESCE(p_date, UTC_TIMESTAMP(3))));
  DECLARE v_value INT;

  INSERT INTO `document_sequences` (`key`, `last_value`, `updated_at`)
  VALUES (v_key, 1, UTC_TIMESTAMP(3))
  ON DUPLICATE KEY UPDATE `last_value` = `last_value` + 1, `updated_at` = UTC_TIMESTAMP(3);

  SELECT `last_value` INTO v_value FROM `document_sequences` WHERE `key` = v_key FOR UPDATE;

  RETURN CONCAT(v_key, '-', LPAD(v_value, 5, '0'));
END;
