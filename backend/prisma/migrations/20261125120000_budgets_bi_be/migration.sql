-- =====================================================================
-- GESTOCK IT - Séparation Budget d'investissement (BI) / Budget d'exploitation (BE)
--
--  - Chaque article appartient à un budget (articles.budget).
--  - Chaque bon appartient à un budget (stock_movements.budget) et a sa propre
--    série de numéros (BS-BI-2026-00001, BS-BE-2026-00001...).
--  - Un bon ne peut contenir que des articles de son budget (trigger).
--  - Bons antérieurs : budget repris de leurs articles ; un bon ancien qui
--    mélange les deux budgets garde budget = NULL (« antérieur, mixte »).
--    Tout NOUVEAU bon doit porter un budget (trigger).
-- =====================================================================

ALTER TABLE `articles`
  ADD COLUMN `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NOT NULL DEFAULT 'EXPLOITATION' AFTER `nature`;
CREATE INDEX `articles_budget_idx` ON `articles`(`budget`);

ALTER TABLE `stock_movements`
  ADD COLUMN `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NULL AFTER `status`;
CREATE INDEX `stock_movements_budget_type_status_movement_date_idx` ON `stock_movements`(`budget`, `type`, `status`, `movement_date`);

-- Classement initial des articles : équipements durables -> investissement
UPDATE `articles` SET `budget` = IF(`nature` = 'DURABLE', 'INVESTISSEMENT', 'EXPLOITATION');

-- Budget des bons existants (le trigger de protection est recréé juste après)
DROP TRIGGER IF EXISTS `trg_movements_protect`;

UPDATE `stock_movements` m
  JOIN (
    SELECT i.`movement_id`, MIN(a.`budget`) AS b, COUNT(DISTINCT a.`budget`) AS n
      FROM `stock_movement_items` i JOIN `articles` a ON a.`id` = i.`article_id`
     GROUP BY i.`movement_id`
  ) x ON x.`movement_id` = m.`id`
   SET m.`budget` = IF(x.n = 1, x.b, NULL);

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
  IF NOT (NEW.`number` <=> OLD.`number` AND NEW.`type` <=> OLD.`type` AND NEW.`budget` <=> OLD.`budget`
      AND NEW.`movement_date` <=> OLD.`movement_date` AND NEW.`supplier_id` <=> OLD.`supplier_id`
      AND NEW.`invoice_number` <=> OLD.`invoice_number` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id` AND NEW.`direction_id` <=> OLD.`direction_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;

-- Tout nouveau bon appartient à un budget
CREATE TRIGGER `trg_movements_budget_required`
BEFORE INSERT ON `stock_movements`
FOR EACH ROW
BEGIN
  IF NEW.`budget` IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[BUDGET_REQUIS] Un bon doit appartenir au budget d''investissement ou d''exploitation';
  END IF;
END;

-- Un bon ne contient que des articles de son budget (contrôlé avant l'application du stock)
CREATE TRIGGER `trg_items_budget`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW PRECEDES `trg_items_apply`
BEGIN
  DECLARE v_budget  VARCHAR(20);
  DECLARE v_article VARCHAR(20);
  DECLARE v_label   VARCHAR(200);
  DECLARE v_msg     VARCHAR(500);

  SELECT m.`budget` INTO v_budget FROM `stock_movements` m WHERE m.`id` = NEW.`movement_id`;
  SELECT a.`budget`, CONCAT(a.`code`, ' - ', LEFT(a.`designation`, 120)) INTO v_article, v_label
    FROM `articles` a WHERE a.`id` = NEW.`article_id`;

  IF v_budget IS NOT NULL AND v_article <> v_budget THEN
    SET v_msg = CONCAT('GESTOCK[BUDGET_MIXTE] L''article ', v_label, ' relève du budget ',
                       IF(v_article = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'),
                       ' : il ne peut pas figurer sur un bon du budget ',
                       IF(v_budget = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'));
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
END;

-- Vue d'état du stock : ajout du budget
CREATE OR REPLACE SQL SECURITY INVOKER VIEW `v_stock_state` AS
SELECT a.`id`                  AS article_id,
       a.`code`,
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

