-- AlterTable
ALTER TABLE "user_sessions" ADD COLUMN     "previous_token_hash" VARCHAR(128),
ADD COLUMN     "revoked_reason" VARCHAR(30),
ADD COLUMN     "rotated_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_previous_token_hash_key" ON "user_sessions"("previous_token_hash");

