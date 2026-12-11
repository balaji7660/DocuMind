-- Enforce at the database engine level that at most one version of a logical document
-- can ever be active (is_active = true) at any moment.
CREATE UNIQUE INDEX IF NOT EXISTS "documents_logical_document_id_active_unique"
  ON "documents" ("logical_document_id")
  WHERE ("is_active" = true);

-- Supporting functional index for fast per-tenant case-insensitive filename detection
CREATE INDEX IF NOT EXISTS "documents_user_id_lower_filename_idx"
  ON "documents" ("user_id", LOWER("filename"));
