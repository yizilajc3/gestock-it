-- =====================================================================
-- Équipements : agent responsable, garantie, état au retour.
-- Licences : poste lié au registre des équipements, historique des renouvellements.
-- =====================================================================

-- AlterTable
ALTER TABLE `equipment_assignments` ADD COLUMN `responsible_id` CHAR(36) NULL,
    ADD COLUMN `return_condition` ENUM('BON', 'USAGE', 'DEFECTUEUX') NULL,
    ADD COLUMN `warranty_until` DATE NULL;

-- AlterTable
ALTER TABLE `license_assignments` ADD COLUMN `equipment_id` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `license_renewals` (
    `id` CHAR(36) NOT NULL,
    `license_id` CHAR(36) NOT NULL,
    `previous_expiry` DATE NULL,
    `new_expiry` DATE NOT NULL,
    `cost` DECIMAL(14, 2) NULL,
    `contract_ref` VARCHAR(100) NULL,
    `renewed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `renewed_by_id` CHAR(36) NOT NULL,

    INDEX `license_renewals_license_id_renewed_at_idx`(`license_id`, `renewed_at`),
    INDEX `license_renewals_renewed_by_id_idx`(`renewed_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `equipment_assignments_responsible_id_idx` ON `equipment_assignments`(`responsible_id`);

-- CreateIndex
CREATE INDEX `license_assignments_equipment_id_idx` ON `license_assignments`(`equipment_id`);

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_equipment_id_fkey` FOREIGN KEY (`equipment_id`) REFERENCES `equipment_assignments`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `equipment_assignments` ADD CONSTRAINT `equipment_assignments_responsible_id_fkey` FOREIGN KEY (`responsible_id`) REFERENCES `beneficiaries`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_renewals` ADD CONSTRAINT `license_renewals_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_renewals` ADD CONSTRAINT `license_renewals_renewed_by_id_fkey` FOREIGN KEY (`renewed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Historique des renouvellements : ni modifié ni supprimé
CREATE TRIGGER `trg_license_renewals_no_update`
BEFORE UPDATE ON `license_renewals`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[RENOUVELLEMENT_IMMUABLE] Un renouvellement enregistré ne se modifie pas';
END;

CREATE TRIGGER `trg_license_renewals_no_delete`
BEFORE DELETE ON `license_renewals`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[RENOUVELLEMENT_IMMUABLE] Un renouvellement enregistré ne se supprime pas';
END;

ALTER TABLE `license_renewals` ADD CONSTRAINT `license_renewals_cost_chk` CHECK (`cost` IS NULL OR `cost` >= 0);
