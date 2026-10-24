-- Durable local simulation of the provider's independently deduplicated effect record.
-- Production startup never constructs this adapter or sends external requests.
CREATE TABLE roof_ops.synthetic_delivery_effect (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,effect_key text NOT NULL,payload_hash text NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,effect_key),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.synthetic_delivery_effect ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.synthetic_delivery_effect FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.synthetic_delivery_effect USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid) WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.synthetic_delivery_effect FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.synthetic_delivery_effect TO roof_ops_runtime;
