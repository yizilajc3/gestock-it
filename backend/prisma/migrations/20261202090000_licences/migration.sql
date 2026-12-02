-- =====================================================================
-- GESTOCK IT - Licences d'applications
--   Registre (clé chiffrée), attributions (agent, direction, service, poste),
--   alerte d'expiration des abonnements (90 jours avant par défaut).
-- =====================================================================

-- AlterTable
ALTER TABLE `alert_logs` ADD COLUMN `license_id` CHAR(36) NULL,
    MODIFY `type` ENUM('STOCK_FAIBLE', 'RUPTURE', 'FORTE_CONSOMMATION', 'RAPPORT_PERIODIQUE', 'LICENCE_EXPIRATION') NOT NULL;

-- AlterTable
ALTER TABLE `alert_rules` MODIFY `type` ENUM('STOCK_FAIBLE', 'RUPTURE', 'FORTE_CONSOMMATION', 'RAPPORT_PERIODIQUE', 'LICENCE_EXPIRATION') NOT NULL;

-- AlterTable
ALTER TABLE `audit_logs` MODIFY `action` ENUM('CONNEXION', 'DECONNEXION', 'ECHEC_CONNEXION', 'CHANGEMENT_MOT_DE_PASSE', 'CREATION', 'MODIFICATION', 'ACTIVATION', 'DESACTIVATION', 'SUPPRESSION', 'ENTREE_STOCK', 'SORTIE_STOCK', 'REGULARISATION', 'ANNULATION', 'MODIFICATION_PARAMETRES', 'EXPORT', 'ENVOI_EMAIL', 'CONSULTATION') NOT NULL,
    MODIFY `category` ENUM('AUTHENTIFICATION', 'UTILISATEUR', 'ORGANISATION', 'REFERENTIEL', 'ARTICLE', 'MOUVEMENT', 'ALERTE', 'PARAMETRE', 'RAPPORT', 'SYSTEME', 'AFFECTATION', 'LICENCE') NOT NULL;

-- AlterTable
ALTER TABLE `notifications` MODIFY `alert_type` ENUM('STOCK_FAIBLE', 'RUPTURE', 'FORTE_CONSOMMATION', 'RAPPORT_PERIODIQUE', 'LICENCE_EXPIRATION') NULL;

-- CreateTable
CREATE TABLE `software_licenses` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `software` VARCHAR(150) NOT NULL,
    `publisher` VARCHAR(150) NULL,
    `version` VARCHAR(50) NULL,
    `type` ENUM('PERPETUELLE', 'ABONNEMENT') NOT NULL,
    `seats` INTEGER NOT NULL,
    `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NOT NULL,
    `purchase_date` DATE NULL,
    `start_date` DATE NULL,
    `expiry_date` DATE NULL,
    `cost` DECIMAL(14, 2) NULL,
    `supplier_id` CHAR(36) NULL,
    `contract_ref` VARCHAR(100) NULL,
    `key_encrypted` TEXT NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIF', 'INACTIF') NOT NULL DEFAULT 'ACTIF',
    `created_by_id` CHAR(36) NULL,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `software_licenses_code_key`(`code`),
    INDEX `software_licenses_budget_status_idx`(`budget`, `status`),
    INDEX `software_licenses_expiry_date_idx`(`expiry_date`),
    INDEX `software_licenses_software_idx`(`software`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `license_assignments` (
    `id` CHAR(36) NOT NULL,
    `license_id` CHAR(36) NOT NULL,
    `target` ENUM('AGENT', 'DIRECTION', 'SERVICE', 'POSTE') NOT NULL,
    `beneficiary_id` CHAR(36) NULL,
    `direction_id` CHAR(36) NULL,
    `service_id` CHAR(36) NULL,
    `device` VARCHAR(100) NULL,
    `seats` INTEGER NOT NULL DEFAULT 1,
    `note` TEXT NULL,
    `assigned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `assigned_by_id` CHAR(36) NOT NULL,
    `released_at` DATETIME(3) NULL,
    `released_by_id` CHAR(36) NULL,
    `release_reason` TEXT NULL,

    INDEX `license_assignments_license_id_released_at_idx`(`license_id`, `released_at`),
    INDEX `license_assignments_beneficiary_id_idx`(`beneficiary_id`),
    INDEX `license_assignments_direction_id_idx`(`direction_id`),
    INDEX `license_assignments_service_id_idx`(`service_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `alert_logs_license_id_idx` ON `alert_logs`(`license_id`);

-- AddForeignKey
ALTER TABLE `software_licenses` ADD CONSTRAINT `software_licenses_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `software_licenses` ADD CONSTRAINT `software_licenses_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `software_licenses` ADD CONSTRAINT `software_licenses_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_beneficiary_id_fkey` FOREIGN KEY (`beneficiary_id`) REFERENCES `beneficiaries`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_direction_id_fkey` FOREIGN KEY (`direction_id`) REFERENCES `directions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_assigned_by_id_fkey` FOREIGN KEY (`assigned_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `license_assignments` ADD CONSTRAINT `license_assignments_released_by_id_fkey` FOREIGN KEY (`released_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `alert_logs` ADD CONSTRAINT `alert_logs_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;


-- Règles de données
ALTER TABLE `software_licenses`
  ADD CONSTRAINT `software_licenses_seats_chk` CHECK (`seats` > 0),
  ADD CONSTRAINT `software_licenses_cost_chk` CHECK (`cost` IS NULL OR `cost` >= 0),
  ADD CONSTRAINT `software_licenses_subscription_chk` CHECK (`type` <> 'ABONNEMENT' OR `expiry_date` IS NOT NULL),
  ADD CONSTRAINT `software_licenses_dates_chk` CHECK (`start_date` IS NULL OR `expiry_date` IS NULL OR `expiry_date` >= `start_date`);

ALTER TABLE `license_assignments`
  ADD CONSTRAINT `license_assignments_seats_chk` CHECK (`seats` > 0),
  -- Une cible et une seule, cohérente avec le type d'attribution
  ADD CONSTRAINT `license_assignments_target_chk` CHECK (
       (`target` = 'AGENT'     AND `beneficiary_id` IS NOT NULL AND `direction_id` IS NULL AND `service_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'DIRECTION' AND `direction_id` IS NOT NULL AND `beneficiary_id` IS NULL AND `service_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'SERVICE'   AND `service_id` IS NOT NULL AND `beneficiary_id` IS NULL AND `direction_id` IS NULL AND `device` IS NULL)
    OR (`target` = 'POSTE'     AND `device` IS NOT NULL AND `beneficiary_id` IS NULL AND `direction_id` IS NULL AND `service_id` IS NULL)
  ),
  ADD CONSTRAINT `license_assignments_release_chk` CHECK (`released_at` IS NULL OR `released_at` >= `assigned_at`);

-- Une attribution n'est jamais supprimée : elle est libérée (historique)
CREATE TRIGGER `trg_license_assignments_no_delete`
BEFORE DELETE ON `license_assignments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[ATTRIBUTION_IMMUABLE] Une attribution de licence ne peut pas être supprimée : libérez-la';
END;

-- Permissions : consultation pour tous, gestion et consultation des clés pour le Super Admin et le GESMAT
INSERT INTO `permissions` (`id`, `code`, `module`, `description`) VALUES
  (UUID(), 'licenses.view', 'Licences', 'Consulter le registre des licences et leurs attributions'),
  (UUID(), 'licenses.manage', 'Licences', 'Gérer les licences et leurs attributions'),
  (UUID(), 'licenses.keys', 'Licences', 'Afficher les clés de licence (consultation tracée)')
ON DUPLICATE KEY UPDATE `module` = VALUES(`module`), `description` = VALUES(`description`);

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, UTC_TIMESTAMP(3)
  FROM `roles` r JOIN `permissions` p
 WHERE (p.`code` = 'licenses.view')
    OR (p.`code` IN ('licenses.manage', 'licenses.keys') AND r.`code` IN ('SUPER_ADMIN', 'GESMAT'));

-- Règle d'alerte : abonnements à renouveler (90 jours avant l'échéance)
INSERT INTO `alert_rules` (`id`, `type`, `name`, `description`, `enabled`, `notify_in_app`, `notify_email`, `cron_schedule`, `parameters`, `email_recipients`, `created_at`, `updated_at`)
VALUES (UUID(), 'LICENCE_EXPIRATION', 'Licence à renouveler',
        'Abonnements dont la date d’expiration approche (ou est dépassée).', 1, 1, 1, '0 7 * * *',
        '{"daysBefore": 90}', '[]', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `name` = `name`;
