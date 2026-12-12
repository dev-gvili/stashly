-- Earmark's "Sound search" switch. Off for everyone, existing users included:
-- turning it on downloads a 36–63 MB model.

-- AlterTable
ALTER TABLE "UserPreference" ADD COLUMN     "aiSoundSearch" BOOLEAN NOT NULL DEFAULT false;
