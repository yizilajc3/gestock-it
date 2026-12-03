-- =====================================================================
-- GESTOCK IT - Suppression des codes saisis
--   Départements, unités, services, catégories, fournisseurs, emplacements et
--   articles sont désormais identifiés par leur nom (désignation pour un
--   article, unique dans son budget). Les numéros de bons et de licences restent.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Règles qui citent le code article : retirées le temps de la migration
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_items_budget`;
DROP TRIGGER IF EXISTS `trg_items_apply`;
DROP TRIGGER IF EXISTS `trg_movements_cancel`;
ALTER TABLE `articles` DROP CONSTRAINT `articles_code_format_chk`;

-- ---------------------------------------------------------------------
-- 2. Désignations en double dans un même budget : l'ancien code est ajouté
--    entre parenthèses pour les distinguer (le plus ancien garde son nom)
-- ---------------------------------------------------------------------
UPDATE `articles` a
  JOIN (
    SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `budget`, `designation` ORDER BY `created_at`, `id`) AS rn
      FROM `articles`
  ) d ON d.`id` = a.`id`
   SET a.`designation` = CONCAT(LEFT(a.`designation`, 200 - CHAR_LENGTH(a.`code`) - 3), ' (', a.`code`, ')')
 WHERE d.rn > 1;

-- ---------------------------------------------------------------------
-- 3. Vue d'état du stock sans code
-- ---------------------------------------------------------------------
CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_stock_state` AS
SELECT a.`id`                  AS article_id,
       a.`designation`,
       a.`nature`,
       a.`budget`,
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
-- 4. Suppression des codes
-- ---------------------------------------------------------------------
DROP INDEX `articles_code_key` ON `articles`;
DROP INDEX `articles_designation_idx` ON `articles`;
DROP INDEX `categories_code_key` ON `categories`;
DROP INDEX `departments_code_key` ON `departments`;
DROP INDEX `units_code_key` ON `units`;
DROP INDEX `services_code_key` ON `services`;
DROP INDEX `storage_locations_code_key` ON `storage_locations`;
DROP INDEX `suppliers_code_key` ON `suppliers`;

ALTER TABLE `articles` DROP COLUMN `code`;
ALTER TABLE `categories` DROP COLUMN `code`;
ALTER TABLE `departments` DROP COLUMN `code`;
ALTER TABLE `units` DROP COLUMN `code`;
ALTER TABLE `services` DROP COLUMN `code`;
ALTER TABLE `storage_locations` DROP COLUMN `code`;
ALTER TABLE `suppliers` DROP COLUMN `code`;

CREATE UNIQUE INDEX `articles_budget_designation_key` ON `articles`(`budget`, `designation`);
ALTER TABLE `articles` ADD CONSTRAINT `articles_designation_chk` CHECK (CHAR_LENGTH(TRIM(`designation`)) > 0);

-- ---------------------------------------------------------------------
-- 5. Règles recréées à l'identique, l'article étant désigné par son nom
--    (même ordre d'exécution : contrôle du budget, puis application)
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_items_budget`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW
BEGIN
  DECLARE v_budget  VARCHAR(20);
  DECLARE v_article VARCHAR(20);
  DECLARE v_label   VARCHAR(200);
  DECLARE v_msg     VARCHAR(500);

  SELECT m.`budget` INTO v_budget FROM `stock_movements` m WHERE m.`id` = NEW.`movement_id`;
  SELECT a.`budget`, LEFT(a.`designation`, 150) INTO v_article, v_label
    FROM `articles` a WHERE a.`id` = NEW.`article_id`;

  IF v_budget IS NOT NULL AND v_article <> v_budget THEN
    SET v_msg = CONCAT('GESTOCK[BUDGET_MIXTE] L''article ', v_label, ' relève du budget ',
                       IF(v_article = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'),
                       ' : il ne peut pas figurer sur un bon du budget ',
                       IF(v_budget = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'));
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
END;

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
    SELECT LEFT(a.`designation`, 150) INTO v_label FROM `articles` a WHERE a.`id` = NEW.`article_id`;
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

CREATE TRIGGER `trg_movements_cancel`
AFTER UPDATE ON `stock_movements`
FOR EACH ROW
BEGIN
  DECLARE v_done      INT DEFAULT 0;
  DECLARE v_article   CHAR(36);
  DECLARE v_direction VARCHAR(20);
  DECLARE v_quantity  INT;
  DECLARE v_label     VARCHAR(200);
  DECLARE v_before    INT;
  DECLARE v_delta     INT;
  DECLARE v_msg       VARCHAR(500);
  DECLARE cur CURSOR FOR
    SELECT i.`article_id`, i.`direction`, i.`quantity`, LEFT(a.`designation`, 150)
      FROM `stock_movement_items` i JOIN `articles` a ON a.`id` = i.`article_id`
     WHERE i.`movement_id` = NEW.`id`
     ORDER BY i.`article_id`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  IF OLD.`status` = 'VALIDE' AND NEW.`status` = 'ANNULE' THEN
    OPEN cur;
    items: LOOP
      FETCH cur INTO v_article, v_direction, v_quantity, v_label;
      IF v_done = 1 THEN LEAVE items; END IF;

      -- Inverse de l'effet d'origine
      SET v_delta = IF(v_direction = 'ENTRANT', -v_quantity, v_quantity);
      SELECT b.`quantity` INTO v_before FROM `stock_balances` b WHERE b.`article_id` = v_article FOR UPDATE;

      IF v_before + v_delta < 0 THEN
        SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de ', v_label,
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
