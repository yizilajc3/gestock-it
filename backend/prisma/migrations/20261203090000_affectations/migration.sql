-- =====================================================================
-- Affectations : sorties vers un agent, une direction, un service ou un lieu ;
-- suivi nominatif des équipements durables (une ligne par unité sortie),
-- restitution (bon d'entrée de retour), rebut et réaffectation.
-- =====================================================================

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `location` VARCHAR(150) NULL;

-- CreateTable
CREATE TABLE `equipment_assignments` (
    `id` CHAR(36) NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `exit_movement_id` CHAR(36) NOT NULL,
    `serial_number` VARCHAR(100) NULL,
    `inventory_number` VARCHAR(50) NULL,
    `target` ENUM('AGENT', 'DIRECTION', 'SERVICE', 'LIEU') NOT NULL,
    `beneficiary_id` CHAR(36) NULL,
    `department_id` CHAR(36) NOT NULL,
    `direction_id` CHAR(36) NOT NULL,
    `unit_id` CHAR(36) NULL,
    `service_id` CHAR(36) NULL,
    `location` VARCHAR(150) NULL,
    `status` ENUM('AFFECTE', 'RESTITUE', 'REBUT', 'REAFFECTE', 'ANNULE') NOT NULL DEFAULT 'AFFECTE',
    `note` TEXT NULL,
    `assigned_at` DATETIME(3) NOT NULL,
    `assigned_by_id` CHAR(36) NOT NULL,
    `ended_at` DATETIME(3) NULL,
    `ended_by_id` CHAR(36) NULL,
    `end_reason` TEXT NULL,
    `return_movement_id` CHAR(36) NULL,
    `previous_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `equipment_assignments_previous_id_key`(`previous_id`),
    INDEX `equipment_assignments_status_article_id_idx`(`status`, `article_id`),
    INDEX `equipment_assignments_article_id_idx`(`article_id`),
    INDEX `equipment_assignments_exit_movement_id_idx`(`exit_movement_id`),
    INDEX `equipment_assignments_return_movement_id_idx`(`return_movement_id`),
    INDEX `equipment_assignments_beneficiary_id_idx`(`beneficiary_id`),
    INDEX `equipment_assignments_department_id_idx`(`department_id`),
    INDEX `equipment_assignments_direction_id_idx`(`direction_id`),
    INDEX `equipment_assignments_unit_id_idx`(`unit_id`),
    INDEX `equipment_assignments_service_id_idx`(`service_id`),
    INDEX `equipment_assignments_serial_number_idx`(`serial_number`),
    INDEX `equipment_assignments_inventory_number_idx`(`inventory_number`),
    INDEX `equipment_assignments_assigned_by_id_idx`(`assigned_by_id`),
    INDEX `equipment_assignments_ended_by_id_idx`(`ended_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_exit_movement_id_fkey` FOREIGN KEY (`exit_movement_id`) REFERENCES `stock_movements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_return_movement_id_fkey` FOREIGN KEY (`return_movement_id`) REFERENCES `stock_movements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_beneficiary_id_fkey` FOREIGN KEY (`beneficiary_id`) REFERENCES `beneficiaries`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_direction_id_fkey` FOREIGN KEY (`direction_id`) REFERENCES `directions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_assigned_by_id_fkey` FOREIGN KEY (`assigned_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_ended_by_id_fkey` FOREIGN KEY (`ended_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_previous_id_fkey` FOREIGN KEY (`previous_id`) REFERENCES `equipment_assignments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ---------------------------------------------------------------------
-- 1. Sortie : agent OU direction / service / lieu, toujours rattachée à une direction
-- ---------------------------------------------------------------------
ALTER TABLE `stock_movements` DROP CONSTRAINT `stock_movements_sortie_chk`;
ALTER TABLE `stock_movements`
  ADD CONSTRAINT `stock_movements_sortie_chk` CHECK (
    `type` <> 'SORTIE' OR (
      `department_id` IS NOT NULL AND `direction_id` IS NOT NULL
      AND (`beneficiary_id` IS NULL OR (`unit_id` IS NOT NULL AND `service_id` IS NOT NULL))
      AND (`service_id` IS NULL OR `unit_id` IS NOT NULL)
      AND `reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`reason`)) > 0
    )
  ),
  -- Le lieu ne concerne que les sorties
  ADD CONSTRAINT `stock_movements_location_chk` CHECK (`location` IS NULL OR (`type` = 'SORTIE' AND CHAR_LENGTH(TRIM(`location`)) > 0));

-- Le lieu fait partie des données d'origine protégées
DROP TRIGGER IF EXISTS `trg_movements_protect`;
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
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;

-- ---------------------------------------------------------------------
-- 2. Affectations d'équipements : cohérence du destinataire et du statut
-- ---------------------------------------------------------------------
ALTER TABLE `equipment_assignments`
  ADD CONSTRAINT `equipment_assignments_target_chk` CHECK (
    (`target` = 'AGENT' AND `beneficiary_id` IS NOT NULL AND `unit_id` IS NOT NULL AND `service_id` IS NOT NULL)
    OR (`target` = 'DIRECTION' AND `beneficiary_id` IS NULL)
    OR (`target` = 'SERVICE' AND `beneficiary_id` IS NULL AND `unit_id` IS NOT NULL AND `service_id` IS NOT NULL)
    OR (`target` = 'LIEU' AND `beneficiary_id` IS NULL AND `location` IS NOT NULL AND CHAR_LENGTH(TRIM(`location`)) > 0)
  ),
  ADD CONSTRAINT `equipment_assignments_status_chk` CHECK (
    (`status` = 'AFFECTE' AND `ended_at` IS NULL AND `ended_by_id` IS NULL AND `return_movement_id` IS NULL)
    OR (`status` <> 'AFFECTE' AND `ended_at` IS NOT NULL AND `ended_by_id` IS NOT NULL
        AND `end_reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`end_reason`)) > 0
        AND (`status` = 'RESTITUE') = (`return_movement_id` IS NOT NULL))
  ),
  ADD CONSTRAINT `equipment_assignments_dates_chk` CHECK (`ended_at` IS NULL OR `ended_at` >= `assigned_at`);

CREATE TRIGGER `trg_equipment_assignments_no_delete`
BEFORE DELETE ON `equipment_assignments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_IMMUABLE] Une affectation ne peut pas être supprimée : restituez-la, réaffectez-la ou mettez-la au rebut';
END;

-- Une affectation close est figée ; une affectation en cours ne change que d'identification ou se clôt
CREATE TRIGGER `trg_equipment_assignments_protect`
BEFORE UPDATE ON `equipment_assignments`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'AFFECTE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_CLOSE] Cette affectation est close : elle ne peut plus être modifiée';
  END IF;
  IF NOT (NEW.`article_id` <=> OLD.`article_id` AND NEW.`exit_movement_id` <=> OLD.`exit_movement_id`
      AND NEW.`target` <=> OLD.`target` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id` AND NEW.`direction_id` <=> OLD.`direction_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location`
      AND NEW.`assigned_at` <=> OLD.`assigned_at` AND NEW.`assigned_by_id` <=> OLD.`assigned_by_id`
      AND NEW.`previous_id` <=> OLD.`previous_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_IMMUABLE] Le destinataire d''une affectation ne se modifie pas : réaffectez l''équipement';
  END IF;
END;

-- ---------------------------------------------------------------------
-- 3. Reprise de l'historique : une affectation par unité durable déjà sortie
-- ---------------------------------------------------------------------
INSERT INTO `equipment_assignments` (
  `id`, `article_id`, `exit_movement_id`, `target`, `beneficiary_id`, `department_id`, `direction_id`, `unit_id`, `service_id`,
  `status`, `note`, `assigned_at`, `assigned_by_id`, `created_at`, `updated_at`
)
WITH RECURSIVE `seq` (`n`) AS (SELECT 1 UNION ALL SELECT `n` + 1 FROM `seq` WHERE `n` < 10000)
SELECT UUID(), i.`article_id`, m.`id`, 'AGENT', m.`beneficiary_id`, m.`department_id`, m.`direction_id`, m.`unit_id`, m.`service_id`,
       'AFFECTE', 'Reprise des sorties antérieures au suivi des équipements', m.`movement_date`, m.`created_by_id`, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
  FROM `stock_movement_items` i
  JOIN `stock_movements` m ON m.`id` = i.`movement_id`
  JOIN `articles` a ON a.`id` = i.`article_id`
  JOIN `seq` s ON s.`n` <= i.`quantity`
 WHERE m.`type` = 'SORTIE' AND m.`status` = 'VALIDE' AND a.`nature` = 'DURABLE';
