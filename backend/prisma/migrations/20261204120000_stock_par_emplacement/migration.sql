-- =====================================================================
-- Phase 7 : stock par emplacement et transferts entre emplacements
--  - stock_location_balances : stock d'un article dans chaque emplacement
--    (somme = stock_balances.quantity), tenu uniquement par les triggers ;
--  - chaque ligne de mouvement porte son emplacement ;
--  - stock_transfers : bons de transfert (le stock total ne change pas).
-- =====================================================================

-- AlterTable
ALTER TABLE `audit_logs` MODIFY `action` ENUM('CONNEXION', 'DECONNEXION', 'ECHEC_CONNEXION', 'CHANGEMENT_MOT_DE_PASSE', 'CREATION', 'MODIFICATION', 'ACTIVATION', 'DESACTIVATION', 'SUPPRESSION', 'ENTREE_STOCK', 'SORTIE_STOCK', 'REGULARISATION', 'ANNULATION', 'MODIFICATION_PARAMETRES', 'EXPORT', 'ENVOI_EMAIL', 'CONSULTATION', 'TRANSFERT') NOT NULL;

-- AlterTable
ALTER TABLE `stock_movement_items` ADD COLUMN `location_id` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `storage_locations` ADD COLUMN `is_default` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `stock_location_balances` (
    `article_id` CHAR(36) NOT NULL,
    `location_id` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_location_balances_location_id_idx`(`location_id`),
    PRIMARY KEY (`article_id`, `location_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfers` (
    `id` CHAR(36) NOT NULL,
    `number` VARCHAR(30) NOT NULL,
    `status` ENUM('VALIDE', 'ANNULE') NOT NULL DEFAULT 'VALIDE',
    `budget` ENUM('INVESTISSEMENT', 'EXPLOITATION') NOT NULL,
    `transfer_date` DATETIME(3) NOT NULL,
    `from_location_id` CHAR(36) NOT NULL,
    `to_location_id` CHAR(36) NOT NULL,
    `reason` TEXT NULL,
    `observation` TEXT NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cancelled_by_id` CHAR(36) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `cancel_reason` TEXT NULL,

    UNIQUE INDEX `stock_transfers_number_key`(`number`),
    INDEX `stock_transfers_budget_status_transfer_date_idx`(`budget`, `status`, `transfer_date`),
    INDEX `stock_transfers_transfer_date_idx`(`transfer_date`),
    INDEX `stock_transfers_from_location_id_idx`(`from_location_id`),
    INDEX `stock_transfers_to_location_id_idx`(`to_location_id`),
    INDEX `stock_transfers_created_by_id_idx`(`created_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_transfer_items` (
    `id` CHAR(36) NOT NULL,
    `transfer_id` CHAR(36) NOT NULL,
    `article_id` CHAR(36) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `from_before` INTEGER NOT NULL DEFAULT 0,
    `to_before` INTEGER NOT NULL DEFAULT 0,
    `observation` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_transfer_items_article_id_idx`(`article_id`),
    UNIQUE INDEX `stock_transfer_items_transfer_id_article_id_key`(`transfer_id`, `article_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `stock_movement_items_location_id_idx` ON `stock_movement_items`(`location_id`);

-- AddForeignKey
ALTER TABLE `stock_location_balances` ADD CONSTRAINT `stock_location_balances_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_location_balances` ADD CONSTRAINT `stock_location_balances_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `storage_locations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_movement_items` ADD CONSTRAINT `stock_movement_items_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `storage_locations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_from_location_id_fkey` FOREIGN KEY (`from_location_id`) REFERENCES `storage_locations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_to_location_id_fkey` FOREIGN KEY (`to_location_id`) REFERENCES `storage_locations`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_cancelled_by_id_fkey` FOREIGN KEY (`cancelled_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_transfer_id_fkey` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfers`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ---------------------------------------------------------------------
-- Contraintes
-- ---------------------------------------------------------------------
ALTER TABLE `stock_location_balances` ADD CONSTRAINT `stock_location_balances_quantity_chk` CHECK (`quantity` >= 0);
ALTER TABLE `stock_transfer_items` ADD CONSTRAINT `stock_transfer_items_quantity_chk` CHECK (`quantity` > 0);
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_locations_chk` CHECK (`from_location_id` <> `to_location_id`);
ALTER TABLE `stock_transfers` ADD CONSTRAINT `stock_transfers_cancel_chk` CHECK (
  `status` = 'VALIDE' OR (`cancelled_at` IS NOT NULL AND `cancelled_by_id` IS NOT NULL
                          AND `cancel_reason` IS NOT NULL AND CHAR_LENGTH(TRIM(`cancel_reason`)) > 0)
);

-- ---------------------------------------------------------------------
-- Emplacement par défaut : le plus utilisé par les articles, sinon le
-- premier actif, sinon un « Magasin principal » créé pour l'occasion.
-- ---------------------------------------------------------------------
INSERT INTO `storage_locations` (`id`, `name`, `description`, `status`, `is_default`, `created_at`, `updated_at`)
SELECT UUID(), 'Magasin principal', 'Emplacement par défaut créé lors de la mise en place du stock par emplacement', 'ACTIF', 0, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)
  FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `storage_locations` WHERE `status` = 'ACTIF');

UPDATE `storage_locations` s
  JOIN (
    SELECT l.`id`
      FROM `storage_locations` l
      LEFT JOIN `articles` a ON a.`storage_location_id` = l.`id`
     WHERE l.`status` = 'ACTIF'
     GROUP BY l.`id`, l.`name`
     ORDER BY COUNT(a.`id`) DESC, l.`name`
     LIMIT 1
  ) d ON d.`id` = s.`id`
   SET s.`is_default` = 1;

-- ---------------------------------------------------------------------
-- Reprise de l'existant : tout le stock actuel d'un article est dans son
-- emplacement (ou l'emplacement par défaut) ; les lignes passées aussi.
-- ---------------------------------------------------------------------
INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
SELECT b.`article_id`,
       COALESCE(a.`storage_location_id`, (SELECT `id` FROM `storage_locations` WHERE `is_default` = 1 LIMIT 1)),
       b.`quantity`, UTC_TIMESTAMP(3)
  FROM `stock_balances` b JOIN `articles` a ON a.`id` = b.`article_id`
 WHERE b.`quantity` > 0;

-- Les lignes ne sont jamais modifiables (trigger) : levée temporaire du verrou
DROP TRIGGER IF EXISTS `trg_items_no_update`;
UPDATE `stock_movement_items` i JOIN `articles` a ON a.`id` = i.`article_id`
   SET i.`location_id` = COALESCE(a.`storage_location_id`, (SELECT `id` FROM `storage_locations` WHERE `is_default` = 1 LIMIT 1));

CREATE TRIGGER `trg_items_no_update`
BEFORE UPDATE ON `stock_movement_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation';
END;

-- ---------------------------------------------------------------------
-- Articles : le stock initial est placé dans l'emplacement de l'article
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_articles_create_balance`;
CREATE TRIGGER `trg_articles_create_balance`
AFTER INSERT ON `articles`
FOR EACH ROW
BEGIN
  DECLARE v_location CHAR(36) DEFAULT NULL;

  INSERT INTO `stock_balances` (`article_id`, `quantity`, `total_entries`, `total_exits`, `total_adjustments`, `updated_at`)
  VALUES (NEW.`id`, NEW.`initial_stock`, 0, 0, 0, UTC_TIMESTAMP(3));

  IF NEW.`initial_stock` > 0 THEN
    SET v_location = COALESCE(NEW.`storage_location_id`, (SELECT `id` FROM `storage_locations` WHERE `is_default` = 1 LIMIT 1));
    IF v_location IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[EMPLACEMENT_REQUIS] Aucun emplacement par défaut : choisissez l''emplacement de l''article';
    END IF;
    INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
    VALUES (NEW.`id`, v_location, NEW.`initial_stock`, UTC_TIMESTAMP(3));
  END IF;
END;

-- ---------------------------------------------------------------------
-- Lignes de mouvement : stock total ET stock de l'emplacement
-- (verrous toujours dans le même ordre : solde total, puis emplacement)
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_items_apply`;
CREATE TRIGGER `trg_items_apply`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW
BEGIN
  DECLARE v_type   VARCHAR(20);
  DECLARE v_status VARCHAR(20);
  DECLARE v_date   DATETIME(3);
  DECLARE v_number VARCHAR(30);
  DECLARE v_before INT DEFAULT NULL;
  DECLARE v_here   INT DEFAULT NULL;
  DECLARE v_delta  INT;
  DECLARE v_label  VARCHAR(300);
  DECLARE v_place  VARCHAR(150);
  DECLARE v_home   CHAR(36);
  DECLARE v_msg    VARCHAR(500);

  SELECT m.`type`, m.`status`, m.`movement_date`, m.`number`
    INTO v_type, v_status, v_date, v_number
    FROM `stock_movements` m WHERE m.`id` = NEW.`movement_id`;

  IF v_status <> 'VALIDE' THEN
    SET v_msg = CONCAT('GESTOCK[MOUVEMENT_ANNULE] Impossible d''ajouter une ligne au mouvement annulé ', v_number);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  IF v_type = 'ENTREE' AND NEW.`direction` <> 'ENTRANT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[SENS_INVALIDE] Une ligne d''entrée doit être de sens ENTRANT';
  END IF;
  IF v_type = 'SORTIE' AND NEW.`direction` <> 'SORTANT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[SENS_INVALIDE] Une ligne de sortie doit être de sens SORTANT';
  END IF;

  -- Emplacement : celui de la ligne, sinon celui de l'article, sinon le défaut
  IF NEW.`location_id` IS NULL THEN
    SELECT a.`storage_location_id` INTO v_home FROM `articles` a WHERE a.`id` = NEW.`article_id`;
    SET NEW.`location_id` = COALESCE(v_home, (SELECT `id` FROM `storage_locations` WHERE `is_default` = 1 LIMIT 1));
  END IF;
  IF NEW.`location_id` IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[EMPLACEMENT_REQUIS] Aucun emplacement pour cette ligne : définissez un emplacement par défaut';
  END IF;

  SET v_delta = IF(NEW.`direction` = 'ENTRANT', NEW.`quantity`, -NEW.`quantity`);

  -- Verrou exclusif de la ligne de solde : les sorties concurrentes du même
  -- article sont sérialisées, la seconde voit le stock déjà diminué.
  SELECT b.`quantity` INTO v_before
    FROM `stock_balances` b WHERE b.`article_id` = NEW.`article_id`
    FOR UPDATE;

  IF v_before IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[ARTICLE_INTROUVABLE] Article introuvable pour ce mouvement';
  END IF;

  IF v_before + v_delta < 0 THEN
    SELECT LEFT(a.`designation`, 150) INTO v_label FROM `articles` a WHERE a.`id` = NEW.`article_id`;
    SET v_msg = CONCAT('GESTOCK[STOCK_INSUFFISANT] Stock insuffisant pour ', v_label, ' : disponible ', v_before, ', demandé ', NEW.`quantity`);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  SELECT l.`quantity` INTO v_here
    FROM `stock_location_balances` l
   WHERE l.`article_id` = NEW.`article_id` AND l.`location_id` = NEW.`location_id`
     FOR UPDATE;

  IF COALESCE(v_here, 0) + v_delta < 0 THEN
    SELECT LEFT(a.`designation`, 120) INTO v_label FROM `articles` a WHERE a.`id` = NEW.`article_id`;
    SELECT LEFT(s.`name`, 120) INTO v_place FROM `storage_locations` s WHERE s.`id` = NEW.`location_id`;
    SET v_msg = CONCAT('GESTOCK[STOCK_INSUFFISANT] Stock insuffisant pour ', v_label, ' à l''emplacement ', v_place,
                       ' : disponible ', COALESCE(v_here, 0), ', demandé ', NEW.`quantity`);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  UPDATE `stock_balances` SET
    `quantity`          = `quantity` + v_delta,
    `total_entries`     = `total_entries`     + IF(v_type = 'ENTREE', NEW.`quantity`, 0),
    `total_exits`       = `total_exits`       + IF(v_type = 'SORTIE', NEW.`quantity`, 0),
    `total_adjustments` = `total_adjustments` + IF(v_type = 'REGULARISATION', v_delta, 0),
    `last_movement_at`  = GREATEST(COALESCE(`last_movement_at`, v_date), v_date),
    `updated_at`        = UTC_TIMESTAMP(3)
  WHERE `article_id` = NEW.`article_id`;

  -- (UPDATE puis INSERT : la contrainte CHECK s'évalue sur la ligne proposée à l'INSERT)
  IF v_here IS NULL THEN
    INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
    VALUES (NEW.`article_id`, NEW.`location_id`, v_delta, UTC_TIMESTAMP(3));
  ELSE
    UPDATE `stock_location_balances` SET `quantity` = `quantity` + v_delta, `updated_at` = UTC_TIMESTAMP(3)
     WHERE `article_id` = NEW.`article_id` AND `location_id` = NEW.`location_id`;
  END IF;

  -- Quantités avant / après calculées par la base, jamais fournies par le client
  SET NEW.`stock_before` = v_before;
  SET NEW.`stock_after`  = v_before + v_delta;
END;

DROP TRIGGER IF EXISTS `trg_movements_cancel`;
CREATE TRIGGER `trg_movements_cancel`
AFTER UPDATE ON `stock_movements`
FOR EACH ROW
BEGIN
  DECLARE v_done      INT DEFAULT 0;
  DECLARE v_article   CHAR(36);
  DECLARE v_location  CHAR(36);
  DECLARE v_direction VARCHAR(20);
  DECLARE v_quantity  INT;
  DECLARE v_label     VARCHAR(200);
  DECLARE v_place     VARCHAR(150);
  DECLARE v_before    INT;
  DECLARE v_here      INT;
  DECLARE v_delta     INT;
  DECLARE v_msg       VARCHAR(500);
  DECLARE cur CURSOR FOR
    SELECT i.`article_id`, i.`location_id`, i.`direction`, i.`quantity`, LEFT(a.`designation`, 120), LEFT(s.`name`, 120)
      FROM `stock_movement_items` i
      JOIN `articles` a ON a.`id` = i.`article_id`
      JOIN `storage_locations` s ON s.`id` = i.`location_id`
     WHERE i.`movement_id` = NEW.`id`
     ORDER BY i.`article_id`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  IF OLD.`status` = 'VALIDE' AND NEW.`status` = 'ANNULE' THEN
    OPEN cur;
    items: LOOP
      FETCH cur INTO v_article, v_location, v_direction, v_quantity, v_label, v_place;
      IF v_done = 1 THEN LEAVE items; END IF;

      -- Inverse de l'effet d'origine
      SET v_delta = IF(v_direction = 'ENTRANT', -v_quantity, v_quantity);
      SELECT b.`quantity` INTO v_before FROM `stock_balances` b WHERE b.`article_id` = v_article FOR UPDATE;

      IF v_before + v_delta < 0 THEN
        SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de ', v_label,
                           ' deviendrait négatif (disponible ', v_before, ', à retirer ', -v_delta, ')');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      SET v_here = NULL;
      SELECT l.`quantity` INTO v_here FROM `stock_location_balances` l
       WHERE l.`article_id` = v_article AND l.`location_id` = v_location FOR UPDATE;
      -- (aucune ligne : le gestionnaire NOT FOUND a levé v_done, on le rétablit)
      SET v_done = 0;

      IF COALESCE(v_here, 0) + v_delta < 0 THEN
        SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de ', v_label, ' à l''emplacement ', v_place,
                           ' deviendrait négatif (disponible ', COALESCE(v_here, 0), ', à retirer ', -v_delta, ')');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      UPDATE `stock_balances` SET
        `quantity`          = `quantity` + v_delta,
        `total_entries`     = `total_entries`     - IF(NEW.`type` = 'ENTREE', v_quantity, 0),
        `total_exits`       = `total_exits`       - IF(NEW.`type` = 'SORTIE', v_quantity, 0),
        `total_adjustments` = `total_adjustments` + IF(NEW.`type` = 'REGULARISATION', v_delta, 0),
        `updated_at`        = UTC_TIMESTAMP(3)
      WHERE `article_id` = v_article;

      IF v_here IS NULL THEN
        INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
        VALUES (v_article, v_location, v_delta, UTC_TIMESTAMP(3));
      ELSE
        UPDATE `stock_location_balances` SET `quantity` = `quantity` + v_delta, `updated_at` = UTC_TIMESTAMP(3)
         WHERE `article_id` = v_article AND `location_id` = v_location;
      END IF;
    END LOOP;
    CLOSE cur;
  END IF;
END;

-- ---------------------------------------------------------------------
-- Transferts : la ligne déplace le stock d'un emplacement à l'autre
-- ---------------------------------------------------------------------
CREATE TRIGGER `trg_transfer_items_apply`
BEFORE INSERT ON `stock_transfer_items`
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_number VARCHAR(30);
  DECLARE v_budget VARCHAR(20);
  DECLARE v_from   CHAR(36);
  DECLARE v_to     CHAR(36);
  DECLARE v_total  INT DEFAULT NULL;
  DECLARE v_src    INT DEFAULT NULL;
  DECLARE v_dst    INT DEFAULT NULL;
  DECLARE v_art_budget VARCHAR(20);
  DECLARE v_label  VARCHAR(200);
  DECLARE v_place  VARCHAR(150);
  DECLARE v_msg    VARCHAR(500);

  SELECT t.`status`, t.`number`, t.`budget`, t.`from_location_id`, t.`to_location_id`
    INTO v_status, v_number, v_budget, v_from, v_to
    FROM `stock_transfers` t WHERE t.`id` = NEW.`transfer_id`;

  IF v_status <> 'VALIDE' THEN
    SET v_msg = CONCAT('GESTOCK[MOUVEMENT_ANNULE] Impossible d''ajouter une ligne au transfert annulé ', v_number);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  SELECT a.`budget`, LEFT(a.`designation`, 120) INTO v_art_budget, v_label FROM `articles` a WHERE a.`id` = NEW.`article_id`;
  IF v_art_budget <> v_budget THEN
    SET v_msg = CONCAT('GESTOCK[BUDGET_MIXTE] L''article ', v_label, ' ne relève pas du budget de ce transfert');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  -- Même ordre de verrouillage que les mouvements : solde total, puis emplacements
  SELECT b.`quantity` INTO v_total FROM `stock_balances` b WHERE b.`article_id` = NEW.`article_id` FOR UPDATE;
  SELECT l.`quantity` INTO v_src FROM `stock_location_balances` l
   WHERE l.`article_id` = NEW.`article_id` AND l.`location_id` = v_from FOR UPDATE;
  SELECT l.`quantity` INTO v_dst FROM `stock_location_balances` l
   WHERE l.`article_id` = NEW.`article_id` AND l.`location_id` = v_to FOR UPDATE;

  IF COALESCE(v_src, 0) < NEW.`quantity` THEN
    SELECT LEFT(s.`name`, 120) INTO v_place FROM `storage_locations` s WHERE s.`id` = v_from;
    SET v_msg = CONCAT('GESTOCK[STOCK_INSUFFISANT] Stock insuffisant pour ', v_label, ' à l''emplacement ', v_place,
                       ' : disponible ', COALESCE(v_src, 0), ', demandé ', NEW.`quantity`);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  UPDATE `stock_location_balances` SET `quantity` = `quantity` - NEW.`quantity`, `updated_at` = UTC_TIMESTAMP(3)
   WHERE `article_id` = NEW.`article_id` AND `location_id` = v_from;
  INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
  VALUES (NEW.`article_id`, v_to, NEW.`quantity`, UTC_TIMESTAMP(3))
  ON DUPLICATE KEY UPDATE `quantity` = `quantity` + NEW.`quantity`, `updated_at` = UTC_TIMESTAMP(3);

  SET NEW.`from_before` = COALESCE(v_src, 0);
  SET NEW.`to_before`   = COALESCE(v_dst, 0);
END;

CREATE TRIGGER `trg_transfer_items_no_update`
BEFORE UPDATE ON `stock_transfer_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un transfert ne peuvent être ni modifiées ni supprimées : annulez le transfert';
END;

CREATE TRIGGER `trg_transfer_items_no_delete`
BEFORE DELETE ON `stock_transfer_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un transfert ne peuvent être ni modifiées ni supprimées : annulez le transfert';
END;

CREATE TRIGGER `trg_transfers_no_delete`
BEFORE DELETE ON `stock_transfers`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un transfert ne peut pas être supprimé : annulez-le avec une justification';
END;

CREATE TRIGGER `trg_transfers_protect`
BEFORE UPDATE ON `stock_transfers`
FOR EACH ROW
BEGIN
  DECLARE v_msg VARCHAR(500);

  IF OLD.`status` = 'ANNULE' THEN
    SET v_msg = CONCAT('GESTOCK[MOUVEMENT_ANNULE] Le transfert ', OLD.`number`, ' est déjà annulé');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
  IF NEW.`status` <> 'ANNULE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un transfert validé ne peut pas être modifié : seule l''annulation est autorisée';
  END IF;
  IF NOT (NEW.`number` <=> OLD.`number` AND NEW.`budget` <=> OLD.`budget` AND NEW.`transfer_date` <=> OLD.`transfer_date`
      AND NEW.`from_location_id` <=> OLD.`from_location_id` AND NEW.`to_location_id` <=> OLD.`to_location_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du transfert';
  END IF;
END;

-- Annulation : le stock revient à l'emplacement d'origine
CREATE TRIGGER `trg_transfers_cancel`
AFTER UPDATE ON `stock_transfers`
FOR EACH ROW
BEGIN
  DECLARE v_done     INT DEFAULT 0;
  DECLARE v_article  CHAR(36);
  DECLARE v_quantity INT;
  DECLARE v_label    VARCHAR(200);
  DECLARE v_total    INT;
  DECLARE v_dst      INT;
  DECLARE v_place    VARCHAR(150);
  DECLARE v_msg      VARCHAR(500);
  DECLARE cur CURSOR FOR
    SELECT i.`article_id`, i.`quantity`, LEFT(a.`designation`, 120)
      FROM `stock_transfer_items` i JOIN `articles` a ON a.`id` = i.`article_id`
     WHERE i.`transfer_id` = NEW.`id`
     ORDER BY i.`article_id`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  IF OLD.`status` = 'VALIDE' AND NEW.`status` = 'ANNULE' THEN
    SELECT LEFT(s.`name`, 120) INTO v_place FROM `storage_locations` s WHERE s.`id` = NEW.`to_location_id`;
    OPEN cur;
    items: LOOP
      FETCH cur INTO v_article, v_quantity, v_label;
      IF v_done = 1 THEN LEAVE items; END IF;

      SELECT b.`quantity` INTO v_total FROM `stock_balances` b WHERE b.`article_id` = v_article FOR UPDATE;
      SET v_dst = NULL;
      SELECT l.`quantity` INTO v_dst FROM `stock_location_balances` l
       WHERE l.`article_id` = v_article AND l.`location_id` = NEW.`to_location_id` FOR UPDATE;
      SET v_done = 0;

      IF COALESCE(v_dst, 0) < v_quantity THEN
        SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : il ne reste que ', COALESCE(v_dst, 0), ' ', v_label,
                           ' à l''emplacement ', v_place, ' (', v_quantity, ' à renvoyer)');
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
      END IF;

      UPDATE `stock_location_balances` SET `quantity` = `quantity` - v_quantity, `updated_at` = UTC_TIMESTAMP(3)
       WHERE `article_id` = v_article AND `location_id` = NEW.`to_location_id`;
      INSERT INTO `stock_location_balances` (`article_id`, `location_id`, `quantity`, `updated_at`)
      VALUES (v_article, NEW.`from_location_id`, v_quantity, UTC_TIMESTAMP(3))
      ON DUPLICATE KEY UPDATE `quantity` = `quantity` + v_quantity, `updated_at` = UTC_TIMESTAMP(3);
    END LOOP;
    CLOSE cur;
  END IF;
END;

-- ---------------------------------------------------------------------
-- Permission : enregistrer des transferts (Super Admin, GESMAT)
-- ---------------------------------------------------------------------
INSERT INTO `permissions` (`id`, `code`, `module`, `description`)
VALUES (UUID(), 'transfers.create', 'Mouvements', 'Transférer du stock entre emplacements')
ON DUPLICATE KEY UPDATE `module` = VALUES(`module`), `description` = VALUES(`description`);

INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, UTC_TIMESTAMP(3)
  FROM `roles` r JOIN `permissions` p ON p.`code` = 'transfers.create'
 WHERE r.`code` IN ('SUPER_ADMIN', 'GESMAT');
