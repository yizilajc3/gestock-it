-- =====================================================================
-- GESTOCK IT - Plan d'affectation (prévu) par exercice, article et direction
--   Le « fait » se calcule depuis les sorties validées vers la direction :
--   rien n'est stocké en double.
-- =====================================================================

-- AlterTable
ALTER TABLE `audit_logs` MODIFY `category` ENUM('AUTHENTIFICATION', 'UTILISATEUR', 'ORGANISATION', 'REFERENTIEL', 'ARTICLE', 'MOUVEMENT', 'ALERTE', 'PARAMETRE', 'RAPPORT', 'SYSTEME', 'AFFECTATION') NOT NULL;

-- CreateTable
CREATE TABLE `allocation_plans` (
    `id` CHAR(36) NOT NULL,
    `year` INTEGER NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `direction_id` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `observation` TEXT NULL,
    `created_by_id` CHAR(36) NULL,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `allocation_plans_year_direction_id_idx`(`year`, `direction_id`),
    INDEX `allocation_plans_article_id_idx`(`article_id`),
    INDEX `allocation_plans_direction_id_idx`(`direction_id`),
    UNIQUE INDEX `allocation_plans_year_article_id_direction_id_key`(`year`, `article_id`, `direction_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `allocation_plans` ADD CONSTRAINT `allocation_plans_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `allocation_plans` ADD CONSTRAINT `allocation_plans_direction_id_fkey` FOREIGN KEY (`direction_id`) REFERENCES `directions`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `allocation_plans` ADD CONSTRAINT `allocation_plans_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `allocation_plans` ADD CONSTRAINT `allocation_plans_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;


-- Quantité prévue strictement positive
ALTER TABLE `allocation_plans`
  ADD CONSTRAINT `allocation_plans_quantity_chk` CHECK (`quantity` > 0),
  ADD CONSTRAINT `allocation_plans_year_chk` CHECK (`year` BETWEEN 2000 AND 2100);

-- Permission de gestion du plan : Super Administrateur et GESMAT
INSERT INTO `permissions` (`id`, `code`, `module`, `description`)
VALUES (UUID(), 'allocations.manage', 'Affectations', 'Gérer le plan d''affectation (prévu par direction)')
ON DUPLICATE KEY UPDATE `module` = VALUES(`module`), `description` = VALUES(`description`);

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, UTC_TIMESTAMP(3)
  FROM `roles` r JOIN `permissions` p ON p.`code` = 'allocations.manage'
 WHERE r.`code` IN ('SUPER_ADMIN', 'GESMAT');
