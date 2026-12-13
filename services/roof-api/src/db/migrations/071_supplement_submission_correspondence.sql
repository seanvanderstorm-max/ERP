CREATE TABLE roof_ops.supplement_submission_correspondence (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,supplement_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
  submission_id uuid NOT NULL,submission_revision integer NOT NULL,submission_sha256 text NOT NULL,
  revision integer NOT NULL CHECK(revision>0),id uuid NOT NULL,actor uuid NOT NULL,previous_revision integer,previous_sha256 text,
  kind text NOT NULL CHECK(kind IN ('acknowledgment','information_request','reply')),observed_date date NOT NULL,due_date date,
  target_request_id uuid,target_request_sha256 text,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,submission_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,submission_id,target_request_id),UNIQUE(tenant_id,entity_id,submission_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,submission_id,id,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,submission_id) REFERENCES roof_ops.supplement_package_submission(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,submission_revision,submission_sha256)
    REFERENCES roof_ops.supplement_package_submission(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,submission_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.supplement_submission_correspondence(tenant_id,entity_id,submission_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,submission_id,target_request_id,target_request_sha256)
    REFERENCES roof_ops.supplement_submission_correspondence(tenant_id,entity_id,submission_id,id,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK((kind='reply' AND target_request_id IS NOT NULL AND target_request_sha256 IS NOT NULL AND target_request_id<>id) OR
    (kind<>'reply' AND target_request_id IS NULL AND target_request_sha256 IS NULL)),
  CHECK(due_date IS NULL OR (kind='information_request' AND due_date>=observed_date)),
  CHECK(event ?& ARRAY['id','actor','claimId','jobId','branchId','supplementId','submissionId','submissionSha256','revision','previousSha256','kind','observedDate','timeZone',
    'sourceReference','note','dueDate','requestId','requestSha256','requestRevision','requestReference','createdAt']
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'supplementId'=supplement_id::text AND event->>'submissionId'=submission_id::text
    AND event->>'submissionSha256'=submission_sha256 AND event->>'kind'=kind AND (event->>'observedDate')::date=observed_date
    AND (event->>'dueDate')::date IS NOT DISTINCT FROM due_date AND (event->>'requestId')::uuid IS NOT DISTINCT FROM target_request_id
    AND (event->>'requestSha256') IS NOT DISTINCT FROM target_request_sha256 AND (event->>'revision')::int=revision
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
CREATE INDEX supplement_request_due ON roof_ops.supplement_submission_correspondence(tenant_id,entity_id,branch_id,due_date,submission_id,revision) WHERE kind='information_request';
ALTER TABLE roof_ops.supplement_submission_correspondence ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_submission_correspondence FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_submission_correspondence USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.supplement_submission_correspondence FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_submission_correspondence TO roof_ops_runtime;
