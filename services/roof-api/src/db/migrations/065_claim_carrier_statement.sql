CREATE TABLE roof_ops.claim_carrier_statement (
  LIKE roof_ops.claim_carrier_estimate INCLUDING INDEXES,
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_version_id) REFERENCES roof_ops.insurance_claim_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.claim_carrier_statement(tenant_id,entity_id,claim_id,revision,event_sha256),
  CHECK(revision>0 AND event_sha256 ~ '^[a-f0-9]{64}$' AND request_sha256 ~ '^[a-f0-9]{64}$' AND length(request_key) BETWEEN 1 AND 180),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['claimId','jobId','branchId','claimVersionId','claimSha256','revision','previousSha256','id','actor','createdAt',
    'sourceKind','sourceReference','statementDate','rcvCents','statedAcvCents','recoverableDepreciationCents','nonrecoverableDepreciationCents','deductibleCents','statedPriorPaymentsCents','arithmeticCheck']
    AND event->>'sourceKind' IS NOT DISTINCT FROM 'carrier_statement'
    AND coalesce(event->>'rcvCents',event->>'statedAcvCents',event->>'recoverableDepreciationCents',event->>'nonrecoverableDepreciationCents',event->>'deductibleCents',event->>'statedPriorPaymentsCents') IS NOT NULL
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text
    AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'claimVersionId'=claim_version_id::text
    AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
ALTER TABLE roof_ops.claim_carrier_statement ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_carrier_statement FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_carrier_statement USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.claim_carrier_statement FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_carrier_statement TO roof_ops_runtime;
