-- =============================================================================
-- FlowForge Workflow Automation Platform — PostgreSQL Row-Level Security (RLS)
-- =============================================================================

-- 1. Restricted application role (non-superuser, cannot bypass RLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE app_user NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;

-- 2. Enable & FORCE RLS on every tenant-owned table
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'tenant_settings',
    'users',
    'task_types',
    'workflows',
    'workflow_versions',
    'workflow_runs',
    'node_runs',
    'tasks',
    'notifications',
    'audit_logs',
    'idempotency_keys',
    'ai_conversations',
    'ai_messages'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
       USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
       WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END
$$;

-- 3. Narrow SECURITY DEFINER function for opaque webhookToken resolution
CREATE OR REPLACE FUNCTION resolve_webhook_token(p_token text)
RETURNS TABLE (
  tenant_id uuid,
  workflow_id uuid,
  tenant_status text,
  workflow_status text,
  webhook_signing_secret text,
  tenant_webhook_signing_secret text,
  published_version_id uuid,
  rate_limit_ceiling integer
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    w.tenant_id,
    w.id AS workflow_id,
    t.status::text AS tenant_status,
    w.status::text AS workflow_status,
    w.webhook_signing_secret,
    ts.webhook_signing_secret AS tenant_webhook_signing_secret,
    w.published_version_id,
    ts.rate_limit_ceiling
  FROM workflows w
  JOIN tenants t ON t.id = w.tenant_id
  JOIN tenant_settings ts ON ts.tenant_id = w.tenant_id
  WHERE w.webhook_token = p_token
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_webhook_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_webhook_token(text) TO app_user;
