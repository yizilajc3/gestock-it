-- Agents (bénéficiaires) sans matricule : identification par le nom et le rattachement.
-- Les doublons (même nom complet dans un même service) sont refusés par l'API.

-- DropIndex
DROP INDEX `beneficiaries_matricule_key` ON `beneficiaries`;

-- AlterTable
ALTER TABLE `beneficiaries` DROP COLUMN `matricule`;

-- CreateIndex
CREATE INDEX `beneficiaries_service_id_last_name_first_name_idx` ON `beneficiaries`(`service_id`, `last_name`, `first_name`);

