-- =====================================================================
-- GESTOCK IT - Organisation sur trois niveaux : DÉPARTEMENT → UNITÉ → SERVICE
--   La direction disparaît. Les unités passent sous le département de leur
--   direction ; le plan d'affectation, les équipements et les licences sont
--   désormais suivis par département (plans d'une même direction regroupés).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Règles qui citent la direction : retirées le temps de la migration
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_beneficiaries_hierarchy_insert`;
DROP TRIGGER IF EXISTS `trg_beneficiaries_hierarchy_update`;
DROP TRIGGER IF EXISTS `trg_movements_hierarchy`;
DROP TRIGGER IF EXISTS `trg_units_parent`;
DROP TRIGGER IF EXISTS `trg_directions_parent`;
DROP TRIGGER IF EXISTS `trg_movements_protect`;
DROP TRIGGER IF EXISTS `trg_equipment_assignments_protect`;
DROP PROCEDURE IF EXISTS `gestock_check_org_hierarchy`;

ALTER TABLE `stock_movements` DROP CONSTRAINT `stock_movements_sortie_chk`;
ALTER TABLE `license_assignments` DROP CONSTRAINT `license_assignments_target_chk`;
ALTER TABLE `equipment_assignments` DROP CONSTRAINT `equipment_assignments_target_chk`;

-- ---------------------------------------------------------------------
-- 2. Nouvelles colonnes (provisoirement facultatives) et reprise des données
-- ---------------------------------------------------------------------
ALTER TABLE `units` ADD COLUMN `department_id` CHAR(36) NULL AFTER `id`;
ALTER TABLE `allocation_plans` ADD COLUMN `department_id` CHAR(36) NULL AFTER `article_id`;
ALTER TABLE `license_assignments` ADD COLUMN `department_id` CHAR(36) NULL AFTER `beneficiary_id`,
    MODIFY `target` ENUM('AGENT', 'DIRECTION', 'DEPARTEMENT', 'SERVICE', 'POSTE') NOT NULL;
ALTER TABLE `equipment_assignments`
    MODIFY `target` ENUM('AGENT', 'DIRECTION', 'DEPARTEMENT', 'SERVICE', 'LIEU') NOT NULL;

UPDATE `units` u JOIN `directions` d ON d.`id` = u.`direction_id` SET u.`department_id` = d.`department_id`;

-- Deux unités de même nom sous un même département : le nom de l'ancienne direction les distingue
CREATE TEMPORARY TABLE `_units_doublons` AS
  SELECT `department_id`, `name` FROM `units` GROUP BY `department_id`, `name` HAVING COUNT(*) > 1;
UPDATE `units` u
  JOIN `_units_doublons` x ON x.`department_id` = u.`department_id` AND x.`name` = u.`name`
  JOIN `directions` d ON d.`id` = u.`direction_id`
  SET u.`name` = LEFT(CONCAT(u.`name`, ' (', d.`name`, ')'), 150);
DROP TEMPORARY TABLE `_units_doublons`;

-- Plan d'affectation : regroupé par département (quantités additionnées)
UPDATE `allocation_plans` a JOIN `directions` d ON d.`id` = a.`direction_id` SET a.`department_id` = d.`department_id`;
CREATE TEMPORARY TABLE `_plans_regroupes` AS
  SELECT MIN(`id`) AS `keep_id`, `year`, `article_id`, `department_id`, SUM(`quantity`) AS `total`
  FROM `allocation_plans` GROUP BY `year`, `article_id`, `department_id` HAVING COUNT(*) > 1;
UPDATE `allocation_plans` a JOIN `_plans_regroupes` k ON k.`keep_id` = a.`id` SET a.`quantity` = k.`total`;
DELETE a FROM `allocation_plans` a
  JOIN `_plans_regroupes` k ON k.`year` = a.`year` AND k.`article_id` = a.`article_id` AND k.`department_id` = a.`department_id`
  WHERE a.`id` <> k.`keep_id`;
DROP TEMPORARY TABLE `_plans_regroupes`;

-- Licences et équipements attribués à une direction : attribués à son département
UPDATE `license_assignments` l JOIN `directions` d ON d.`id` = l.`direction_id`
  SET l.`department_id` = d.`department_id`, l.`target` = 'DEPARTEMENT'
  WHERE l.`target` = 'DIRECTION';
UPDATE `equipment_assignments` SET `target` = 'DEPARTEMENT' WHERE `target` = 'DIRECTION';

-- ---------------------------------------------------------------------
-- 3. Structure : suppression de la direction
-- ---------------------------------------------------------------------
ALTER TABLE `allocation_plans` DROP FOREIGN KEY `allocation_plans_direction_id_fkey`;
ALTER TABLE `beneficiaries` DROP FOREIGN KEY `beneficiaries_direction_id_fkey`;
ALTER TABLE `directions` DROP FOREIGN KEY `directions_department_id_fkey`;
ALTER TABLE `equipment_assignments` DROP FOREIGN KEY `equipment_assignments_direction_id_fkey`;
ALTER TABLE `license_assignments` DROP FOREIGN KEY `license_assignments_direction_id_fkey`;
ALTER TABLE `stock_movements` DROP FOREIGN KEY `stock_movements_direction_id_fkey`;
ALTER TABLE `units` DROP FOREIGN KEY `units_direction_id_fkey`;

DROP INDEX `allocation_plans_direction_id_idx` ON `allocation_plans`;
DROP INDEX `allocation_plans_year_article_id_direction_id_key` ON `allocation_plans`;
DROP INDEX `allocation_plans_year_direction_id_idx` ON `allocation_plans`;
DROP INDEX `beneficiaries_direction_id_idx` ON `beneficiaries`;
DROP INDEX `equipment_assignments_direction_id_idx` ON `equipment_assignments`;
DROP INDEX `license_assignments_direction_id_idx` ON `license_assignments`;
DROP INDEX `stock_movements_direction_id_idx` ON `stock_movements`;
DROP INDEX `units_direction_id_idx` ON `units`;
DROP INDEX `units_direction_id_name_key` ON `units`;

ALTER TABLE `allocation_plans` DROP COLUMN `direction_id`, MODIFY `department_id` CHAR(36) NOT NULL;
ALTER TABLE `beneficiaries` DROP COLUMN `direction_id`;
ALTER TABLE `equipment_assignments` DROP COLUMN `direction_id`,
    MODIFY `target` ENUM('AGENT', 'DEPARTEMENT', 'SERVICE', 'LIEU') NOT NULL;
ALTER TABLE `license_assignments` DROP COLUMN `direction_id`,
    MODIFY `target` ENUM('AGENT', 'DEPARTEMENT', 'SERVICE', 'POSTE') NOT NULL;
ALTER TABLE `stock_movements` DROP COLUMN `direction_id`;
ALTER TABLE `units` DROP COLUMN `direction_id`, MODIFY `department_id` CHAR(36) NOT NULL;

DROP TABLE `directions`;

CREATE INDEX `allocation_plans_year_department_id_idx` ON `allocation_plans`(`year`, `department_id`);
CREATE INDEX `allocation_plans_department_id_idx` ON `allocation_plans`(`department_id`);
CREATE UNIQUE INDEX `allocation_plans_year_article_id_department_id_key` ON `allocation_plans`(`year`, `article_id`, `department_id`);
CREATE INDEX `license_assignments_department_id_idx` ON `license_assignments`(`department_id`);
CREATE INDEX `units_department_id_idx` ON `units`(`department_id`);
CREATE UNIQUE INDEX `units_department_id_name_key` ON `units`(`department_id`, `name`);

ALTER TABLE `units` ADD CONSTRAINT `units_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `allocation_plans` ADD CONSTRAINT `allocation_plans_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------------------------------------------------------------------
-- 4. Règles d'intégrité sur trois niveaux
-- ---------------------------------------------------------------------
-- Sortie : agent, département, service ou lieu, toujours rattachée à un département
ALTER TABLE `stock_movements`
  ADD CONSTRAINT `stock_movements_sortie_chk` CHECK (
    `type` <> 'SORTIE' OR (
      `department_id` IS NOT NULL
      AND (`beneficiary_id` IS NULL OR (`unit_id` IS NOT NULL AND `service_id` IS NOT NULL))
      AND (`service_id` IS NULL OR `unit_id` IS NOT NULL)
      AND `reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`reason`)) > 0
    )
  );

ALTER TABLE `license_assignments`
  ADD CONSTRAINT `license_assignments_target_chk` CHECK (
       (`target` = 'AGENT'       AND `beneficiary_id` IS NOT NULL AND `department_id` IS NULL AND `service_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'DEPARTEMENT' AND `department_id` IS NOT NULL AND `beneficiary_id` IS NULL AND `service_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'SERVICE'     AND `service_id` IS NOT NULL AND `beneficiary_id` IS NULL AND `department_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'POSTE'       AND `device` IS NOT NULL AND `beneficiary_id` IS NULL AND `department_id` IS NULL AND `service_id` IS NULL)
  );

ALTER TABLE `equipment_assignments`
  ADD CONSTRAINT `equipment_assignments_target_chk` CHECK (
    (`target` = 'AGENT' AND `beneficiary_id` IS NOT NULL AND `unit_id` IS NOT NULL AND `service_id` IS NOT NULL)
    OR (`target` = 'DEPARTEMENT' AND `beneficiary_id` IS NULL)
    OR (`target` = 'SERVICE' AND `beneficiary_id` IS NULL AND `unit_id` IS NOT NULL AND `service_id` IS NOT NULL)
    OR (`target` = 'LIEU' AND `beneficiary_id` IS NULL AND `location` IS NOT NULL AND CHAR_LENGTH(TRIM(`location`)) > 0)
  );

CREATE PROCEDURE `gestock_check_org_hierarchy`(
  IN p_department CHAR(36), IN p_unit CHAR(36), IN p_service CHAR(36)
)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM `units` WHERE `id` = p_unit AND `department_id` = p_department) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] L''unité n''appartient pas au département choisi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM `services` WHERE `id` = p_service AND `unit_id` = p_unit) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] Le service n''appartient pas à l''unité choisie';
  END IF;
END;

CREATE TRIGGER `trg_beneficiaries_hierarchy_insert`
BEFORE INSERT ON `beneficiaries`
FOR EACH ROW
BEGIN
  CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
END;

CREATE TRIGGER `trg_beneficiaries_hierarchy_update`
BEFORE UPDATE ON `beneficiaries`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id` AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id`) THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END;

CREATE TRIGGER `trg_movements_hierarchy`
BEFORE INSERT ON `stock_movements`
FOR EACH ROW
BEGIN
  IF NEW.`type` = 'SORTIE' AND NEW.`department_id` IS NOT NULL
     AND NEW.`unit_id` IS NOT NULL AND NEW.`service_id` IS NOT NULL THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END;

CREATE TRIGGER `trg_units_parent`
BEFORE UPDATE ON `units`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id`)
     AND (EXISTS (SELECT 1 FROM `services` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `beneficiaries` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `unit_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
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
  IF NOT (NEW.`number` <=> OLD.`number` AND NEW.`type` <=> OLD.`type` AND NEW.`budget` <=> OLD.`budget`
      AND NEW.`movement_date` <=> OLD.`movement_date` AND NEW.`supplier_id` <=> OLD.`supplier_id`
      AND NEW.`invoice_number` <=> OLD.`invoice_number` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location` AND NEW.`purchase_order_id` <=> OLD.`purchase_order_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;

CREATE TRIGGER `trg_equipment_assignments_protect`
BEFORE UPDATE ON `equipment_assignments`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'AFFECTE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_CLOSE] Cette affectation est close : elle ne peut plus être modifiée';
  END IF;
  IF NOT (NEW.`article_id` <=> OLD.`article_id` AND NEW.`exit_movement_id` <=> OLD.`exit_movement_id`
      AND NEW.`target` <=> OLD.`target` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location`
      AND NEW.`assigned_at` <=> OLD.`assigned_at` AND NEW.`assigned_by_id` <=> OLD.`assigned_by_id`
      AND NEW.`previous_id` <=> OLD.`previous_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_IMMUABLE] Le destinataire d''une affectation ne se modifie pas : réaffectez l''équipement';
  END IF;
END;
