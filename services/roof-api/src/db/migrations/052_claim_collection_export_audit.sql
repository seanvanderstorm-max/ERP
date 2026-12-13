-- Captures are durable before delivery begins. No claim content is copied here.
SET LOCAL lock_timeout='5s';
CREATE TABLE roof_ops.claim_collection_export_audit (
  tenant_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  export_id uuid NOT NULL,
  member_id uuid NOT NULL,
  claim_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  record_count integer NOT NULL CHECK (record_count >= 0),
  version_count integer NOT NULL CHECK (version_count >= record_count),
  bytes integer NOT NULL CHECK (bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,entity_id,export_id),
  FOREIGN KEY (tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.claim_collection_export_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_collection_export_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_capture ON roof_ops.claim_collection_export_audit USING (
  tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id = nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.claim_collection_export_audit FROM PUBLIC,roof_ops_runtime;
GRANT INSERT ON roof_ops.claim_collection_export_audit TO roof_ops_runtime;
CREATE INDEX claim_collection_command_version
  ON roof_ops.claim_collection_observation_command(tenant_id,entity_id,record_id,(response->>'versionId'));
