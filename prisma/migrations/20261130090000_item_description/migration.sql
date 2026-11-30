-- Item.description: a short text about the item, shown on the file page and
-- indexed for search. Images get it from the in-browser caption model
-- (SmolVLM2) when it is empty. Item never had this column before; the
-- `description` select in search-actions.ts assumed it did.

-- AlterTable
ALTER TABLE "Item" ADD COLUMN "description" TEXT;
