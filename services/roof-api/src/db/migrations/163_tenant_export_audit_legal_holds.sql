CREATE TABLE roof_ops.tenant_data_export_audit_hold_event (
  tenant_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  id uuid NOT NULL,
  hold_id uuid NOT NULL,
  export_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN (
    'hold_requested','hold_approved','hold_rejected','release_requested','hold_released'
  )),
  actor_id text NOT NULL CHECK (length(btrim(actor_id)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  request_id uuid NOT NULL,
  record_kind text NOT NULL CHECK (record_kind IN ('customers','properties','jobs')),
  export_captured_at timestamptz NOT NULL,
  branch_ids uuid[] NOT NULL CHECK (cardinality(branch_ids) BETWEEN 1 AND 100),
  occurred_at timestamptz NOT NULL,
  event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,hold_id,revision),
  UNIQUE (tenant_id,entity_id,request_id),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
ALTER TABLE roof_ops.tenant_data_export_audit_hold_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_data_export_audit_hold_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_data_export_audit_hold_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.tenant_data_export_audit_hold_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.tenant_data_export_audit_hold_event TO roof_ops_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON roof_ops.tenant_data_export_audit_hold_event FROM PUBLIC,roof_ops_runtime;
CREATE INDEX tenant_data_export_audit_hold_history
  ON roof_ops.tenant_data_export_audit_hold_event(tenant_id,entity_id,occurred_at DESC,id DESC);
CREATE INDEX tenant_data_export_audit_hold_state
  ON roof_ops.tenant_data_export_audit_hold_event(tenant_id,entity_id,export_id,hold_id,revision DESC);
