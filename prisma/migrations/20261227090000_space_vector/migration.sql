-- One Space's vectors: one row for each passage, photo or video frame the
-- model read. See prisma/models/space-vector.prisma and docs/one-space-plan.md.
-- Nothing existing is changed.

-- CreateEnum
CREATE TYPE "SpaceKind" AS ENUM ('text', 'text_en', 'photo', 'frame');

-- CreateTable
CREATE TABLE "SpaceVector" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "SpaceKind" NOT NULL,
    "ord" INTEGER NOT NULL,
    "chunkId" TEXT,
    "tStart" DOUBLE PRECISION,
    "model" TEXT NOT NULL,
    "vector" vector(768) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceVector_pkey" PRIMARY KEY ("id")
);

-- One cosine index per kind: the kinds are searched and scored apart, and
-- pictures would otherwise crowd the passages out of one shared index. Written
-- by hand because Prisma can't express an HNSW operator class; the names match
-- the ones the schema declares. m = 16 and ef_construction = 64 are pgvector's
-- defaults, as for SearchChunk and AudioMoment.
CREATE INDEX "SpaceVector_text_idx"
  ON "SpaceVector" USING hnsw ("vector" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64) WHERE ("kind" = 'text');
CREATE INDEX "SpaceVector_text_en_idx"
  ON "SpaceVector" USING hnsw ("vector" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64) WHERE ("kind" = 'text_en');
CREATE INDEX "SpaceVector_photo_idx"
  ON "SpaceVector" USING hnsw ("vector" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64) WHERE ("kind" = 'photo');
CREATE INDEX "SpaceVector_frame_idx"
  ON "SpaceVector" USING hnsw ("vector" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64) WHERE ("kind" = 'frame');

-- CreateIndex
CREATE INDEX "SpaceVector_chunkId_idx" ON "SpaceVector"("chunkId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaceVector_itemId_kind_ord_key" ON "SpaceVector"("itemId", "kind", "ord");

-- AddForeignKey
ALTER TABLE "SpaceVector" ADD CONSTRAINT "SpaceVector_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceVector" ADD CONSTRAINT "SpaceVector_chunkId_fkey" FOREIGN KEY ("chunkId") REFERENCES "SearchChunk"("id") ON DELETE CASCADE ON UPDATE CASCADE;
