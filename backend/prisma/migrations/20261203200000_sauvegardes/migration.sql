-- CreateTable
CREATE TABLE `backup_runs` (
    `id` CHAR(36) NOT NULL,
    `trigger` ENUM('AUTOMATIQUE', 'MANUELLE') NOT NULL,
    `status` ENUM('EN_COURS', 'REUSSIE', 'ECHEC') NOT NULL DEFAULT 'EN_COURS',
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finished_at` DATETIME(3) NULL,
    `file_name` VARCHAR(200) NULL,
    `size_bytes` BIGINT NULL,
    `uploads_file` VARCHAR(200) NULL,
    `sha256` CHAR(64) NULL,
    `message` TEXT NULL,
    `triggered_by_id` CHAR(36) NULL,

    INDEX `backup_runs_started_at_idx`(`started_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `backup_runs` ADD CONSTRAINT `backup_runs_triggered_by_id_fkey` FOREIGN KEY (`triggered_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE RESTRICT;

