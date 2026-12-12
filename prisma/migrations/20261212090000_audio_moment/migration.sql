-- Earmark's sound index: one row per stretch of an audio or video item's sound
-- track, with its 512-dim CLAP audio embedding. See
-- prisma/models/audio-moment.prisma.

-- CreateTable
CREATE TABLE "AudioMoment" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "tStart" DOUBLE PRECISION NOT NULL,
    "tEnd" DOUBLE PRECISION NOT NULL,
    "vector" vector(512) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AudioMoment_pkey" PRIMARY KEY ("id")
);

-- A sound search orders by `vector <=> $1`, which a btree can't answer.
-- Prisma can't express an HNSW index with an operator class, so it is written
-- here under the name that `@@index([vector], map: "AudioMoment_vector_idx")`
-- declares, as `SearchChunk_vector_idx` is
-- (20260815000000_search_query_indexes). m = 16 and ef_construction = 64 are
-- pgvector's defaults, the same as SearchChunk's.
CREATE INDEX "AudioMoment_vector_idx"
  ON "AudioMoment" USING hnsw ("vector" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- CreateIndex
CREATE UNIQUE INDEX "AudioMoment_itemId_tStart_key" ON "AudioMoment"("itemId", "tStart");

-- AddForeignKey
ALTER TABLE "AudioMoment" ADD CONSTRAINT "AudioMoment_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
