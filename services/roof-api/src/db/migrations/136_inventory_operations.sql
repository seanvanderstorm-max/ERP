CREATE TABLE roof_ops.inventory_operation_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL,
  record_id uuid NOT NULL, id uuid NOT NULL, revision integer NOT NULL CHECK (revision>0),
  stock_id uuid, assigned_to uuid, actor uuid NOT NULL, operation text NOT NULL, status text NOT NULL,
  previous_revision integer, previous_sha256 text,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180),
  command jsonb NOT NULL, request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,record_id,revision),
  UNIQUE (tenant_id,entity_id,branch_id,record_id,revision,event_sha256),
  UNIQUE (tenant_id,entity_id,actor,request_key),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,assigned_to) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,stock_id) REFERENCES roof_ops.stock_count_event(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,branch_id,record_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,record_id,revision,event_sha256),
  CHECK ((revision=1 AND id=record_id AND previous_revision IS NULL AND previous_sha256 IS NULL)
      OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK (event->>'id'=id::text AND event->>'recordId'=record_id::text AND
    event->>'branchId'=branch_id::text AND event->>'status'=status AND event->>'operation'=operation)
);
CREATE INDEX inventory_op_register ON roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,record_id,revision DESC);
CREATE INDEX inventory_my_recounts ON roof_ops.inventory_operation_event(tenant_id,entity_id,branch_id,assigned_to,record_id) WHERE assigned_to IS NOT NULL;
ALTER TABLE roof_ops.inventory_operation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.inventory_operation_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.inventory_operation_event
 USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
 WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.inventory_operation_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.inventory_operation_event TO roof_ops_runtime;
