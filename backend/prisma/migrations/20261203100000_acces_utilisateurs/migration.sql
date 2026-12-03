-- =====================================================================
-- Accès par utilisateur : exceptions de droits par rapport au rôle et
-- espaces budgétaires accessibles (BI, BE ou les deux).
-- =====================================================================

-- AlterTable
ALTER TABLE `users` ADD COLUMN `access_be` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `access_bi` BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE `user_permission_overrides` (
    `user_id` CHAR(36) NOT NULL,
    `permission_id` CHAR(36) NOT NULL,
    `granted` BOOLEAN NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `user_permission_overrides_permission_id_idx`(`permission_id`),
    INDEX `user_permission_overrides_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`user_id`, `permission_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `user_permission_overrides` ADD CONSTRAINT `user_permission_overrides_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;


-- Au moins un espace budgétaire accessible
ALTER TABLE `users` ADD CONSTRAINT `users_budget_access_chk` CHECK (`access_bi` OR `access_be`);
