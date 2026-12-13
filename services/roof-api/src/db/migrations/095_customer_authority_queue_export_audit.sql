CREATE TABLE roof_ops.customer_authority_queue_export_audit (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,export_id uuid NOT NULL,member_id uuid NOT NULL,
  status_filter text NOT NULL CHECK(status_filter IN ('open','closed','all')),search_filter text NOT NULL CHECK(length(search_filter)<=200),
  item_count bigint NOT NULL CHECK(item_count>=0),snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),byte_length bigint NOT NULL CHECK(byte_length>0),captured_at timestamptz NOT NULL,
  PRIMARY KEY(tenant_id,entity_id,export_id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.customer_authority_queue_export_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.customer_authority_queue_export_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.customer_authority_queue_export_audit USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.customer_authority_queue_export_audit FROM PUBLIC,roof_ops_runtime;
GRANT INSERT ON roof_ops.customer_authority_queue_export_audit TO roof_ops_runtime;
