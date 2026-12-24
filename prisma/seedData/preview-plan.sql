-- The preview app's database starts empty, and sign-up needs a free plan
-- (findDefaultStoragePlan throws without one). Run by fly.preview.toml after the
-- migrations; does nothing once a free plan exists.
INSERT INTO "StoragePlan"
  (id, name, tag, description, type, "storageLimit", "workspaceLimit", "memberLimit", features, "priceCents")
SELECT 'splan_preview_free', 'Free - 15 GB', 'free', 'A lightweight plan for individual use',
  'free', 16106127360, 1, 1, ARRAY['15 GB storage'], 0
WHERE NOT EXISTS (SELECT 1 FROM "StoragePlan" WHERE type = 'free');
