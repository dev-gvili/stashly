-- Tripwire: one scan per item (its existence means "scanned") and its findings,
-- stored as offsets only. See prisma/models/sensitive.prisma.

-- CreateTable
CREATE TABLE "SensitiveScan" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "modelRepo" TEXT,
    "modelRevision" TEXT,
    "modelFile" TEXT,
    "detectorsVersion" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "chunksScanned" INTEGER NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SensitiveScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SensitiveFinding" (
    "id" TEXT NOT NULL,
    "scanId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "detector" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION,
    "pageNum" INTEGER,
    "charStart" INTEGER NOT NULL,
    "charEnd" INTEGER NOT NULL,

    CONSTRAINT "SensitiveFinding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SensitiveScan_itemId_key" ON "SensitiveScan"("itemId");

-- CreateIndex
CREATE INDEX "SensitiveFinding_scanId_idx" ON "SensitiveFinding"("scanId");

-- AddForeignKey
ALTER TABLE "SensitiveScan" ADD CONSTRAINT "SensitiveScan_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SensitiveFinding" ADD CONSTRAINT "SensitiveFinding_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "SensitiveScan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

