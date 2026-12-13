CREATE TABLE roof_ops.supplement_submission_determination (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,supplement_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
  submission_id uuid NOT NULL,submission_revision integer NOT NULL,submission_sha256 text NOT NULL,
  revision integer NOT NULL CHECK(revision>0),id uuid NOT NULL,actor uuid NOT NULL,previous_revision integer,previous_sha256 text,
  decision text NOT NULL CHECK(decision IN ('full_approval','partial_approval','denial')),
  requested_cents bigint NOT NULL CHECK(requested_cents BETWEEN 0 AND 999999999999999),
  approved_cents bigint NOT NULL CHECK(approved_cents>=0 AND approved_cents<=requested_cents),
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,submission_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,submission_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,submission_id) REFERENCES roof_ops.supplement_package_submission(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,submission_revision,submission_sha256)
    REFERENCES roof_ops.supplement_package_submission(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,submission_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.supplement_submission_determination(tenant_id,entity_id,submission_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL AND event->>'replacementReason' IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL AND event->>'replacementReason' IS NOT NULL)),
  CHECK((decision='full_approval' AND approved_cents=requested_cents) OR (decision='partial_approval' AND approved_cents>0 AND approved_cents<requested_cents)
    OR (decision='denial' AND approved_cents=0)),
  CHECK(event ?& ARRAY['id','actor','claimId','jobId','branchId','supplementId','submissionId','submissionSha256','revision','previousSha256','editionId','editionRevision',
    'editionSha256','requestedCents','decision','approvedCents','determinationDate','timeZone','sourceReference','reason','replacementReason','createdAt']
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'supplementId'=supplement_id::text AND event->>'submissionId'=submission_id::text
    AND event->>'submissionSha256'=submission_sha256 AND event->>'decision'=decision AND event->>'requestedCents'=requested_cents::text
    AND event->>'approvedCents'=approved_cents::text AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
ALTER TABLE roof_ops.supplement_submission_determination ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_submission_determination FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_submission_determination USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.supplement_submission_determination FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_submission_determination TO roof_ops_runtime;
