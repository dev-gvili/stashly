-- Tripwire's "Scan before sharing" switch. Off for everyone, existing users
-- included: turning it on downloads a 181 MB model.

-- AlterTable
ALTER TABLE "UserPreference" ADD COLUMN     "aiShareScan" BOOLEAN NOT NULL DEFAULT false;

