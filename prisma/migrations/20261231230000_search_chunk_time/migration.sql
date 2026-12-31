-- Where in a recording a speech passage is said, in seconds. Two optional
-- columns with no default, so no existing row is rewritten: every passage that
-- is there keeps NULL in both. No index: the unique ("itemId", "ord") already
-- reads a recording in order. Approved by the owner on 31 Dec 2026.
-- See docs/speech-plan.md, "Where the text is saved".

-- AlterTable
ALTER TABLE "SearchChunk" ADD COLUMN     "tEnd" DOUBLE PRECISION,
ADD COLUMN     "tStart" DOUBLE PRECISION;
