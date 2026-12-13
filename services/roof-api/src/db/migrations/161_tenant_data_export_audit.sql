CREATE TABLE roof_ops.tenant_data_export_audit (
  tenant_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  id uuid NOT NULL,
  member_id text NOT NULL CHECK(length(btrim(member_id)) BETWEEN 1 AND 200),
  request_id uuid NOT NULL,
  record_kind text NOT NULL CHECK(record_kind IN('customers','properties','jobs')),
  after_id uuid,
  next_cursor uuid,
  page_limit integer NOT NULL CHECK(page_limit BETWEEN 1 AND 500),
  record_count integer NOT NULL CHECK(record_count BETWEEN 0 AND 500),
  content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),
  catalog_sha256 text NOT NULL CHECK(catalog_sha256 ~ '^[a-f0-9]{64}$'),
  branch_ids uuid[] NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
ALTER TABLE roof_ops.tenant_data_export_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_data_export_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_data_export_audit USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.tenant_data_export_audit FROM PUBLIC,roof_ops_runtime;
GRANT INSERT ON roof_ops.tenant_data_export_audit TO roof_ops_runtime;
