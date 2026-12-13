CREATE TABLE roof_ops.supplement_determination_allocation (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,supplement_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
  submission_id uuid NOT NULL,determination_id uuid NOT NULL,determination_revision integer NOT NULL,determination_sha256 text NOT NULL,
  id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,actor uuid NOT NULL,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,determination_id,revision),UNIQUE(tenant_id,entity_id,determination_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,determination_id) REFERENCES roof_ops.supplement_submission_determination(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,submission_id,determination_revision,determination_sha256) REFERENCES roof_ops.supplement_submission_determination(tenant_id,entity_id,submission_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,determination_id,previous_revision,previous_sha256) REFERENCES roof_ops.supplement_determination_allocation(tenant_id,entity_id,determination_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','revision','previousSha256','actor','claimId','jobId','branchId','supplementId','submissionId','determinationId','determinationRevision','determinationSha256','editionId','editionSha256','totals','lines','note','createdAt']
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'supplementId'=supplement_id::text AND event->>'submissionId'=submission_id::text
    AND event->>'determinationId'=determination_id::text AND event->>'determinationSha256'=determination_sha256
    AND (event->>'determinationRevision')::int=determination_revision AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
ALTER TABLE roof_ops.supplement_determination_allocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_determination_allocation FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_determination_allocation USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.supplement_determination_allocation FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_determination_allocation TO roof_ops_runtime;
