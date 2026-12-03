-- =====================================================================
-- Achats : commandes fournisseurs, lignes, réceptions par bons d'entrée.
-- =====================================================================

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `purchase_order_id` CHAR(36) NULL;

-- CreateTable
CREATE TABLE `purchase_orders` (
    `id` CHAR(36) NOT NULL,
    `number` VARCHAR(30) NOT NULL,
    `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `order_date` DATETIME(3) NOT NULL,
    `expected_date` DATE NULL,
    `reference` VARCHAR(100) NULL,
    `note` TEXT NULL,
    `status` ENUM('OUVERTE', 'SOLDEE', 'ANNULEE') NOT NULL DEFAULT 'OUVERTE',
    `closed_at` DATETIME(3) NULL,
    `closed_reason` TEXT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `closed_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `purchase_orders_number_key`(`number`),
    INDEX `purchase_orders_budget_status_idx`(`budget`, `status`),
    INDEX `purchase_orders_supplier_id_idx`(`supplier_id`),
    INDEX `purchase_orders_created_by_id_idx`(`created_by_id`),
    INDEX `purchase_orders_closed_by_id_idx`(`closed_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_order_lines` (
    `id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unit_price` DECIMAL(14, 2) NULL,

    INDEX `purchase_order_lines_article_id_idx`(`article_id`),
    UNIQUE INDEX `purchase_order_lines_order_id_article_id_key`(`order_id`, `article_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `stock_movements_purchase_order_id_idx` ON `stock_movements`(`purchase_order_id`);

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_orders` ADD CONSTRAINT `purchase_orders_closed_by_id_fkey` FOREIGN KEY (`closed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_order_lines` ADD CONSTRAINT `purchase_order_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `purchase_orders`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `purchase_order_lines` ADD CONSTRAINT `purchase_order_lines_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;



ALTER TABLE `purchase_order_lines`
  ADD CONSTRAINT `purchase_order_lines_quantity_chk` CHECK (`quantity` > 0),
  ADD CONSTRAINT `purchase_order_lines_price_chk` CHECK (`unit_price` IS NULL OR `unit_price` >= 0);
ALTER TABLE `purchase_orders`
  ADD CONSTRAINT `purchase_orders_closed_chk` CHECK (
    (`status` = 'OUVERTE' AND `closed_at` IS NULL) OR
    (`status` <> 'OUVERTE' AND `closed_at` IS NOT NULL AND `closed_by_id` IS NOT NULL AND `closed_reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`closed_reason`)) > 0)
  );
-- Seule une entrée réceptionne une commande
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_purchase_order_chk` CHECK (`purchase_order_id` IS NULL OR `type` = 'ENTREE');

CREATE TRIGGER `trg_purchase_orders_no_delete`
BEFORE DELETE ON `purchase_orders`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[COMMANDE_IMMUABLE] Une commande ne se supprime pas : soldez-la ou annulez-la';
END;

CREATE TRIGGER `trg_purchase_order_lines_no_delete`
BEFORE DELETE ON `purchase_order_lines`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[COMMANDE_IMMUABLE] Une ligne de commande ne se supprime pas';
END;

-- La commande réceptionnée fait partie des données protégées du bon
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
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location` AND NEW.`purchase_order_id` <=> OLD.`purchase_order_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;
