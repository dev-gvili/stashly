-- One row per AI feature and item: that the feature ran, and which model files
-- made the result. See prisma/models/derived-artifact.prisma.

-- CreateTable
CREATE TABLE "DerivedArtifact" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "featureId" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "models" JSONB,
    "s3Keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DerivedArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DerivedArtifact_itemId_featureId_key" ON "DerivedArtifact"("itemId", "featureId");

-- AddForeignKey
ALTER TABLE "DerivedArtifact" ADD CONSTRAINT "DerivedArtifact_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Results made before this table. The model files behind captions and OCR
-- weren't recorded, so "models" stays NULL. Saved depth maps and narrations are
-- in S3, where SQL can't see them: they get a row the next time they are made.

-- Captions: saved in one transaction with the description (saveImageCaption),
-- so one that exists is complete. Images only: a Markdown heading can have the
-- same section name.
INSERT INTO "DerivedArtifact" ("id", "itemId", "featureId", "schemaVersion", "status", "createdAt")
SELECT 'dart_' || substr(md5(random()::text || c."itemId"), 1, 22), c."itemId", 'caption', 1, 'complete', max(c."createdAt")
FROM "SearchChunk" c
JOIN "Item" i ON i."id" = c."itemId"
WHERE c."section" = 'AI description' AND i."category" = 'image' AND i."description" <> ''
GROUP BY c."itemId";

-- OCR: only a page read by OCR has a page number (appendSearchPage). Pages are
-- saved one by one, so nothing says whether the run reached the last one.
INSERT INTO "DerivedArtifact" ("id", "itemId", "featureId", "schemaVersion", "status", "createdAt")
SELECT 'dart_' || substr(md5(random()::text || c."itemId"), 1, 22), c."itemId", 'ocr', 1, 'unknown', max(c."createdAt")
FROM "SearchChunk" c
WHERE c."pageNum" IS NOT NULL
GROUP BY c."itemId";

-- Tripwire recorded its model file, version and status. It didn't record the
-- dtype or backend, so those keys are left out.
INSERT INTO "DerivedArtifact" ("id", "itemId", "featureId", "schemaVersion", "status", "models", "createdAt")
SELECT 'dart_' || substr(md5(random()::text || s."itemId"), 1, 22), s."itemId", 'tripwire', s."detectorsVersion", s."status",
  CASE WHEN s."modelRepo" IS NULL THEN '[]'::jsonb
    ELSE jsonb_build_array(jsonb_build_object('repo', s."modelRepo", 'revision', s."modelRevision", 'file', s."modelFile"))
  END,
  s."scannedAt"
FROM "SensitiveScan" s;
