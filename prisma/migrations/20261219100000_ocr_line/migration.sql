-- The lines OCR read on a page, with their boxes, so the share dialog's Tripwire
-- findings can open the PDF viewer on the exact line. See
-- prisma/models/ocr-line.prisma.

-- CreateTable
CREATE TABLE "OcrLine" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "pageNum" INTEGER NOT NULL,
    "ord" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "charStart" INTEGER NOT NULL,
    "charEnd" INTEGER NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "w" DOUBLE PRECISION NOT NULL,
    "h" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OcrLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OcrLine_itemId_idx" ON "OcrLine"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "OcrLine_itemId_pageNum_ord_key" ON "OcrLine"("itemId", "pageNum", "ord");

-- AddForeignKey
ALTER TABLE "OcrLine" ADD CONSTRAINT "OcrLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
