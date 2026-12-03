-- =====================================================================
-- Valorisation : coût unitaire du stock initial, enveloppes budgétaires par exercice.
-- =====================================================================

-- AlterTable
ALTER TABLE `articles` ADD COLUMN `initial_unit_cost` DECIMAL(14, 2) NULL;

-- CreateTable
CREATE TABLE `budget_envelopes` (
    `id` CHAR(36) NOT NULL,
    `year` INTEGER NOT NULL,
    `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NOT NULL,
    `amount` DECIMAL(16, 2) NOT NULL,
    `note` TEXT NULL,
    `updated_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `budget_envelopes_updated_by_id_idx`(`updated_by_id`),
    UNIQUE INDEX `budget_envelopes_year_budget_key`(`year`, `budget`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `budget_envelopes` ADD CONSTRAINT `budget_envelopes_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE `articles` ADD CONSTRAINT `articles_initial_unit_cost_chk` CHECK (`initial_unit_cost` IS NULL OR `initial_unit_cost` >= 0);
ALTER TABLE `budget_envelopes` ADD CONSTRAINT `budget_envelopes_amount_chk` CHECK (`amount` >= 0);
