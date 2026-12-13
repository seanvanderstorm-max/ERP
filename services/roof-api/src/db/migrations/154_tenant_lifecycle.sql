ALTER TABLE roof_ops.tenant
  ADD COLUMN lifecycle_state text NOT NULL DEFAULT 'active'
  CHECK(lifecycle_state IN('active','suspended'));

CREATE TABLE roof_ops.tenant_lifecycle_event (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES roof_ops.tenant(id),
  previous_state text NOT NULL CHECK(previous_state IN('active','suspended')),
  next_state text NOT NULL CHECK(next_state IN('active','suspended')),
  operator text NOT NULL CHECK(length(btrim(operator)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE roof_ops.tenant_lifecycle_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_lifecycle_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_lifecycle_event
  USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON roof_ops.tenant_lifecycle_event FROM PUBLIC;
GRANT SELECT ON roof_ops.tenant_lifecycle_event TO roof_ops_runtime;
