CREATE TABLE roof_ops.purchase_delivery_promise (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, issue_id uuid NOT NULL, id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), purchase_revision integer NOT NULL CHECK(purchase_revision>0),
 shipment_ref text NOT NULL CHECK(length(shipment_ref) BETWEEN 1 AND 120),
 line_key text NOT NULL, promised_quantity numeric(24,10) NOT NULL CHECK(promised_quantity>0),
 window_start date NOT NULL, window_end date NOT NULL CHECK(window_end>=window_start),
 confirmation_source text NOT NULL CHECK(length(confirmation_source) BETWEEN 1 AND 500),
 actor_id uuid NOT NULL, command_key text NOT NULL, request_hash text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id,revision),
 UNIQUE(tenant_id,entity_id,actor_id,command_key),
 UNIQUE(tenant_id,entity_id,issue_id,line_key,shipment_ref,revision),
 FOREIGN KEY(tenant_id,entity_id,issue_id) REFERENCES roof_ops.purchase_issue(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.purchase_delivery_promise ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.purchase_delivery_promise FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.purchase_delivery_promise USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
GRANT SELECT,INSERT ON roof_ops.purchase_delivery_promise TO roof_ops_runtime;
