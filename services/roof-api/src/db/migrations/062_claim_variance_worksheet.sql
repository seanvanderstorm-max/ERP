CREATE TABLE roof_ops.claim_variance_worksheet (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, job_id uuid NOT NULL, branch_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0), id uuid NOT NULL, actor uuid NOT NULL,
  previous_revision integer, previous_sha256 text,
  carrier_revision integer NOT NULL, carrier_sha256 text NOT NULL,
  contractor_revision integer NOT NULL, contractor_sha256 text NOT NULL,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,claim_id,revision),
  UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id,carrier_revision,carrier_sha256) REFERENCES roof_ops.claim_carrier_estimate(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,contractor_revision,contractor_sha256) REFERENCES roof_ops.claim_contractor_scope(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,previous_revision,previous_sha256) REFERENCES roof_ops.claim_variance_worksheet(tenant_id,entity_id,claim_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['claimId','jobId','branchId','revision','previousSha256','id','actor','createdAt','preparedBy','status','carrier','contractor','lines','differenceCents','carrierSubtotalCents','contractorSubtotalCents']
    AND event->>'status' IN ('prepared','approved') AND event->>'id'=id::text AND event->>'actor'=actor::text
    AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text
    AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event#>>'{carrier,sha256}'=carrier_sha256 AND event#>>'{contractor,sha256}'=contractor_sha256)
);
ALTER TABLE roof_ops.claim_variance_worksheet ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_variance_worksheet FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_variance_worksheet USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.claim_variance_worksheet FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_variance_worksheet TO roof_ops_runtime;
