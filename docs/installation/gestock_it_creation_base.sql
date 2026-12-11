-- =============================================================================
--  GESTOCK IT - Script de création complète de la base de données
--  SEP Congo - MariaDB 10.11 (compatible MySQL 8)
--
--  Ce script crée :
--    1. la base `gestock_it` (utf8mb4) et le compte applicatif `gestock` ;
--    2. toutes les tables, index, clés étrangères ;
--    3. la vue d'état du stock `v_stock_state` ;
--    4. les triggers de protection (stock, bons, affectations, journal d'audit
--       non supprimables) ;
--    5. les données de référence : rôles, permissions, règles d'alerte,
--       paramètres, configuration email (désactivée), emplacement par défaut ;
--    6. l'historique des migrations (`_prisma_migrations`), pour que
--       `npx prisma migrate deploy` n'ait rien à rejouer et que les mises à
--       jour futures s'appliquent normalement.
--
--  Il ne contient AUCUN utilisateur ni aucune donnée de stock. Le premier
--  Super Administrateur est créé ensuite par `npm run seed:base`
--  (variables SUPERADMIN_* du fichier backend/.env).
--
--  AVANT EXÉCUTION : remplacer CHANGER_CE_MOT_DE_PASSE (2 occurrences) par un
--  mot de passe fort, à reporter dans DATABASE_URL du fichier backend/.env.
--
--  Exécution (compte root de MariaDB, dossier bin de MariaDB) :
--      mysql -u root -p < gestock_it_creation_base.sql
--
--  Sécurité : le script s'arrête si la base `gestock_it` existe déjà ; il ne
--  peut donc pas écraser une base en service.
-- =============================================================================

SET NAMES utf8mb4;

CREATE DATABASE `gestock_it` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER IF NOT EXISTS 'gestock'@'localhost' IDENTIFIED BY 'CHANGER_CE_MOT_DE_PASSE';
CREATE USER IF NOT EXISTS 'gestock'@'127.0.0.1' IDENTIFIED BY 'CHANGER_CE_MOT_DE_PASSE';
GRANT ALL PRIVILEGES ON `gestock_it`.* TO 'gestock'@'localhost', 'gestock'@'127.0.0.1';
FLUSH PRIVILEGES;

USE `gestock_it`;

-- -----------------------------------------------------------------------------
--  Structure, triggers, vue et données de référence
-- -----------------------------------------------------------------------------

/*M!999999\- enable the sandbox mode */ 

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `_prisma_migrations` (
  `id` varchar(36) NOT NULL,
  `checksum` varchar(64) NOT NULL,
  `finished_at` datetime(3) DEFAULT NULL,
  `migration_name` varchar(255) NOT NULL,
  `logs` text DEFAULT NULL,
  `rolled_back_at` datetime(3) DEFAULT NULL,
  `started_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `applied_steps_count` int(10) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `_prisma_migrations` WRITE;
/*!40000 ALTER TABLE `_prisma_migrations` DISABLE KEYS */;
INSERT INTO `_prisma_migrations` (`id`, `checksum`, `finished_at`, `migration_name`, `logs`, `rolled_back_at`, `started_at`, `applied_steps_count`) VALUES ('0703774a-556b-42da-9d4d-a7713b81e759','a42dfd1e28f222b15b3e1de7bf829a7f808fa1b69bf6392226f4d057703a5e26','2026-12-11 10:05:50.623','20261203140000_valorisation',NULL,NULL,'2026-12-11 10:05:50.394',1),
('1aacb842-a991-41ef-b3cf-38c0731188c0','0c6eae952f1c2275f6552b4b37e3d6e330a29e6f7a487805bb56323e0868d592','2026-12-11 10:05:55.617','20261211090000_reprise_historique',NULL,NULL,'2026-12-11 10:05:55.463',1),
('470ef630-7421-497e-a00f-55200ed3f30c','6955d2722232beafc13307350a1869b505076f313ddc74ffca289cd27a68bc89','2026-12-11 10:05:55.349','20261204120000_stock_par_emplacement',NULL,NULL,'2026-12-11 10:05:54.540',1),
('5bc5df51-f842-49ab-80dd-61803b1d59dd','dddaf331a329fae02b6ac10ace69b5b53ea53ef5495d9a3a5aaf2a8df6e807fc','2026-12-11 10:05:49.723','20261203100000_acces_utilisateurs',NULL,NULL,'2026-12-11 10:05:49.497',1),
('5cbd9205-92f2-48d2-858d-5ebaa309e8cd','469c6831bfa71aadbafdff5406962637900cf4561f0dc553ba70577940a419be','2026-12-11 10:05:50.393','20261203120000_equipements_licences',NULL,NULL,'2026-12-11 10:05:49.724',1),
('7ccddc54-ad08-4ae0-906e-919710dfc361','c009f722ed5a4ae85c3e5e61a8b23f68864aad3944e13e12c41cf5eff0885893','2026-12-11 10:05:47.056','20261125120000_budgets_bi_be',NULL,NULL,'2026-12-11 10:05:46.827',1),
('7d82f53d-bc4c-46b1-bee2-a1168894a7ca','76583dca22e8e58f85b654f1b7cfac0e7625e18e1eb95b4ae478f8a8e86a932c','2026-12-11 10:05:46.826','20261120120100_integrite_stock_et_audit',NULL,NULL,'2026-12-11 10:05:46.111',1),
('9776d8d1-c001-4c94-96fc-452ae1eedd63','35b15a4979202e9813473902f3f55b45f6a05875978a499a59ecb6375dbb01d7','2026-12-11 10:05:47.444','20261126090000_plan_affectation',NULL,NULL,'2026-12-11 10:05:47.057',1),
('9976b98d-4e1f-459b-a56b-92124ddd17a8','247bbad632beb633eda845c17d09e28773fb9132f57367bf264e033ab6c3e728','2026-12-11 10:05:48.561','20261202090000_licences',NULL,NULL,'2026-12-11 10:05:47.446',1),
('9cced8d7-b243-44d9-9bb2-fd9d2abbaf83','2d681199cf91367839e729bec73917cb09627db735a249840e600eee612adb98','2026-12-11 10:05:51.546','20261203200000_sauvegardes',NULL,NULL,'2026-12-11 10:05:51.462',1),
('a02d5cf6-adfc-458c-9a10-0987df55cf17','31b34712fabe2231f61bba154832b1c9d79729d69e66be6b3b00b38e1fd43596','2026-12-11 10:05:46.110','20261120120000_schema_initial',NULL,NULL,'2026-12-11 10:05:43.202',1),
('b1e13fae-798e-4bc6-9e40-5370204f17c7','ea264d41449d14cb8f507df22964705ae9b85180d7cd5437bea4b10a71566515','2026-12-11 10:05:55.462','20261204150000_sans_matricule',NULL,NULL,'2026-12-11 10:05:55.350',1),
('baf421d7-2335-40ca-9504-5dba4ac5d3cd','215173286406ce2c814b822cc08e1b0d39d686d7da1a988b43c656dd5f73dbd2','2026-12-11 10:05:51.373','20261203160000_commandes',NULL,NULL,'2026-12-11 10:05:50.625',1),
('bb18e0c2-3dfa-4a18-aa5d-15e7597bcc23','3d921e5a8b75b1f5d2f59d5e8f2e720016027abfd74d339ff32a72ce3542106f','2026-12-11 10:05:54.538','20261204090000_sans_codes',NULL,NULL,'2026-12-11 10:05:53.901',1),
('bc9c1751-ccbe-4052-b2fe-50b2b404a372','26a170f620b66f5a2d15ed146ce01731ee25517ae8c65950b03111f45cf258a3','2026-12-11 10:05:49.496','20261203090000_affectations',NULL,NULL,'2026-12-11 10:05:48.563',1),
('e09ebe3b-d930-495c-8cd4-bb667a1261d3','6805097b94b2c92bd797d091851e4177fb24a522a966394c028986ceac4bfd1d','2026-12-11 10:05:51.460','20261203180000_mot_de_passe_oublie',NULL,NULL,'2026-12-11 10:05:51.383',1),
('fa3b0a0c-5c78-4ebf-8708-144b88b1e1fa','edd27fa3b6c889035f2e9322ad007f80d5c74ab0cbc896cfbacfbca69c512b28','2026-12-11 10:05:53.898','20261203220000_sans_direction',NULL,NULL,'2026-12-11 10:05:51.548',1);
/*!40000 ALTER TABLE `_prisma_migrations` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `alert_logs` (
  `id` char(36) NOT NULL,
  `rule_id` char(36) DEFAULT NULL,
  `type` enum('STOCK_FAIBLE','RUPTURE','FORTE_CONSOMMATION','RAPPORT_PERIODIQUE','LICENCE_EXPIRATION') NOT NULL,
  `status` enum('ACTIVE','RESOLUE') NOT NULL DEFAULT 'ACTIVE',
  `article_id` char(36) DEFAULT NULL,
  `dedup_key` varchar(200) NOT NULL,
  `open_key` varchar(200) DEFAULT NULL,
  `title` varchar(200) NOT NULL,
  `message` text NOT NULL,
  `payload` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`payload`)),
  `quantity_at_trigger` int(11) DEFAULT NULL,
  `email_sent_at` datetime(3) DEFAULT NULL,
  `email_error` text DEFAULT NULL,
  `triggered_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `resolved_at` datetime(3) DEFAULT NULL,
  `license_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `alert_logs_open_key_key` (`open_key`),
  KEY `alert_logs_type_status_idx` (`type`,`status`),
  KEY `alert_logs_article_id_idx` (`article_id`),
  KEY `alert_logs_dedup_key_idx` (`dedup_key`),
  KEY `alert_logs_triggered_at_idx` (`triggered_at`),
  KEY `alert_logs_rule_id_fkey` (`rule_id`),
  KEY `alert_logs_license_id_idx` (`license_id`),
  CONSTRAINT `alert_logs_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `alert_logs_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `alert_logs_rule_id_fkey` FOREIGN KEY (`rule_id`) REFERENCES `alert_rules` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `alert_logs` WRITE;
/*!40000 ALTER TABLE `alert_logs` DISABLE KEYS */;
/*!40000 ALTER TABLE `alert_logs` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `alert_rules` (
  `id` char(36) NOT NULL,
  `type` enum('STOCK_FAIBLE','RUPTURE','FORTE_CONSOMMATION','RAPPORT_PERIODIQUE','LICENCE_EXPIRATION') NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT 1,
  `notify_in_app` tinyint(1) NOT NULL DEFAULT 1,
  `notify_email` tinyint(1) NOT NULL DEFAULT 0,
  `cron_schedule` varchar(50) NOT NULL DEFAULT '0 * * * *',
  `parameters` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`parameters`)),
  `email_recipients` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`email_recipients`)),
  `last_run_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `alert_rules_type_key` (`type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `alert_rules` WRITE;
/*!40000 ALTER TABLE `alert_rules` DISABLE KEYS */;
INSERT INTO `alert_rules` (`id`, `type`, `name`, `description`, `enabled`, `notify_in_app`, `notify_email`, `cron_schedule`, `parameters`, `email_recipients`, `last_run_at`, `created_at`, `updated_at`) VALUES ('08d57cf5-cca7-46fa-a552-2cb6f6814ccf','RUPTURE','Rupture de stock','Le stock disponible atteint zéro.',1,1,1,'*/15 * * * *','{}','[]',NULL,'2026-12-11 10:05:57.210','2026-12-11 10:05:57.210'),
('333c07ba-f79e-42ae-abda-83d21c403504','RAPPORT_PERIODIQUE','Rapport de consommation périodique','Rapport automatique de consommation envoyé tous les 15 jours.',1,1,1,'0 7 1,16 * *','{\"periodDays\":15,\"topArticles\":10}','[]',NULL,'2026-12-11 10:05:57.215','2026-12-11 10:05:57.215'),
('360fc7b8-4328-4a78-a71a-84a2828bb14f','STOCK_FAIBLE','Stock faible','Le stock disponible atteint le seuil minimum configuré sur l’article.',1,1,1,'*/30 * * * *','{}','[]',NULL,'2026-12-11 10:05:57.208','2026-12-11 10:05:57.208'),
('7056b514-f54a-11f1-b69b-f04ea4297433','LICENCE_EXPIRATION','Licence à renouveler','Abonnements dont la date d’expiration approche (ou est dépassée).',1,1,1,'0 7 * * *','{\"daysBefore\": 90}','[]',NULL,'2026-12-11 10:05:48.558','2026-12-11 10:05:48.558'),
('d77c059b-ff60-466b-8fb0-5d29a3b7dd94','FORTE_CONSOMMATION','Forte consommation','Consommables dont les sorties des 15 derniers jours augmentent fortement par rapport aux 15 jours précédents.',1,1,1,'0 7 * * *','{\"periodDays\":15,\"increasePercent\":50,\"minQuantity\":10}','[]',NULL,'2026-12-11 10:05:57.213','2026-12-11 10:05:57.213');
/*!40000 ALTER TABLE `alert_rules` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `allocation_plans` (
  `id` char(36) NOT NULL,
  `year` int(11) NOT NULL,
  `article_id` char(36) NOT NULL,
  `department_id` char(36) NOT NULL,
  `quantity` int(11) NOT NULL,
  `observation` text DEFAULT NULL,
  `created_by_id` char(36) DEFAULT NULL,
  `updated_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `allocation_plans_year_article_id_department_id_key` (`year`,`article_id`,`department_id`),
  KEY `allocation_plans_article_id_idx` (`article_id`),
  KEY `allocation_plans_created_by_id_fkey` (`created_by_id`),
  KEY `allocation_plans_updated_by_id_fkey` (`updated_by_id`),
  KEY `allocation_plans_year_department_id_idx` (`year`,`department_id`),
  KEY `allocation_plans_department_id_idx` (`department_id`),
  CONSTRAINT `allocation_plans_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `allocation_plans_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `allocation_plans_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`),
  CONSTRAINT `allocation_plans_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `allocation_plans_quantity_chk` CHECK (`quantity` > 0),
  CONSTRAINT `allocation_plans_year_chk` CHECK (`year` between 2000 and 2100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `allocation_plans` WRITE;
/*!40000 ALTER TABLE `allocation_plans` DISABLE KEYS */;
/*!40000 ALTER TABLE `allocation_plans` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `articles` (
  `id` char(36) NOT NULL,
  `reference` varchar(100) DEFAULT NULL,
  `designation` varchar(200) NOT NULL,
  `description` text DEFAULT NULL,
  `category_id` char(36) NOT NULL,
  `brand_id` char(36) DEFAULT NULL,
  `model` varchar(100) DEFAULT NULL,
  `unit_of_measure_id` char(36) NOT NULL,
  `nature` enum('CONSOMMABLE','DURABLE') NOT NULL DEFAULT 'CONSOMMABLE',
  `budget` enum('INVESTISSEMENT','EXPLOITATION') NOT NULL DEFAULT 'EXPLOITATION',
  `initial_stock` int(11) NOT NULL DEFAULT 0,
  `min_threshold` int(11) NOT NULL DEFAULT 0,
  `critical_threshold` int(11) NOT NULL DEFAULT 0,
  `default_supplier_id` char(36) DEFAULT NULL,
  `storage_location_id` char(36) DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_by_id` char(36) DEFAULT NULL,
  `updated_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  `initial_unit_cost` decimal(14,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `articles_budget_designation_key` (`budget`,`designation`),
  KEY `articles_category_id_idx` (`category_id`),
  KEY `articles_brand_id_idx` (`brand_id`),
  KEY `articles_status_idx` (`status`),
  KEY `articles_nature_idx` (`nature`),
  KEY `articles_unit_of_measure_id_fkey` (`unit_of_measure_id`),
  KEY `articles_default_supplier_id_fkey` (`default_supplier_id`),
  KEY `articles_storage_location_id_fkey` (`storage_location_id`),
  KEY `articles_created_by_id_fkey` (`created_by_id`),
  KEY `articles_updated_by_id_fkey` (`updated_by_id`),
  KEY `articles_budget_idx` (`budget`),
  CONSTRAINT `articles_brand_id_fkey` FOREIGN KEY (`brand_id`) REFERENCES `brands` (`id`),
  CONSTRAINT `articles_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`),
  CONSTRAINT `articles_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `articles_default_supplier_id_fkey` FOREIGN KEY (`default_supplier_id`) REFERENCES `suppliers` (`id`) ON DELETE SET NULL,
  CONSTRAINT `articles_storage_location_id_fkey` FOREIGN KEY (`storage_location_id`) REFERENCES `storage_locations` (`id`) ON DELETE SET NULL,
  CONSTRAINT `articles_unit_of_measure_id_fkey` FOREIGN KEY (`unit_of_measure_id`) REFERENCES `units_of_measure` (`id`),
  CONSTRAINT `articles_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `articles_initial_stock_chk` CHECK (`initial_stock` >= 0),
  CONSTRAINT `articles_min_threshold_chk` CHECK (`min_threshold` >= 0),
  CONSTRAINT `articles_critical_threshold_chk` CHECK (`critical_threshold` >= 0 and `critical_threshold` <= `min_threshold`),
  CONSTRAINT `articles_initial_unit_cost_chk` CHECK (`initial_unit_cost` is null or `initial_unit_cost` >= 0),
  CONSTRAINT `articles_designation_chk` CHECK (char_length(trim(`designation`)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `articles` WRITE;
/*!40000 ALTER TABLE `articles` DISABLE KEYS */;
/*!40000 ALTER TABLE `articles` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_articles_create_balance`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_articles_protect`
BEFORE UPDATE ON `articles`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`initial_stock` <=> OLD.`initial_stock`) AND NOT (@gestock_reprise_historique <=> 1) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[STOCK_INITIAL_FIGE] Le stock initial ne peut plus être modifié : utilisez une régularisation justifiée';
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `attachments` (
  `id` char(36) NOT NULL,
  `movement_id` char(36) DEFAULT NULL,
  `original_name` varchar(255) NOT NULL,
  `stored_name` varchar(255) NOT NULL,
  `mime_type` varchar(100) NOT NULL,
  `size_bytes` int(11) NOT NULL,
  `sha256` varchar(64) NOT NULL,
  `uploaded_by_id` char(36) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `attachments_stored_name_key` (`stored_name`),
  KEY `attachments_movement_id_idx` (`movement_id`),
  KEY `attachments_uploaded_by_id_fkey` (`uploaded_by_id`),
  CONSTRAINT `attachments_movement_id_fkey` FOREIGN KEY (`movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `attachments_uploaded_by_id_fkey` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `attachments_size_chk` CHECK (`size_bytes` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `attachments` WRITE;
/*!40000 ALTER TABLE `attachments` DISABLE KEYS */;
/*!40000 ALTER TABLE `attachments` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_logs` (
  `id` char(36) NOT NULL,
  `user_id` char(36) DEFAULT NULL,
  `user_name` varchar(200) DEFAULT NULL,
  `user_email` varchar(255) DEFAULT NULL,
  `user_role` enum('SUPER_ADMIN','ADMIN','GESMAT') DEFAULT NULL,
  `action` enum('CONNEXION','DECONNEXION','ECHEC_CONNEXION','CHANGEMENT_MOT_DE_PASSE','CREATION','MODIFICATION','ACTIVATION','DESACTIVATION','SUPPRESSION','ENTREE_STOCK','SORTIE_STOCK','REGULARISATION','ANNULATION','MODIFICATION_PARAMETRES','EXPORT','ENVOI_EMAIL','CONSULTATION','TRANSFERT') NOT NULL,
  `category` enum('AUTHENTIFICATION','UTILISATEUR','ORGANISATION','REFERENTIEL','ARTICLE','MOUVEMENT','ALERTE','PARAMETRE','RAPPORT','SYSTEME','AFFECTATION','LICENCE') NOT NULL,
  `description` text NOT NULL,
  `entity_type` varchar(50) DEFAULT NULL,
  `entity_id` varchar(64) DEFAULT NULL,
  `article_id` char(36) DEFAULT NULL,
  `quantity_before` int(11) DEFAULT NULL,
  `quantity_after` int(11) DEFAULT NULL,
  `movement_ref` varchar(30) DEFAULT NULL,
  `reason` text DEFAULT NULL,
  `old_data` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`old_data`)),
  `new_data` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`new_data`)),
  `ip_address` varchar(64) DEFAULT NULL,
  `user_agent` varchar(500) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  KEY `audit_logs_created_at_idx` (`created_at`),
  KEY `audit_logs_user_id_created_at_idx` (`user_id`,`created_at`),
  KEY `audit_logs_action_created_at_idx` (`action`,`created_at`),
  KEY `audit_logs_category_created_at_idx` (`category`,`created_at`),
  KEY `audit_logs_article_id_idx` (`article_id`),
  KEY `audit_logs_entity_type_entity_id_idx` (`entity_type`,`entity_id`),
  KEY `audit_logs_movement_ref_idx` (`movement_ref`),
  CONSTRAINT `audit_logs_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `audit_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `audit_logs` WRITE;
/*!40000 ALTER TABLE `audit_logs` DISABLE KEYS */;
/*!40000 ALTER TABLE `audit_logs` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_audit_no_update`
BEFORE UPDATE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AUDIT_IMMUABLE] Le journal d''audit est en lecture seule : aucune modification ni suppression n''est permise';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_audit_no_delete`
BEFORE DELETE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AUDIT_IMMUABLE] Le journal d''audit est en lecture seule : aucune modification ni suppression n''est permise';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `audit_logs_truncate_guard` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `audit_log_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `audit_logs_truncate_guard_audit_log_id_idx` (`audit_log_id`),
  CONSTRAINT `audit_logs_truncate_guard_audit_log_id_fkey` FOREIGN KEY (`audit_log_id`) REFERENCES `audit_logs` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `audit_logs_truncate_guard` WRITE;
/*!40000 ALTER TABLE `audit_logs_truncate_guard` DISABLE KEYS */;
/*!40000 ALTER TABLE `audit_logs_truncate_guard` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `backup_runs` (
  `id` char(36) NOT NULL,
  `trigger` enum('AUTOMATIQUE','MANUELLE') NOT NULL,
  `status` enum('EN_COURS','REUSSIE','ECHEC') NOT NULL DEFAULT 'EN_COURS',
  `started_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `finished_at` datetime(3) DEFAULT NULL,
  `file_name` varchar(200) DEFAULT NULL,
  `size_bytes` bigint(20) DEFAULT NULL,
  `uploads_file` varchar(200) DEFAULT NULL,
  `sha256` char(64) DEFAULT NULL,
  `message` text DEFAULT NULL,
  `triggered_by_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `backup_runs_started_at_idx` (`started_at`),
  KEY `backup_runs_triggered_by_id_fkey` (`triggered_by_id`),
  CONSTRAINT `backup_runs_triggered_by_id_fkey` FOREIGN KEY (`triggered_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `backup_runs` WRITE;
/*!40000 ALTER TABLE `backup_runs` DISABLE KEYS */;
/*!40000 ALTER TABLE `backup_runs` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `beneficiaries` (
  `id` char(36) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `middle_name` varchar(100) DEFAULT NULL,
  `first_name` varchar(100) NOT NULL,
  `job_title` varchar(150) DEFAULT NULL,
  `email` varchar(255) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `department_id` char(36) NOT NULL,
  `unit_id` char(36) NOT NULL,
  `service_id` char(36) NOT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `beneficiaries_department_id_idx` (`department_id`),
  KEY `beneficiaries_unit_id_idx` (`unit_id`),
  KEY `beneficiaries_service_id_idx` (`service_id`),
  KEY `beneficiaries_last_name_first_name_idx` (`last_name`,`first_name`),
  KEY `beneficiaries_service_id_last_name_first_name_idx` (`service_id`,`last_name`,`first_name`),
  CONSTRAINT `beneficiaries_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`),
  CONSTRAINT `beneficiaries_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`),
  CONSTRAINT `beneficiaries_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `beneficiaries` WRITE;
/*!40000 ALTER TABLE `beneficiaries` DISABLE KEYS */;
/*!40000 ALTER TABLE `beneficiaries` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_beneficiaries_hierarchy_insert`
BEFORE INSERT ON `beneficiaries`
FOR EACH ROW
BEGIN
  CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_beneficiaries_hierarchy_update`
BEFORE UPDATE ON `beneficiaries`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id` AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id`) THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `brands` (
  `id` char(36) NOT NULL,
  `name` varchar(100) NOT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `brands_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `brands` WRITE;
/*!40000 ALTER TABLE `brands` DISABLE KEYS */;
/*!40000 ALTER TABLE `brands` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `budget_envelopes` (
  `id` char(36) NOT NULL,
  `year` int(11) NOT NULL,
  `budget` enum('INVESTISSEMENT','EXPLOITATION') NOT NULL,
  `amount` decimal(16,2) NOT NULL,
  `note` text DEFAULT NULL,
  `updated_by_id` char(36) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `budget_envelopes_year_budget_key` (`year`,`budget`),
  KEY `budget_envelopes_updated_by_id_idx` (`updated_by_id`),
  CONSTRAINT `budget_envelopes_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `budget_envelopes_amount_chk` CHECK (`amount` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `budget_envelopes` WRITE;
/*!40000 ALTER TABLE `budget_envelopes` DISABLE KEYS */;
/*!40000 ALTER TABLE `budget_envelopes` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `categories` (
  `id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `default_nature` enum('CONSOMMABLE','DURABLE') NOT NULL DEFAULT 'CONSOMMABLE',
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `categories_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `categories` WRITE;
/*!40000 ALTER TABLE `categories` DISABLE KEYS */;
/*!40000 ALTER TABLE `categories` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `departments` (
  `id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `departments_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `departments` WRITE;
/*!40000 ALTER TABLE `departments` DISABLE KEYS */;
/*!40000 ALTER TABLE `departments` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `document_sequences` (
  `key` varchar(30) NOT NULL,
  `last_value` int(11) NOT NULL DEFAULT 0,
  `updated_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`key`),
  CONSTRAINT `document_sequences_last_value_chk` CHECK (`last_value` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `document_sequences` WRITE;
/*!40000 ALTER TABLE `document_sequences` DISABLE KEYS */;
/*!40000 ALTER TABLE `document_sequences` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `email_settings` (
  `id` char(36) NOT NULL,
  `enabled` tinyint(1) NOT NULL DEFAULT 0,
  `host` varchar(255) DEFAULT NULL,
  `port` int(11) NOT NULL DEFAULT 587,
  `secure` tinyint(1) NOT NULL DEFAULT 0,
  `username` varchar(255) DEFAULT NULL,
  `password_encrypted` text DEFAULT NULL,
  `from_name` varchar(150) NOT NULL DEFAULT 'GESTOCK IT',
  `from_email` varchar(255) DEFAULT NULL,
  `recipients` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`recipients`)),
  `updated_by_id` char(36) DEFAULT NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  KEY `email_settings_updated_by_id_fkey` (`updated_by_id`),
  CONSTRAINT `email_settings_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `email_settings_port_chk` CHECK (`port` between 1 and 65535)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `email_settings` WRITE;
/*!40000 ALTER TABLE `email_settings` DISABLE KEYS */;
INSERT INTO `email_settings` (`id`, `enabled`, `host`, `port`, `secure`, `username`, `password_encrypted`, `from_name`, `from_email`, `recipients`, `updated_by_id`, `updated_at`) VALUES ('72fa2031-5c29-4db4-a047-1d9327deb633',0,NULL,587,0,NULL,NULL,'GESTOCK IT',NULL,'[]',NULL,'2026-12-11 10:05:57.277');
/*!40000 ALTER TABLE `email_settings` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `equipment_assignments` (
  `id` char(36) NOT NULL,
  `article_id` char(36) NOT NULL,
  `exit_movement_id` char(36) NOT NULL,
  `serial_number` varchar(100) DEFAULT NULL,
  `inventory_number` varchar(50) DEFAULT NULL,
  `target` enum('AGENT','DEPARTEMENT','SERVICE','LIEU') NOT NULL,
  `beneficiary_id` char(36) DEFAULT NULL,
  `department_id` char(36) NOT NULL,
  `unit_id` char(36) DEFAULT NULL,
  `service_id` char(36) DEFAULT NULL,
  `location` varchar(150) DEFAULT NULL,
  `status` enum('AFFECTE','RESTITUE','REBUT','REAFFECTE','ANNULE') NOT NULL DEFAULT 'AFFECTE',
  `note` text DEFAULT NULL,
  `assigned_at` datetime(3) NOT NULL,
  `assigned_by_id` char(36) NOT NULL,
  `ended_at` datetime(3) DEFAULT NULL,
  `ended_by_id` char(36) DEFAULT NULL,
  `end_reason` text DEFAULT NULL,
  `return_movement_id` char(36) DEFAULT NULL,
  `previous_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  `responsible_id` char(36) DEFAULT NULL,
  `return_condition` enum('BON','USAGE','DEFECTUEUX') DEFAULT NULL,
  `warranty_until` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `equipment_assignments_previous_id_key` (`previous_id`),
  KEY `equipment_assignments_status_article_id_idx` (`status`,`article_id`),
  KEY `equipment_assignments_article_id_idx` (`article_id`),
  KEY `equipment_assignments_exit_movement_id_idx` (`exit_movement_id`),
  KEY `equipment_assignments_return_movement_id_idx` (`return_movement_id`),
  KEY `equipment_assignments_beneficiary_id_idx` (`beneficiary_id`),
  KEY `equipment_assignments_department_id_idx` (`department_id`),
  KEY `equipment_assignments_unit_id_idx` (`unit_id`),
  KEY `equipment_assignments_service_id_idx` (`service_id`),
  KEY `equipment_assignments_serial_number_idx` (`serial_number`),
  KEY `equipment_assignments_inventory_number_idx` (`inventory_number`),
  KEY `equipment_assignments_assigned_by_id_idx` (`assigned_by_id`),
  KEY `equipment_assignments_ended_by_id_idx` (`ended_by_id`),
  KEY `equipment_assignments_responsible_id_idx` (`responsible_id`),
  CONSTRAINT `equipment_assignments_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `equipment_assignments_assigned_by_id_fkey` FOREIGN KEY (`assigned_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `equipment_assignments_beneficiary_id_fkey` FOREIGN KEY (`beneficiary_id`) REFERENCES `beneficiaries` (`id`),
  CONSTRAINT `equipment_assignments_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`),
  CONSTRAINT `equipment_assignments_ended_by_id_fkey` FOREIGN KEY (`ended_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `equipment_assignments_exit_movement_id_fkey` FOREIGN KEY (`exit_movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `equipment_assignments_previous_id_fkey` FOREIGN KEY (`previous_id`) REFERENCES `equipment_assignments` (`id`),
  CONSTRAINT `equipment_assignments_responsible_id_fkey` FOREIGN KEY (`responsible_id`) REFERENCES `beneficiaries` (`id`),
  CONSTRAINT `equipment_assignments_return_movement_id_fkey` FOREIGN KEY (`return_movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `equipment_assignments_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`),
  CONSTRAINT `equipment_assignments_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`),
  CONSTRAINT `equipment_assignments_status_chk` CHECK (`status` = 'AFFECTE' and `ended_at` is null and `ended_by_id` is null and `return_movement_id` is null or `status` <> 'AFFECTE' and `ended_at` is not null and `ended_by_id` is not null and `end_reason` is not null and char_length(trim(`end_reason`)) > 0 and `status` = 'RESTITUE' = (`return_movement_id` is not null)),
  CONSTRAINT `equipment_assignments_dates_chk` CHECK (`ended_at` is null or `ended_at` >= `assigned_at`),
  CONSTRAINT `equipment_assignments_target_chk` CHECK (`target` = 'AGENT' and `beneficiary_id` is not null and `unit_id` is not null and `service_id` is not null or `target` = 'DEPARTEMENT' and `beneficiary_id` is null or `target` = 'SERVICE' and `beneficiary_id` is null and `unit_id` is not null and `service_id` is not null or `target` = 'LIEU' and `beneficiary_id` is null and `location` is not null and char_length(trim(`location`)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `equipment_assignments` WRITE;
/*!40000 ALTER TABLE `equipment_assignments` DISABLE KEYS */;
/*!40000 ALTER TABLE `equipment_assignments` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_equipment_assignments_protect`
BEFORE UPDATE ON `equipment_assignments`
FOR EACH ROW
BEGIN
  IF OLD.`status` <> 'AFFECTE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_CLOSE] Cette affectation est close : elle ne peut plus être modifiée';
  END IF;
  IF NOT (NEW.`article_id` <=> OLD.`article_id` AND NEW.`exit_movement_id` <=> OLD.`exit_movement_id`
      AND NEW.`target` <=> OLD.`target` AND NEW.`beneficiary_id` <=> OLD.`beneficiary_id`
      AND NEW.`department_id` <=> OLD.`department_id`
      AND NEW.`unit_id` <=> OLD.`unit_id` AND NEW.`service_id` <=> OLD.`service_id` AND NEW.`location` <=> OLD.`location`
      AND NEW.`assigned_at` <=> OLD.`assigned_at` AND NEW.`assigned_by_id` <=> OLD.`assigned_by_id`
      AND NEW.`previous_id` <=> OLD.`previous_id` AND NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_IMMUABLE] Le destinataire d''une affectation ne se modifie pas : réaffectez l''équipement';
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_equipment_assignments_no_delete`
BEFORE DELETE ON `equipment_assignments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[AFFECTATION_IMMUABLE] Une affectation ne peut pas être supprimée : restituez-la, réaffectez-la ou mettez-la au rebut';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `license_assignments` (
  `id` char(36) NOT NULL,
  `license_id` char(36) NOT NULL,
  `target` enum('AGENT','DEPARTEMENT','SERVICE','POSTE') NOT NULL,
  `beneficiary_id` char(36) DEFAULT NULL,
  `department_id` char(36) DEFAULT NULL,
  `service_id` char(36) DEFAULT NULL,
  `device` varchar(100) DEFAULT NULL,
  `seats` int(11) NOT NULL DEFAULT 1,
  `note` text DEFAULT NULL,
  `assigned_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `assigned_by_id` char(36) NOT NULL,
  `released_at` datetime(3) DEFAULT NULL,
  `released_by_id` char(36) DEFAULT NULL,
  `release_reason` text DEFAULT NULL,
  `equipment_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `license_assignments_license_id_released_at_idx` (`license_id`,`released_at`),
  KEY `license_assignments_beneficiary_id_idx` (`beneficiary_id`),
  KEY `license_assignments_service_id_idx` (`service_id`),
  KEY `license_assignments_assigned_by_id_fkey` (`assigned_by_id`),
  KEY `license_assignments_released_by_id_fkey` (`released_by_id`),
  KEY `license_assignments_equipment_id_idx` (`equipment_id`),
  KEY `license_assignments_department_id_idx` (`department_id`),
  CONSTRAINT `license_assignments_assigned_by_id_fkey` FOREIGN KEY (`assigned_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `license_assignments_beneficiary_id_fkey` FOREIGN KEY (`beneficiary_id`) REFERENCES `beneficiaries` (`id`),
  CONSTRAINT `license_assignments_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`),
  CONSTRAINT `license_assignments_equipment_id_fkey` FOREIGN KEY (`equipment_id`) REFERENCES `equipment_assignments` (`id`),
  CONSTRAINT `license_assignments_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses` (`id`),
  CONSTRAINT `license_assignments_released_by_id_fkey` FOREIGN KEY (`released_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `license_assignments_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`),
  CONSTRAINT `license_assignments_seats_chk` CHECK (`seats` > 0),
  CONSTRAINT `license_assignments_release_chk` CHECK (`released_at` is null or `released_at` >= `assigned_at`),
  CONSTRAINT `license_assignments_target_chk` CHECK (`target` = 'AGENT' and `beneficiary_id` is not null and `department_id` is null and `service_id` is null and `device` is null or `target` = 'DEPARTEMENT' and `department_id` is not null and `beneficiary_id` is null and `service_id` is null and `device` is null or `target` = 'SERVICE' and `service_id` is not null and `beneficiary_id` is null and `department_id` is null and `device` is null or `target` = 'POSTE' and `device` is not null and `beneficiary_id` is null and `department_id` is null and `service_id` is null)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `license_assignments` WRITE;
/*!40000 ALTER TABLE `license_assignments` DISABLE KEYS */;
/*!40000 ALTER TABLE `license_assignments` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_license_assignments_no_delete`
BEFORE DELETE ON `license_assignments`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[ATTRIBUTION_IMMUABLE] Une attribution de licence ne peut pas être supprimée : libérez-la';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `license_renewals` (
  `id` char(36) NOT NULL,
  `license_id` char(36) NOT NULL,
  `previous_expiry` date DEFAULT NULL,
  `new_expiry` date NOT NULL,
  `cost` decimal(14,2) DEFAULT NULL,
  `contract_ref` varchar(100) DEFAULT NULL,
  `renewed_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `renewed_by_id` char(36) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `license_renewals_license_id_renewed_at_idx` (`license_id`,`renewed_at`),
  KEY `license_renewals_renewed_by_id_idx` (`renewed_by_id`),
  CONSTRAINT `license_renewals_license_id_fkey` FOREIGN KEY (`license_id`) REFERENCES `software_licenses` (`id`),
  CONSTRAINT `license_renewals_renewed_by_id_fkey` FOREIGN KEY (`renewed_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `license_renewals_cost_chk` CHECK (`cost` is null or `cost` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `license_renewals` WRITE;
/*!40000 ALTER TABLE `license_renewals` DISABLE KEYS */;
/*!40000 ALTER TABLE `license_renewals` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_license_renewals_no_update`
BEFORE UPDATE ON `license_renewals`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[RENOUVELLEMENT_IMMUABLE] Un renouvellement enregistré ne se modifie pas';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_license_renewals_no_delete`
BEFORE DELETE ON `license_renewals`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[RENOUVELLEMENT_IMMUABLE] Un renouvellement enregistré ne se supprime pas';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `level` enum('INFO','SUCCES','AVERTISSEMENT','CRITIQUE') NOT NULL DEFAULT 'INFO',
  `title` varchar(200) NOT NULL,
  `message` text NOT NULL,
  `link` varchar(300) DEFAULT NULL,
  `alert_type` enum('STOCK_FAIBLE','RUPTURE','FORTE_CONSOMMATION','RAPPORT_PERIODIQUE','LICENCE_EXPIRATION') DEFAULT NULL,
  `read_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  KEY `notifications_user_id_read_at_idx` (`user_id`,`read_at`),
  KEY `notifications_created_at_idx` (`created_at`),
  CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `notifications` WRITE;
/*!40000 ALTER TABLE `notifications` DISABLE KEYS */;
/*!40000 ALTER TABLE `notifications` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `password_reset_tokens` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `token_hash` varchar(128) NOT NULL,
  `expires_at` datetime(3) NOT NULL,
  `used_at` datetime(3) DEFAULT NULL,
  `ip_address` varchar(64) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `password_reset_tokens_token_hash_key` (`token_hash`),
  KEY `password_reset_tokens_user_id_idx` (`user_id`),
  CONSTRAINT `password_reset_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `password_reset_tokens` WRITE;
/*!40000 ALTER TABLE `password_reset_tokens` DISABLE KEYS */;
/*!40000 ALTER TABLE `password_reset_tokens` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `permissions` (
  `id` char(36) NOT NULL,
  `code` varchar(100) NOT NULL,
  `module` varchar(100) NOT NULL,
  `description` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `permissions_code_key` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `permissions` WRITE;
/*!40000 ALTER TABLE `permissions` DISABLE KEYS */;
INSERT INTO `permissions` (`id`, `code`, `module`, `description`) VALUES ('048a0f3e-1839-46dc-b0ea-d984cbbf830f','alerts.configure','Alertes','Configurer les seuils et règles d\'alerte'),
('1c390551-300a-4f7b-ba49-8bbdceaced1d','email.manage','Administration','Configurer les paramètres email'),
('23f35851-d6b5-4689-9bec-aaaa444b1e56','exits.create','Mouvements','Enregistrer des sorties de stock'),
('2af7995a-5d8b-4384-82f4-1be98a1f028a','roles.manage','Administration','Attribuer les rôles et gérer les permissions'),
('382794e5-4b3c-4d0d-8585-97ceda084732','adjustments.create','Mouvements','Effectuer des inventaires et régularisations'),
('42f90551-5666-448d-9761-7ffc790c610b','units_of_measure.manage','Référentiels','Gérer les unités de mesure'),
('4b7588ef-66b2-4937-85ab-cff4c161f71a','beneficiaries.view','Organisation','Consulter les bénéficiaires'),
('57d736cc-9b82-40b2-af2e-f6052492189e','brands.manage','Référentiels','Gérer les marques'),
('58752e4d-1a54-41c6-af4f-0671dc3fe910','entries.create','Mouvements','Enregistrer des entrées de stock'),
('5dca1104-43b4-4f24-a295-ba587c037b8c','categories.manage','Référentiels','Gérer les catégories'),
('5e1900dd-598a-4aa5-b6df-8ba9972a0b48','users.view','Administration','Consulter les utilisateurs'),
('6e872d74-7fe7-4ccd-bca9-b18b0a21e201','notifications.view','Alertes','Consulter ses notifications'),
('6f7d7ee4-2201-46eb-a6f3-18f16165460d','referentials.view','Référentiels','Consulter catégories, marques, unités, fournisseurs et emplacements'),
('6fabfefe-f54a-11f1-b69b-f04ea4297433','allocations.manage','Affectations','Gérer le plan d\'affectation (prévu par département)'),
('70173af2-f752-4efe-8f2c-3c27bf660135','articles.update','Articles','Modifier les fiches articles'),
('705656c1-f54a-11f1-b69b-f04ea4297433','licenses.view','Licences','Consulter le registre des licences et leurs attributions'),
('70566737-f54a-11f1-b69b-f04ea4297433','licenses.manage','Licences','Gérer les licences et leurs attributions'),
('705668c5-f54a-11f1-b69b-f04ea4297433','licenses.keys','Licences','Afficher les clés de licence (consultation tracée)'),
('72e4f70f-94ac-424c-bc4c-663b743eb5cc','settings.manage','Administration','Modifier les paramètres généraux'),
('74625c3a-f54a-11f1-b69b-f04ea4297433','transfers.create','Mouvements','Transférer du stock entre emplacements'),
('74783300-2932-451c-b6c0-20288f829d4d','vouchers.view','Mouvements','Consulter et télécharger les bons d\'entrée et de sortie'),
('86f13220-0205-46dd-92ff-031d1e556fa4','storage_locations.manage','Référentiels','Gérer les emplacements de stockage'),
('8929a75c-9b66-4440-8f5b-dcf6c97d32ed','organization.manage','Organisation','Gérer départements, unités et services'),
('8a03f6d6-8c0f-49c3-8c76-7c5db25a4182','articles.deactivate','Articles','Activer / désactiver des articles'),
('96b425e7-2ce2-4ad2-9637-8326377b3f91','suppliers.manage','Référentiels','Gérer les fournisseurs'),
('9b2757fb-2719-4bee-90c2-94d5de548b2d','beneficiaries.manage','Organisation','Gérer les bénéficiaires'),
('9c99dad0-d36c-44a0-9383-7f52c6439501','users.manage','Administration','Créer, modifier et désactiver des utilisateurs'),
('9faca2c9-43af-4485-9eb4-49d7f28e3d2d','articles.view','Articles','Consulter les articles'),
('a1323197-f080-4aa0-a7b9-6b5ec60220b0','statistics.view','Statistiques','Consulter les statistiques de consommation'),
('b9f126da-6baa-45d0-8314-e3f4e02cae51','articles.create','Articles','Créer des articles'),
('c335f38a-569d-4ddc-9b57-8a9ecdc7c806','audit.view','Audit','Consulter les journaux d\'audit'),
('c47706dc-a64c-4734-929a-9f907dd8c219','dashboard.view','Tableau de bord','Consulter le tableau de bord'),
('c7535e8c-1eef-4d7a-b9ac-f2f9c7a910fa','organization.view','Organisation','Consulter départements, unités et services'),
('d1b3431c-5177-4b59-b4fd-a194bddfa11d','movements.view','Mouvements','Consulter les entrées, sorties et l’historique'),
('d5557a46-951e-426f-b4b5-b60e52f29a58','stock.view','Stock','Consulter l\'état du stock'),
('db9ca169-d612-4968-8c91-50438cd3d105','movements.cancel','Mouvements','Annuler un mouvement (avec justification)'),
('f0f5b4c8-90b4-4cb4-b931-da2fb333ab75','alerts.view','Alertes','Consulter les alertes'),
('f3f438de-4d26-432e-8c4d-1aaf867c008f','reports.view','Rapports','Consulter les rapports'),
('f942089b-ef96-43c5-a1ca-bec605612400','reports.export','Rapports','Exporter les rapports (PDF, Excel)');
/*!40000 ALTER TABLE `permissions` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `purchase_order_lines` (
  `id` char(36) NOT NULL,
  `order_id` char(36) NOT NULL,
  `article_id` char(36) NOT NULL,
  `quantity` int(11) NOT NULL,
  `unit_price` decimal(14,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `purchase_order_lines_order_id_article_id_key` (`order_id`,`article_id`),
  KEY `purchase_order_lines_article_id_idx` (`article_id`),
  CONSTRAINT `purchase_order_lines_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `purchase_order_lines_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `purchase_orders` (`id`),
  CONSTRAINT `purchase_order_lines_quantity_chk` CHECK (`quantity` > 0),
  CONSTRAINT `purchase_order_lines_price_chk` CHECK (`unit_price` is null or `unit_price` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `purchase_order_lines` WRITE;
/*!40000 ALTER TABLE `purchase_order_lines` DISABLE KEYS */;
/*!40000 ALTER TABLE `purchase_order_lines` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_purchase_order_lines_no_delete`
BEFORE DELETE ON `purchase_order_lines`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[COMMANDE_IMMUABLE] Une ligne de commande ne se supprime pas';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `purchase_orders` (
  `id` char(36) NOT NULL,
  `number` varchar(30) NOT NULL,
  `budget` enum('INVESTISSEMENT','EXPLOITATION') NOT NULL,
  `supplier_id` char(36) NOT NULL,
  `order_date` datetime(3) NOT NULL,
  `expected_date` date DEFAULT NULL,
  `reference` varchar(100) DEFAULT NULL,
  `note` text DEFAULT NULL,
  `status` enum('OUVERTE','SOLDEE','ANNULEE') NOT NULL DEFAULT 'OUVERTE',
  `closed_at` datetime(3) DEFAULT NULL,
  `closed_reason` text DEFAULT NULL,
  `created_by_id` char(36) NOT NULL,
  `closed_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `purchase_orders_number_key` (`number`),
  KEY `purchase_orders_budget_status_idx` (`budget`,`status`),
  KEY `purchase_orders_supplier_id_idx` (`supplier_id`),
  KEY `purchase_orders_created_by_id_idx` (`created_by_id`),
  KEY `purchase_orders_closed_by_id_idx` (`closed_by_id`),
  CONSTRAINT `purchase_orders_closed_by_id_fkey` FOREIGN KEY (`closed_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `purchase_orders_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `purchase_orders_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers` (`id`),
  CONSTRAINT `purchase_orders_closed_chk` CHECK (`status` = 'OUVERTE' and `closed_at` is null or `status` <> 'OUVERTE' and `closed_at` is not null and `closed_by_id` is not null and `closed_reason` is not null and char_length(trim(`closed_reason`)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `purchase_orders` WRITE;
/*!40000 ALTER TABLE `purchase_orders` DISABLE KEYS */;
/*!40000 ALTER TABLE `purchase_orders` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_purchase_orders_no_delete`
BEFORE DELETE ON `purchase_orders`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[COMMANDE_IMMUABLE] Une commande ne se supprime pas : soldez-la ou annulez-la';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `role_permissions` (
  `role_id` char(36) NOT NULL,
  `permission_id` char(36) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`role_id`,`permission_id`),
  KEY `role_permissions_permission_id_idx` (`permission_id`),
  CONSTRAINT `role_permissions_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `role_permissions_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `role_permissions` WRITE;
/*!40000 ALTER TABLE `role_permissions` DISABLE KEYS */;
INSERT INTO `role_permissions` (`role_id`, `permission_id`, `created_at`) VALUES ('6496a8f1-84ec-4428-bc10-6b35e02b6072','23f35851-d6b5-4689-9bec-aaaa444b1e56','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','382794e5-4b3c-4d0d-8585-97ceda084732','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','4b7588ef-66b2-4937-85ab-cff4c161f71a','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','57d736cc-9b82-40b2-af2e-f6052492189e','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','58752e4d-1a54-41c6-af4f-0671dc3fe910','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','6e872d74-7fe7-4ccd-bca9-b18b0a21e201','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','6f7d7ee4-2201-46eb-a6f3-18f16165460d','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','6fabfefe-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','70173af2-f752-4efe-8f2c-3c27bf660135','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','705656c1-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','70566737-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','705668c5-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','74625c3a-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','74783300-2932-451c-b6c0-20288f829d4d','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','86f13220-0205-46dd-92ff-031d1e556fa4','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','8a03f6d6-8c0f-49c3-8c76-7c5db25a4182','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','96b425e7-2ce2-4ad2-9637-8326377b3f91','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','9b2757fb-2719-4bee-90c2-94d5de548b2d','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','9faca2c9-43af-4485-9eb4-49d7f28e3d2d','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','a1323197-f080-4aa0-a7b9-6b5ec60220b0','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','b9f126da-6baa-45d0-8314-e3f4e02cae51','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','c335f38a-569d-4ddc-9b57-8a9ecdc7c806','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','c47706dc-a64c-4734-929a-9f907dd8c219','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','c7535e8c-1eef-4d7a-b9ac-f2f9c7a910fa','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','d1b3431c-5177-4b59-b4fd-a194bddfa11d','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','d5557a46-951e-426f-b4b5-b60e52f29a58','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','db9ca169-d612-4968-8c91-50438cd3d105','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','f0f5b4c8-90b4-4cb4-b931-da2fb333ab75','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','f3f438de-4d26-432e-8c4d-1aaf867c008f','2026-12-11 10:05:57.205'),
('6496a8f1-84ec-4428-bc10-6b35e02b6072','f942089b-ef96-43c5-a1ca-bec605612400','2026-12-11 10:05:57.205'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','4b7588ef-66b2-4937-85ab-cff4c161f71a','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','6e872d74-7fe7-4ccd-bca9-b18b0a21e201','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','6f7d7ee4-2201-46eb-a6f3-18f16165460d','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','705656c1-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','74783300-2932-451c-b6c0-20288f829d4d','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','9faca2c9-43af-4485-9eb4-49d7f28e3d2d','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','a1323197-f080-4aa0-a7b9-6b5ec60220b0','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','c335f38a-569d-4ddc-9b57-8a9ecdc7c806','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','c47706dc-a64c-4734-929a-9f907dd8c219','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','c7535e8c-1eef-4d7a-b9ac-f2f9c7a910fa','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','d1b3431c-5177-4b59-b4fd-a194bddfa11d','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','d5557a46-951e-426f-b4b5-b60e52f29a58','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','f0f5b4c8-90b4-4cb4-b931-da2fb333ab75','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','f3f438de-4d26-432e-8c4d-1aaf867c008f','2026-12-11 10:05:57.201'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','f942089b-ef96-43c5-a1ca-bec605612400','2026-12-11 10:05:57.201'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','048a0f3e-1839-46dc-b0ea-d984cbbf830f','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','1c390551-300a-4f7b-ba49-8bbdceaced1d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','23f35851-d6b5-4689-9bec-aaaa444b1e56','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','2af7995a-5d8b-4384-82f4-1be98a1f028a','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','382794e5-4b3c-4d0d-8585-97ceda084732','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','42f90551-5666-448d-9761-7ffc790c610b','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','4b7588ef-66b2-4937-85ab-cff4c161f71a','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','57d736cc-9b82-40b2-af2e-f6052492189e','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','58752e4d-1a54-41c6-af4f-0671dc3fe910','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','5dca1104-43b4-4f24-a295-ba587c037b8c','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','5e1900dd-598a-4aa5-b6df-8ba9972a0b48','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','6e872d74-7fe7-4ccd-bca9-b18b0a21e201','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','6f7d7ee4-2201-46eb-a6f3-18f16165460d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','6fabfefe-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','70173af2-f752-4efe-8f2c-3c27bf660135','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','705656c1-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','70566737-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','705668c5-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','72e4f70f-94ac-424c-bc4c-663b743eb5cc','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','74625c3a-f54a-11f1-b69b-f04ea4297433','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','74783300-2932-451c-b6c0-20288f829d4d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','86f13220-0205-46dd-92ff-031d1e556fa4','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','8929a75c-9b66-4440-8f5b-dcf6c97d32ed','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','8a03f6d6-8c0f-49c3-8c76-7c5db25a4182','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','96b425e7-2ce2-4ad2-9637-8326377b3f91','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','9b2757fb-2719-4bee-90c2-94d5de548b2d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','9c99dad0-d36c-44a0-9383-7f52c6439501','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','9faca2c9-43af-4485-9eb4-49d7f28e3d2d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','a1323197-f080-4aa0-a7b9-6b5ec60220b0','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','b9f126da-6baa-45d0-8314-e3f4e02cae51','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','c335f38a-569d-4ddc-9b57-8a9ecdc7c806','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','c47706dc-a64c-4734-929a-9f907dd8c219','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','c7535e8c-1eef-4d7a-b9ac-f2f9c7a910fa','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','d1b3431c-5177-4b59-b4fd-a194bddfa11d','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','d5557a46-951e-426f-b4b5-b60e52f29a58','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','db9ca169-d612-4968-8c91-50438cd3d105','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','f0f5b4c8-90b4-4cb4-b931-da2fb333ab75','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','f3f438de-4d26-432e-8c4d-1aaf867c008f','2026-12-11 10:05:57.195'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','f942089b-ef96-43c5-a1ca-bec605612400','2026-12-11 10:05:57.195');
/*!40000 ALTER TABLE `role_permissions` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `roles` (
  `id` char(36) NOT NULL,
  `code` enum('SUPER_ADMIN','ADMIN','GESMAT') NOT NULL,
  `name` varchar(100) NOT NULL,
  `description` text DEFAULT NULL,
  `is_system` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `roles_code_key` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `roles` WRITE;
/*!40000 ALTER TABLE `roles` DISABLE KEYS */;
INSERT INTO `roles` (`id`, `code`, `name`, `description`, `is_system`, `created_at`, `updated_at`) VALUES ('6496a8f1-84ec-4428-bc10-6b35e02b6072','GESMAT','Gestionnaire des matériels (GESMAT)','Responsable opérationnel du stock : articles, entrées, sorties, fournisseurs, inventaires.',1,'2026-12-11 10:05:57.203','2026-12-11 10:05:57.203'),
('b40861d7-1935-4c1d-bb03-01fe3bde5146','ADMIN','Administrateur','Consultation uniquement : tableau de bord, stocks, mouvements, rapports et audits.',1,'2026-12-11 10:05:57.199','2026-12-11 10:05:57.199'),
('ce804c80-5ed9-4407-ba87-02c56d30e032','SUPER_ADMIN','Super Administrateur','Tous les droits : utilisateurs, rôles, configuration, organisation et référentiels.',1,'2026-12-11 10:05:57.191','2026-12-11 10:05:57.191');
/*!40000 ALTER TABLE `roles` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `services` (
  `id` char(36) NOT NULL,
  `unit_id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `services_unit_id_name_key` (`unit_id`,`name`),
  KEY `services_unit_id_idx` (`unit_id`),
  CONSTRAINT `services_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `services` WRITE;
/*!40000 ALTER TABLE `services` DISABLE KEYS */;
/*!40000 ALTER TABLE `services` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_services_parent`
BEFORE UPDATE ON `services`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`unit_id` <=> OLD.`unit_id`)
     AND (EXISTS (SELECT 1 FROM `beneficiaries` WHERE `service_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `service_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `software_licenses` (
  `id` char(36) NOT NULL,
  `code` varchar(30) NOT NULL,
  `software` varchar(150) NOT NULL,
  `publisher` varchar(150) DEFAULT NULL,
  `version` varchar(50) DEFAULT NULL,
  `type` enum('PERPETUELLE','ABONNEMENT') NOT NULL,
  `seats` int(11) NOT NULL,
  `budget` enum('INVESTISSEMENT','EXPLOITATION') NOT NULL,
  `purchase_date` date DEFAULT NULL,
  `start_date` date DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `cost` decimal(14,2) DEFAULT NULL,
  `supplier_id` char(36) DEFAULT NULL,
  `contract_ref` varchar(100) DEFAULT NULL,
  `key_encrypted` text DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_by_id` char(36) DEFAULT NULL,
  `updated_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `software_licenses_code_key` (`code`),
  KEY `software_licenses_budget_status_idx` (`budget`,`status`),
  KEY `software_licenses_expiry_date_idx` (`expiry_date`),
  KEY `software_licenses_software_idx` (`software`),
  KEY `software_licenses_supplier_id_fkey` (`supplier_id`),
  KEY `software_licenses_created_by_id_fkey` (`created_by_id`),
  KEY `software_licenses_updated_by_id_fkey` (`updated_by_id`),
  CONSTRAINT `software_licenses_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `software_licenses_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers` (`id`) ON DELETE SET NULL,
  CONSTRAINT `software_licenses_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `software_licenses_seats_chk` CHECK (`seats` > 0),
  CONSTRAINT `software_licenses_cost_chk` CHECK (`cost` is null or `cost` >= 0),
  CONSTRAINT `software_licenses_subscription_chk` CHECK (`type` <> 'ABONNEMENT' or `expiry_date` is not null),
  CONSTRAINT `software_licenses_dates_chk` CHECK (`start_date` is null or `expiry_date` is null or `expiry_date` >= `start_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `software_licenses` WRITE;
/*!40000 ALTER TABLE `software_licenses` DISABLE KEYS */;
/*!40000 ALTER TABLE `software_licenses` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_balances` (
  `article_id` char(36) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 0,
  `total_entries` int(11) NOT NULL DEFAULT 0,
  `total_exits` int(11) NOT NULL DEFAULT 0,
  `total_adjustments` int(11) NOT NULL DEFAULT 0,
  `last_movement_at` datetime(3) DEFAULT NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`article_id`),
  KEY `stock_balances_quantity_idx` (`quantity`),
  CONSTRAINT `stock_balances_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `stock_balances_quantity_chk` CHECK (`quantity` >= 0),
  CONSTRAINT `stock_balances_totals_chk` CHECK (`total_entries` >= 0 and `total_exits` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_balances` WRITE;
/*!40000 ALTER TABLE `stock_balances` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_balances` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_location_balances` (
  `article_id` char(36) NOT NULL,
  `location_id` char(36) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 0,
  `updated_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`article_id`,`location_id`),
  KEY `stock_location_balances_location_id_idx` (`location_id`),
  CONSTRAINT `stock_location_balances_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `stock_location_balances_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `storage_locations` (`id`),
  CONSTRAINT `stock_location_balances_quantity_chk` CHECK (`quantity` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_location_balances` WRITE;
/*!40000 ALTER TABLE `stock_location_balances` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_location_balances` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_movement_items` (
  `id` char(36) NOT NULL,
  `movement_id` char(36) NOT NULL,
  `article_id` char(36) NOT NULL,
  `direction` enum('ENTRANT','SORTANT') NOT NULL,
  `quantity` int(11) NOT NULL,
  `unit_price` decimal(14,2) DEFAULT NULL,
  `stock_before` int(11) NOT NULL DEFAULT 0,
  `stock_after` int(11) NOT NULL DEFAULT 0,
  `observation` text DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `location_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_movement_items_movement_id_article_id_key` (`movement_id`,`article_id`),
  KEY `stock_movement_items_article_id_idx` (`article_id`),
  KEY `stock_movement_items_location_id_idx` (`location_id`),
  CONSTRAINT `stock_movement_items_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `stock_movement_items_location_id_fkey` FOREIGN KEY (`location_id`) REFERENCES `storage_locations` (`id`),
  CONSTRAINT `stock_movement_items_movement_id_fkey` FOREIGN KEY (`movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `stock_movement_items_quantity_chk` CHECK (`quantity` > 0),
  CONSTRAINT `stock_movement_items_unit_price_chk` CHECK (`unit_price` is null or `unit_price` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_movement_items` WRITE;
/*!40000 ALTER TABLE `stock_movement_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_movement_items` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_items_budget`
BEFORE INSERT ON `stock_movement_items`
FOR EACH ROW
BEGIN
  DECLARE v_budget  VARCHAR(20);
  DECLARE v_article VARCHAR(20);
  DECLARE v_label   VARCHAR(200);
  DECLARE v_msg     VARCHAR(500);

  SELECT m.`budget` INTO v_budget FROM `stock_movements` m WHERE m.`id` = NEW.`movement_id`;
  SELECT a.`budget`, LEFT(a.`designation`, 150) INTO v_article, v_label
    FROM `articles` a WHERE a.`id` = NEW.`article_id`;

  IF v_budget IS NOT NULL AND v_article <> v_budget THEN
    SET v_msg = CONCAT('GESTOCK[BUDGET_MIXTE] L''article ', v_label, ' relève du budget ',
                       IF(v_article = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'),
                       ' : il ne peut pas figurer sur un bon du budget ',
                       IF(v_budget = 'INVESTISSEMENT', 'd''investissement', 'd''exploitation'));
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_items_apply`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_items_no_update`
BEFORE UPDATE ON `stock_movement_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_items_no_delete`
BEFORE DELETE ON `stock_movement_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un mouvement validé ne peuvent être ni modifiées ni supprimées : annulez le mouvement ou faites une régularisation';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_movements` (
  `id` char(36) NOT NULL,
  `number` varchar(30) NOT NULL,
  `type` enum('ENTREE','SORTIE','REGULARISATION') NOT NULL,
  `status` enum('VALIDE','ANNULE') NOT NULL DEFAULT 'VALIDE',
  `budget` enum('INVESTISSEMENT','EXPLOITATION') DEFAULT NULL,
  `movement_date` datetime(3) NOT NULL,
  `is_historical` tinyint(1) NOT NULL DEFAULT 0,
  `supplier_id` char(36) DEFAULT NULL,
  `invoice_number` varchar(100) DEFAULT NULL,
  `beneficiary_id` char(36) DEFAULT NULL,
  `department_id` char(36) DEFAULT NULL,
  `unit_id` char(36) DEFAULT NULL,
  `service_id` char(36) DEFAULT NULL,
  `reason` text DEFAULT NULL,
  `observation` text DEFAULT NULL,
  `created_by_id` char(36) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `cancelled_by_id` char(36) DEFAULT NULL,
  `cancelled_at` datetime(3) DEFAULT NULL,
  `cancel_reason` text DEFAULT NULL,
  `location` varchar(150) DEFAULT NULL,
  `purchase_order_id` char(36) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_movements_number_key` (`number`),
  KEY `stock_movements_type_status_movement_date_idx` (`type`,`status`,`movement_date`),
  KEY `stock_movements_movement_date_idx` (`movement_date`),
  KEY `stock_movements_supplier_id_idx` (`supplier_id`),
  KEY `stock_movements_beneficiary_id_idx` (`beneficiary_id`),
  KEY `stock_movements_department_id_idx` (`department_id`),
  KEY `stock_movements_unit_id_idx` (`unit_id`),
  KEY `stock_movements_service_id_idx` (`service_id`),
  KEY `stock_movements_created_by_id_idx` (`created_by_id`),
  KEY `stock_movements_cancelled_by_id_fkey` (`cancelled_by_id`),
  KEY `stock_movements_budget_type_status_movement_date_idx` (`budget`,`type`,`status`,`movement_date`),
  KEY `stock_movements_purchase_order_id_idx` (`purchase_order_id`),
  CONSTRAINT `stock_movements_beneficiary_id_fkey` FOREIGN KEY (`beneficiary_id`) REFERENCES `beneficiaries` (`id`),
  CONSTRAINT `stock_movements_cancelled_by_id_fkey` FOREIGN KEY (`cancelled_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `stock_movements_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `stock_movements_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`),
  CONSTRAINT `stock_movements_purchase_order_id_fkey` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders` (`id`),
  CONSTRAINT `stock_movements_service_id_fkey` FOREIGN KEY (`service_id`) REFERENCES `services` (`id`),
  CONSTRAINT `stock_movements_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers` (`id`),
  CONSTRAINT `stock_movements_unit_id_fkey` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`),
  CONSTRAINT `stock_movements_entree_chk` CHECK (`type` <> 'ENTREE' or `beneficiary_id` is null),
  CONSTRAINT `stock_movements_regularisation_chk` CHECK (`type` <> 'REGULARISATION' or `reason` is not null and char_length(trim(`reason`)) > 0),
  CONSTRAINT `stock_movements_annulation_chk` CHECK (`status` <> 'ANNULE' or `cancelled_at` is not null and `cancelled_by_id` is not null and `cancel_reason` is not null and char_length(trim(`cancel_reason`)) > 0),
  CONSTRAINT `stock_movements_location_chk` CHECK (`location` is null or `type` = 'SORTIE' and char_length(trim(`location`)) > 0),
  CONSTRAINT `stock_movements_purchase_order_chk` CHECK (`purchase_order_id` is null or `type` = 'ENTREE'),
  CONSTRAINT `stock_movements_sortie_chk` CHECK (`type` <> 'SORTIE' or `department_id` is not null and (`beneficiary_id` is null or `unit_id` is not null and `service_id` is not null) and (`service_id` is null or `unit_id` is not null) and `reason` is not null and char_length(trim(`reason`)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_movements` WRITE;
/*!40000 ALTER TABLE `stock_movements` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_movements` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_movements_budget_required`
BEFORE INSERT ON `stock_movements`
FOR EACH ROW
BEGIN
  IF NEW.`budget` IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[BUDGET_REQUIS] Un bon doit appartenir au budget d''investissement ou d''exploitation';
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_movements_hierarchy`
BEFORE INSERT ON `stock_movements`
FOR EACH ROW
BEGIN
  IF NEW.`type` = 'SORTIE' AND NEW.`department_id` IS NOT NULL
     AND NEW.`unit_id` IS NOT NULL AND NEW.`service_id` IS NOT NULL THEN
    CALL gestock_check_org_hierarchy(NEW.`department_id`, NEW.`unit_id`, NEW.`service_id`);
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_movements_protect`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_movements_cancel`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_movements_no_delete`
BEFORE DELETE ON `stock_movements`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un mouvement ne peut pas être supprimé : utilisez l''annulation';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_transfer_items` (
  `id` char(36) NOT NULL,
  `transfer_id` char(36) NOT NULL,
  `article_id` char(36) NOT NULL,
  `quantity` int(11) NOT NULL,
  `from_before` int(11) NOT NULL DEFAULT 0,
  `to_before` int(11) NOT NULL DEFAULT 0,
  `observation` text DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_transfer_items_transfer_id_article_id_key` (`transfer_id`,`article_id`),
  KEY `stock_transfer_items_article_id_idx` (`article_id`),
  CONSTRAINT `stock_transfer_items_article_id_fkey` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`),
  CONSTRAINT `stock_transfer_items_transfer_id_fkey` FOREIGN KEY (`transfer_id`) REFERENCES `stock_transfers` (`id`),
  CONSTRAINT `stock_transfer_items_quantity_chk` CHECK (`quantity` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_transfer_items` WRITE;
/*!40000 ALTER TABLE `stock_transfer_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_transfer_items` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfer_items_apply`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfer_items_no_update`
BEFORE UPDATE ON `stock_transfer_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un transfert ne peuvent être ni modifiées ni supprimées : annulez le transfert';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfer_items_no_delete`
BEFORE DELETE ON `stock_transfer_items`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Les lignes d''un transfert ne peuvent être ni modifiées ni supprimées : annulez le transfert';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `stock_transfers` (
  `id` char(36) NOT NULL,
  `number` varchar(30) NOT NULL,
  `status` enum('VALIDE','ANNULE') NOT NULL DEFAULT 'VALIDE',
  `budget` enum('INVESTISSEMENT','EXPLOITATION') NOT NULL,
  `transfer_date` datetime(3) NOT NULL,
  `from_location_id` char(36) NOT NULL,
  `to_location_id` char(36) NOT NULL,
  `reason` text DEFAULT NULL,
  `observation` text DEFAULT NULL,
  `created_by_id` char(36) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `cancelled_by_id` char(36) DEFAULT NULL,
  `cancelled_at` datetime(3) DEFAULT NULL,
  `cancel_reason` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_transfers_number_key` (`number`),
  KEY `stock_transfers_budget_status_transfer_date_idx` (`budget`,`status`,`transfer_date`),
  KEY `stock_transfers_transfer_date_idx` (`transfer_date`),
  KEY `stock_transfers_from_location_id_idx` (`from_location_id`),
  KEY `stock_transfers_to_location_id_idx` (`to_location_id`),
  KEY `stock_transfers_created_by_id_idx` (`created_by_id`),
  KEY `stock_transfers_cancelled_by_id_fkey` (`cancelled_by_id`),
  CONSTRAINT `stock_transfers_cancelled_by_id_fkey` FOREIGN KEY (`cancelled_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `stock_transfers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `stock_transfers_from_location_id_fkey` FOREIGN KEY (`from_location_id`) REFERENCES `storage_locations` (`id`),
  CONSTRAINT `stock_transfers_to_location_id_fkey` FOREIGN KEY (`to_location_id`) REFERENCES `storage_locations` (`id`),
  CONSTRAINT `stock_transfers_locations_chk` CHECK (`from_location_id` <> `to_location_id`),
  CONSTRAINT `stock_transfers_cancel_chk` CHECK (`status` = 'VALIDE' or `cancelled_at` is not null and `cancelled_by_id` is not null and `cancel_reason` is not null and char_length(trim(`cancel_reason`)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_transfers` WRITE;
/*!40000 ALTER TABLE `stock_transfers` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_transfers` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfers_protect`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfers_cancel`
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
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_transfers_no_delete`
BEFORE DELETE ON `stock_transfers`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[MOUVEMENT_IMMUABLE] Un transfert ne peut pas être supprimé : annulez-le avec une justification';
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `storage_locations` (
  `id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `storage_locations_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `storage_locations` WRITE;
/*!40000 ALTER TABLE `storage_locations` DISABLE KEYS */;
INSERT INTO `storage_locations` (`id`, `name`, `description`, `status`, `created_at`, `updated_at`, `is_default`) VALUES ('74423976-f54a-11f1-b69b-f04ea4297433','Magasin principal','Emplacement par défaut créé lors de la mise en place du stock par emplacement','ACTIF','2026-12-11 10:05:55.134','2026-12-11 10:05:55.134',1);
/*!40000 ALTER TABLE `storage_locations` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `suppliers` (
  `id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `contact_person` varchar(150) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `email` varchar(255) DEFAULT NULL,
  `address` text DEFAULT NULL,
  `tax_id` varchar(50) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `suppliers_name_key` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `suppliers` WRITE;
/*!40000 ALTER TABLE `suppliers` DISABLE KEYS */;
/*!40000 ALTER TABLE `suppliers` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `system_settings` (
  `key` varchar(100) NOT NULL,
  `value` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL CHECK (json_valid(`value`)),
  `description` text DEFAULT NULL,
  `updated_by_id` char(36) DEFAULT NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`key`),
  KEY `system_settings_updated_by_id_fkey` (`updated_by_id`),
  CONSTRAINT `system_settings_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `system_settings` WRITE;
/*!40000 ALTER TABLE `system_settings` DISABLE KEYS */;
INSERT INTO `system_settings` (`key`, `value`, `description`, `updated_by_id`, `updated_at`) VALUES ('app.timezone','\"Africa/Kinshasa\"','Fuseau horaire des rapports et tâches planifiées',NULL,'2026-12-11 10:05:57.266'),
('documents.adjustmentPrefix','\"RG\"','Préfixe des régularisations',NULL,'2026-12-11 10:05:57.243'),
('documents.entryPrefix','\"BE\"','Préfixe des bons d\'entrée',NULL,'2026-12-11 10:05:57.238'),
('documents.exitPrefix','\"BS\"','Préfixe des bons de sortie',NULL,'2026-12-11 10:05:57.240'),
('documents.transferPrefix','\"TR\"','Préfixe des transferts entre emplacements',NULL,'2026-12-11 10:05:57.255'),
('organization.address','\"\"','Adresse imprimée sur les documents',NULL,'2026-12-11 10:05:57.233'),
('organization.name','\"Mon Organisation\"','Nom de l\'organisation affiché sur les bons et rapports',NULL,'2026-12-11 10:05:57.229'),
('organization.phone','\"\"','Téléphone imprimé sur les documents',NULL,'2026-12-11 10:05:57.236'),
('security.sessionTimeoutMinutes','30','Déconnexion après inactivité (minutes)',NULL,'2026-12-11 10:05:57.264'),
('stock.defaultCriticalThreshold','2','Seuil critique proposé à la création d’un article',NULL,'2026-12-11 10:05:57.261'),
('stock.defaultMinThreshold','5','Seuil minimum proposé à la création d’un article',NULL,'2026-12-11 10:05:57.258');
/*!40000 ALTER TABLE `system_settings` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `units` (
  `id` char(36) NOT NULL,
  `department_id` char(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `units_department_id_name_key` (`department_id`,`name`),
  KEY `units_department_id_idx` (`department_id`),
  CONSTRAINT `units_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `units` WRITE;
/*!40000 ALTER TABLE `units` DISABLE KEYS */;
/*!40000 ALTER TABLE `units` ENABLE KEYS */;
UNLOCK TABLES;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
DELIMITER ;;
/*!50003 CREATE*/ /*!50017 */ /*!50003 TRIGGER `trg_units_parent`
BEFORE UPDATE ON `units`
FOR EACH ROW
BEGIN
  IF NOT (NEW.`department_id` <=> OLD.`department_id`)
     AND (EXISTS (SELECT 1 FROM `services` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `beneficiaries` WHERE `unit_id` = OLD.`id`)
       OR EXISTS (SELECT 1 FROM `stock_movements` WHERE `unit_id` = OLD.`id`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_UTILISEE] Impossible de changer le rattachement : cet élément est déjà utilisé (sous-éléments, bénéficiaires ou mouvements)';
  END IF;
END */;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `units_of_measure` (
  `id` char(36) NOT NULL,
  `name` varchar(50) NOT NULL,
  `abbreviation` varchar(15) NOT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `units_of_measure_name_key` (`name`),
  UNIQUE KEY `units_of_measure_abbreviation_key` (`abbreviation`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `units_of_measure` WRITE;
/*!40000 ALTER TABLE `units_of_measure` DISABLE KEYS */;
/*!40000 ALTER TABLE `units_of_measure` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_permission_overrides` (
  `user_id` char(36) NOT NULL,
  `permission_id` char(36) NOT NULL,
  `granted` tinyint(1) NOT NULL,
  `created_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`user_id`,`permission_id`),
  KEY `user_permission_overrides_permission_id_idx` (`permission_id`),
  KEY `user_permission_overrides_created_by_id_idx` (`created_by_id`),
  CONSTRAINT `user_permission_overrides_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `user_permission_overrides_permission_id_fkey` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `user_permission_overrides_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `user_permission_overrides` WRITE;
/*!40000 ALTER TABLE `user_permission_overrides` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_permission_overrides` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_sessions` (
  `id` char(36) NOT NULL,
  `user_id` char(36) NOT NULL,
  `refresh_token_hash` varchar(128) NOT NULL,
  `previous_token_hash` varchar(128) DEFAULT NULL,
  `rotated_at` datetime(3) DEFAULT NULL,
  `ip_address` varchar(64) DEFAULT NULL,
  `user_agent` varchar(500) DEFAULT NULL,
  `expires_at` datetime(3) NOT NULL,
  `revoked_at` datetime(3) DEFAULT NULL,
  `revoked_reason` varchar(30) DEFAULT NULL,
  `last_used_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_sessions_refresh_token_hash_key` (`refresh_token_hash`),
  UNIQUE KEY `user_sessions_previous_token_hash_key` (`previous_token_hash`),
  KEY `user_sessions_user_id_idx` (`user_id`),
  KEY `user_sessions_expires_at_idx` (`expires_at`),
  CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `user_sessions` WRITE;
/*!40000 ALTER TABLE `user_sessions` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_sessions` ENABLE KEYS */;
UNLOCK TABLES;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` char(36) NOT NULL,
  `email` varchar(255) NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `password_hash` varchar(255) NOT NULL,
  `role_id` char(36) NOT NULL,
  `status` enum('ACTIF','INACTIF') NOT NULL DEFAULT 'ACTIF',
  `must_change_password` tinyint(1) NOT NULL DEFAULT 0,
  `failed_login_count` int(11) NOT NULL DEFAULT 0,
  `locked_until` datetime(3) DEFAULT NULL,
  `last_login_at` datetime(3) DEFAULT NULL,
  `password_changed_at` datetime(3) DEFAULT NULL,
  `created_by_id` char(36) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT current_timestamp(3),
  `updated_at` datetime(3) NOT NULL,
  `access_be` tinyint(1) NOT NULL DEFAULT 1,
  `access_bi` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_key` (`email`),
  KEY `users_role_id_idx` (`role_id`),
  KEY `users_status_idx` (`status`),
  KEY `users_created_by_id_fkey` (`created_by_id`),
  CONSTRAINT `users_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `users_role_id_fkey` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`),
  CONSTRAINT `users_failed_login_count_chk` CHECK (`failed_login_count` >= 0),
  CONSTRAINT `users_budget_access_chk` CHECK (`access_bi` <> 0 or `access_be` <> 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;
SET @saved_cs_client     = @@character_set_client;
SET character_set_client = utf8mb4;
/*!50001 CREATE VIEW `v_stock_state` AS SELECT
 1 AS `article_id`,
  1 AS `designation`,
  1 AS `nature`,
  1 AS `budget`,
  1 AS `status`,
  1 AS `category_id`,
  1 AS `category_name`,
  1 AS `unit_abbreviation`,
  1 AS `initial_stock`,
  1 AS `total_entries`,
  1 AS `total_exits`,
  1 AS `total_adjustments`,
  1 AS `computed_quantity`,
  1 AS `available_quantity`,
  1 AS `ecart`,
  1 AS `min_threshold`,
  1 AS `critical_threshold`,
  1 AS `stock_state`,
  1 AS `last_movement_at` */;
SET character_set_client = @saved_cs_client;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
DELIMITER ;;
CREATE  FUNCTION `gestock_next_document_number`(p_prefix VARCHAR(10), p_date DATETIME(3)) RETURNS varchar(30) CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci
    MODIFIES SQL DATA
BEGIN
  DECLARE v_key   VARCHAR(30) DEFAULT CONCAT(p_prefix, '-', YEAR(COALESCE(p_date, UTC_TIMESTAMP(3))));
  DECLARE v_value INT;

  INSERT INTO `document_sequences` (`key`, `last_value`, `updated_at`)
  VALUES (v_key, 1, UTC_TIMESTAMP(3))
  ON DUPLICATE KEY UPDATE `last_value` = `last_value` + 1, `updated_at` = UTC_TIMESTAMP(3);

  SELECT `last_value` INTO v_value FROM `document_sequences` WHERE `key` = v_key FOR UPDATE;

  RETURN CONCAT(v_key, '-', LPAD(v_value, 5, '0'));
END ;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50003 SET @saved_sql_mode       = @@sql_mode */ ;
/*!50003 SET sql_mode              = 'NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION' */ ;
/*!50003 SET @saved_cs_client      = @@character_set_client */ ;
/*!50003 SET @saved_cs_results     = @@character_set_results */ ;
/*!50003 SET @saved_col_connection = @@collation_connection */ ;
/*!50003 SET character_set_client  = utf8mb4 */ ;
/*!50003 SET character_set_results = utf8mb4 */ ;
/*!50003 SET collation_connection  = utf8mb4_general_ci */ ;
DELIMITER ;;
CREATE  PROCEDURE `gestock_check_org_hierarchy`(
  IN p_department CHAR(36), IN p_unit CHAR(36), IN p_service CHAR(36)
)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM `units` WHERE `id` = p_unit AND `department_id` = p_department) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] L''unité n''appartient pas au département choisi';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM `services` WHERE `id` = p_service AND `unit_id` = p_unit) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'GESTOCK[HIERARCHIE_INVALIDE] Le service n''appartient pas à l''unité choisie';
  END IF;
END ;;
DELIMITER ;
/*!50003 SET sql_mode              = @saved_sql_mode */ ;
/*!50003 SET character_set_client  = @saved_cs_client */ ;
/*!50003 SET character_set_results = @saved_cs_results */ ;
/*!50003 SET collation_connection  = @saved_col_connection */ ;
/*!50001 DROP VIEW IF EXISTS `v_stock_state`*/;
/*!50001 SET @saved_cs_client          = @@character_set_client */;
/*!50001 SET @saved_cs_results         = @@character_set_results */;
/*!50001 SET @saved_col_connection     = @@collation_connection */;
/*!50001 SET character_set_client      = utf8mb4 */;
/*!50001 SET character_set_results     = utf8mb4 */;
/*!50001 SET collation_connection      = utf8mb4_general_ci */;
/*!50001 CREATE ALGORITHM=UNDEFINED */
/*!50013  SQL SECURITY INVOKER */
/*!50001 VIEW `v_stock_state` AS select `a`.`id` AS `article_id`,`a`.`designation` AS `designation`,`a`.`nature` AS `nature`,`a`.`budget` AS `budget`,`a`.`status` AS `status`,`c`.`id` AS `category_id`,`c`.`name` AS `category_name`,`u`.`abbreviation` AS `unit_abbreviation`,`a`.`initial_stock` AS `initial_stock`,cast(coalesce(`mv`.`total_entries`,0) as signed) AS `total_entries`,cast(coalesce(`mv`.`total_exits`,0) as signed) AS `total_exits`,cast(coalesce(`mv`.`total_adjustments`,0) as signed) AS `total_adjustments`,cast(`a`.`initial_stock` + coalesce(`mv`.`total_entries`,0) - coalesce(`mv`.`total_exits`,0) + coalesce(`mv`.`total_adjustments`,0) as signed) AS `computed_quantity`,`b`.`quantity` AS `available_quantity`,cast(`b`.`quantity` - (`a`.`initial_stock` + coalesce(`mv`.`total_entries`,0) - coalesce(`mv`.`total_exits`,0) + coalesce(`mv`.`total_adjustments`,0)) as signed) AS `ecart`,`a`.`min_threshold` AS `min_threshold`,`a`.`critical_threshold` AS `critical_threshold`,case when `b`.`quantity` <= 0 then 'RUPTURE' when `b`.`quantity` <= `a`.`critical_threshold` then 'CRITIQUE' when `b`.`quantity` <= `a`.`min_threshold` then 'FAIBLE' else 'NORMAL' end AS `stock_state`,`b`.`last_movement_at` AS `last_movement_at` from ((((`articles` `a` join `categories` `c` on(`c`.`id` = `a`.`category_id`)) join `units_of_measure` `u` on(`u`.`id` = `a`.`unit_of_measure_id`)) join `stock_balances` `b` on(`b`.`article_id` = `a`.`id`)) left join (select `i`.`article_id` AS `article_id`,sum(if(`m`.`type` = 'ENTREE',`i`.`quantity`,0)) AS `total_entries`,sum(if(`m`.`type` = 'SORTIE',`i`.`quantity`,0)) AS `total_exits`,sum(if(`m`.`type` = 'REGULARISATION',if(`i`.`direction` = 'ENTRANT',`i`.`quantity`,-`i`.`quantity`),0)) AS `total_adjustments` from (`stock_movement_items` `i` join `stock_movements` `m` on(`m`.`id` = `i`.`movement_id`)) where `m`.`status` = 'VALIDE' group by `i`.`article_id`) `mv` on(`mv`.`article_id` = `a`.`id`)) */;
/*!50001 SET character_set_client      = @saved_cs_client */;
/*!50001 SET character_set_results     = @saved_cs_results */;
/*!50001 SET collation_connection      = @saved_col_connection */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;


-- -----------------------------------------------------------------------------
--  Fin du script. Étapes suivantes (voir la procédure d'installation) :
--    cd C:\GESTOCK-IT\backend
--    npx prisma migrate deploy     -> « No pending migrations to apply »
--    npm run seed:base             -> crée le Super Administrateur
-- -----------------------------------------------------------------------------
