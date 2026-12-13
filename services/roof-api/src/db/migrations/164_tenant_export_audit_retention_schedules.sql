CREATE TABLE roof_ops.tenant_data_export_retention_event (
  tenant_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  id uuid NOT NULL,
  schedule_id uuid NOT NULL,
  schedule_version integer NOT NULL CHECK (schedule_version > 0),
  revision integer NOT NULL CHECK (revision IN (1,2)),
  action text NOT NULL CHECK (action IN ('schedule_proposed','schedule_approved','schedule_rejected')),
  actor_id text NOT NULL CHECK (length(btrim(actor_id)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  request_id uuid NOT NULL,
  policy_reference text NOT NULL CHECK (length(btrim(policy_reference)) BETWEEN 1 AND 200),
  retention_days integer NOT NULL CHECK (retention_days BETWEEN 1 AND 36500),
  effective_at timestamptz NOT NULL,
  supersedes_schedule_id uuid,
  branch_ids uuid[] NOT NULL CHECK (cardinality(branch_ids) > 0),
  occurred_at timestamptz NOT NULL,
  event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,schedule_id,revision),
  UNIQUE (tenant_id,entity_id,schedule_version,revision),
  UNIQUE (tenant_id,entity_id,request_id),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id),
  CHECK (supersedes_schedule_id IS NULL OR supersedes_schedule_id<>schedule_id)
);
ALTER TABLE roof_ops.tenant_data_export_retention_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_data_export_retention_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_data_export_retention_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.tenant_data_export_retention_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.tenant_data_export_retention_event TO roof_ops_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON roof_ops.tenant_data_export_retention_event FROM PUBLIC,roof_ops_runtime;
CREATE INDEX tenant_data_export_retention_history
  ON roof_ops.tenant_data_export_retention_event(tenant_id,entity_id,occurred_at DESC,id DESC);
CREATE INDEX tenant_data_export_retention_version
  ON roof_ops.tenant_data_export_retention_event(tenant_id,entity_id,schedule_version DESC,revision DESC);
