CREATE TABLE roof_ops.supplement_package_submission (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,supplement_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0),id uuid NOT NULL,actor uuid NOT NULL,previous_revision integer,previous_sha256 text,
  edition_id uuid NOT NULL,edition_revision integer NOT NULL,edition_sha256 text NOT NULL,review_id uuid NOT NULL,review_revision integer NOT NULL,review_sha256 text NOT NULL,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,supplement_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,edition_id),
  UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,edition_revision,edition_sha256)
    REFERENCES roof_ops.supplement_package_edition(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,review_revision,review_sha256)
    REFERENCES roof_ops.supplement_package_review(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,edition_id) REFERENCES roof_ops.supplement_package_edition(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,review_id) REFERENCES roof_ops.supplement_package_review(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.supplement_package_submission(tenant_id,entity_id,supplement_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','actor','claimId','jobId','branchId','supplementId','editionId','editionRevision','editionSha256','sourceSha256','reviewId','reviewSha256',
    'revision','previousSha256','submittedDate','timeZone','channel','recipient','submissionReference','sourceReference','createdAt']
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text
    AND event->>'supplementId'=supplement_id::text AND event->>'editionId'=edition_id::text AND (event->>'editionRevision')::int=edition_revision
    AND event->>'editionSha256'=edition_sha256 AND event->>'reviewId'=review_id::text AND event->>'reviewSha256'=review_sha256
    AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
ALTER TABLE roof_ops.supplement_package_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_package_submission FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_package_submission USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.supplement_package_submission FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_package_submission TO roof_ops_runtime;
