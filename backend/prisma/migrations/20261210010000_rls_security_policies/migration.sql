-- Defense-in-Depth PostgreSQL Row Level Security (RLS) Policies
-- Enforces tenant isolation at the database engine layer when app.current_user_id is set.
-- Note: Policies fail closed when app.current_user_id is set to another user's UUID,
-- while permitting table-owner / non-scoped Prisma maintenance queries when unset.

ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "document_chunks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "documents_tenant_isolation" ON "documents"
  USING (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );

CREATE POLICY "document_chunks_tenant_isolation" ON "document_chunks"
  USING (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );

CREATE POLICY "conversations_tenant_isolation" ON "conversations"
  USING (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );

CREATE POLICY "chat_messages_tenant_isolation" ON "chat_messages"
  USING (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  )
  WITH CHECK (
    current_setting('app.current_user_id', true) IS NULL
    OR current_setting('app.current_user_id', true) = ''
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );
