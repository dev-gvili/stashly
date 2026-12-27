-- The search compares only the owner's own vectors (`searchSpace`), so nothing
-- reads these four indexes: one index over every drive returned 0 of a small
-- drive's 60 passages. They only slowed each save and took disk space.
-- No row is deleted, and they can be built again from the same vectors.
DROP INDEX "SpaceVector_text_idx";
DROP INDEX "SpaceVector_text_en_idx";
DROP INDEX "SpaceVector_photo_idx";
DROP INDEX "SpaceVector_frame_idx";
