-- =====================================================================
-- Reprise de l'historique : bons antérieurs à la mise en service
--
-- Les articles ont été créés avec leur stock RÉEL du jour (stock initial).
-- Le GESMAT peut ensuite saisir les entrées et sorties faites avant
-- l'application, avec leur vraie date. Un bon de reprise :
--   - ne modifie PAS le stock actuel (soldes total et par emplacement) ;
--   - recalcule le stock de départ de l'article : une entrée passée le
--     diminue, une sortie passée l'augmente (stock initial + mouvements
--     = stock actuel reste vrai, l'écart de v_stock_state reste nul) ;
--   - est refusé si le stock de départ devenait négatif.
-- Son annulation fait l'inverse. Le stock initial reste figé pour tout
-- autre usage (trigger trg_articles_protect).
-- =====================================================================

ALTER TABLE `stock_movements`
  ADD COLUMN `is_historical` BOOLEAN NOT NULL DEFAULT FALSE AFTER `movement_date`;

-- ---------------------------------------------------------------------
-- Stock initial : modifiable uniquement par les triggers de reprise
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_articles_protect`;
CREATE TRIGGER `trg_articles_protect`
BEFORE UPDATE ON `articles`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`initial_stock` <=> OLD.`initial_stock`) AND NOT (@gestock_reprise_historique <=> 1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[STOCK_INITIAL_FIGE] Le stock initial ne peut plus être modifié : utilisez une régularisation justifiée';
  END IF;
END;

-- ---------------------------------------------------------------------
-- Lignes de mouvement : stock total ET stock de l'emplacement,
-- ou stock de départ pour un bon de reprise
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_items_apply`;
CREATE TRIGGER `trg_items_apply`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW
BEGIN
  DECLARE v_type       VARCHAR(20);
  DECLARE v_status     VARCHAR(20);
  DECLARE v_date       DATETIME(3);
  DECLARE v_number     VARCHAR(30);
  DECLARE v_historical BOOLEAN DEFAULT FALSE;
  DECLARE v_initial    INT DEFAULT NULL;
  DECLARE v_before     INT DEFAULT NULL;
  DECLARE v_here       INT DEFAULT NULL;
  DECLARE v_delta      INT;
  DECLARE v_label      VARCHAR(300);
  DECLARE v_place      VARCHAR(150);
  DECLARE v_home       CHAR(36);
  DECLARE v_msg        VARCHAR(500);

  SELECT m.`type`, m.`status`, m.`movement_date`, m.`number`, m.`is_historical`
    INTO v_type, v_status, v_date, v_number, v_historical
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

  -- Verrou exclusif de la ligne de solde : les mouvements concurrents du même
  -- article sont sérialisés.
  SELECT b.`quantity` INTO v_before
    FROM `stock_balances` b WHERE b.`article_id` = NEW.`article_id`
    FOR UPDATE;

  IF v_before IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[ARTICLE_INTROUVABLE] Article introuvable pour ce mouvement';
  END IF;

  IF v_historical THEN
    -- Reprise : le stock actuel ne bouge pas, le stock de départ absorbe le mouvement
    IF v_type NOT IN ('ENTREE', 'SORTIE') THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[REPRISE_INVALIDE] Seuls les bons d''entrée et de sortie peuvent être des reprises d''historique';
    END IF;
    SELECT a.`initial_stock`, LEFT(a.`designation`, 150) INTO v_initial, v_label
      FROM `articles` a WHERE a.`id` = NEW.`article_id` FOR UPDATE;
    IF v_initial - v_delta < 0 THEN
      SET v_msg = CONCAT('GESTOCK[STOCK_DEPART_NEGATIF] Reprise impossible pour ', v_label, ' : le stock de départ deviendrait négatif (',
                         v_initial, ' - ', NEW.`quantity`, '). Saisissez d''abord les sorties antérieures');
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
    END IF;
    SET @gestock_reprise_historique = 1;
    UPDATE `articles` SET `initial_stock` = `initial_stock` - v_delta WHERE `id` = NEW.`article_id`;
    SET @gestock_reprise_historique = NULL;
    SET NEW.`stock_before` = v_before;
    SET NEW.`stock_after`  = v_before;
  ELSE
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
  END IF;
END;

-- ---------------------------------------------------------------------
-- Annulation : inverse l'effet d'origine (stock, ou stock de départ)
-- ---------------------------------------------------------------------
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
  DECLARE v_initial   INT;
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

      IF NEW.`is_historical` THEN
        -- Reprise annulée : le stock de départ reprend la quantité
        SELECT a.`initial_stock` INTO v_initial FROM `articles` a WHERE a.`id` = v_article FOR UPDATE;
        IF v_initial - v_delta < 0 THEN
          SET v_msg = CONCAT('GESTOCK[ANNULATION_IMPOSSIBLE] Annulation impossible : le stock de départ de ', v_label,
                             ' deviendrait négatif (', v_initial, ', à retirer ', v_delta, ')');
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
        END IF;
        SET @gestock_reprise_historique = 1;
        UPDATE `articles` SET `initial_stock` = `initial_stock` - v_delta WHERE `id` = v_article;
        SET @gestock_reprise_historique = NULL;
      ELSE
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
      END IF;
    END LOOP;
    CLOSE cur;
  END IF;
END;

-- ---------------------------------------------------------------------
-- Un bon validé reste immuable : la marque de reprise aussi
-- ---------------------------------------------------------------------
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
      AND NEW.`movement_date` <=> OLD.`movement_date` AND NEW.`is_historical` <=> OLD.`is_historical`
      AND NEW.`supplier_id` <=> OLD.`supplier_id`
      AND NEW.`invoice_number` <=> OLD.`invoice_number` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location` AND NEW.`purchase_order_id` <=> OLD.`purchase_order_id`
      AND NEW.`reason` <=> OLD.`reason` AND NEW.`observation` <=> OLD.`observation`
      AND NEW.`created_by_id` <=> OLD.`created_by_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] L''annulation ne peut pas modifier les données d''origine du mouvement';
  END IF;
END;
