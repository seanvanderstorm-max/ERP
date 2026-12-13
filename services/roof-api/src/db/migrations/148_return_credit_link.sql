CREATE TABLE roof_ops.return_credit_link (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,case_id uuid NOT NULL,case_version_id uuid NOT NULL,
 credit_id uuid NOT NULL,credit_version_id uuid NOT NULL,actor_id uuid NOT NULL,
 reference text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,credit_id),
 FOREIGN KEY(tenant_id,entity_id,case_id) REFERENCES roof_ops.delivery_case(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,case_version_id) REFERENCES roof_ops.delivery_case_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,credit_id) REFERENCES roof_ops.payable_record(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,credit_version_id) REFERENCES roof_ops.payable_version(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.return_credit_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.return_credit_link FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.return_credit_link USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
GRANT SELECT,INSERT ON roof_ops.return_credit_link TO roof_ops_runtime;
