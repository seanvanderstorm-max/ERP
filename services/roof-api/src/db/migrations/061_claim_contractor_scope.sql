CREATE TABLE roof_ops.claim_contractor_scope (
  LIKE roof_ops.claim_carrier_estimate INCLUDING ALL,
  FOREIGN KEY (tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,claim_version_id) REFERENCES roof_ops.insurance_claim_version(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,claim_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.claim_contractor_scope(tenant_id,entity_id,claim_id,revision,event_sha256),
  CHECK (event ? 'sourceKind' AND event->>'sourceKind' IS NOT DISTINCT FROM 'contractor_scope')
);
ALTER TABLE roof_ops.claim_contractor_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_contractor_scope FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_contractor_scope USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.claim_contractor_scope FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_contractor_scope TO roof_ops_runtime;
