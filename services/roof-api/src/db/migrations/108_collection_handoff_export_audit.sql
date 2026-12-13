CREATE TABLE roof_ops.collection_handoff_export_audit (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL, job_id uuid NOT NULL, export_id uuid NOT NULL, member_id uuid NOT NULL,
  as_of_date date NOT NULL, sections jsonb NOT NULL CHECK(jsonb_typeof(sections)='object' AND sections ?& ARRAY['billing','cash','claims','documents']),
  case_count integer NOT NULL CHECK(case_count>=0), snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'), byte_length bigint NOT NULL CHECK(byte_length>0),
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(tenant_id,entity_id,export_id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.collection_handoff_export_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.collection_handoff_export_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.collection_handoff_export_audit USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.collection_handoff_export_audit FROM PUBLIC,roof_ops_runtime;
GRANT INSERT ON roof_ops.collection_handoff_export_audit TO roof_ops_runtime;
