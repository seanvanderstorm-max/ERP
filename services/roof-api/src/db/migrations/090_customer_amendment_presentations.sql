CREATE TABLE roof_ops.customer_amendment_presentation (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,amendment_id uuid NOT NULL,
  id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,actor uuid NOT NULL,
  edition_revision integer NOT NULL,edition_sha256 text NOT NULL,content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,amendment_id,revision),UNIQUE(tenant_id,entity_id,amendment_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,amendment_id,edition_revision,edition_sha256) REFERENCES roof_ops.customer_amendment_edition(tenant_id,entity_id,amendment_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,amendment_id,previous_revision,previous_sha256) REFERENCES roof_ops.customer_amendment_presentation(tenant_id,entity_id,amendment_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','revision','previousSha256','actor','claimId','jobId','branchId','amendmentId','editionId','editionRevision','editionSha256','contentSha256',
     'recipientName','intendedSigner','presentedDate','channel','sourceReference','timeZone','decisionStatus','createdAt','financialEffect']
    AND event->>'id'=id::text AND event->>'amendmentId'=amendment_id::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event->>'contentSha256'=content_sha256 AND event->>'editionSha256'=edition_sha256 AND (event->>'editionRevision')::int=edition_revision
    AND event->>'financialEffect'='none' AND event->>'decisionStatus'='pending')
);
ALTER TABLE roof_ops.customer_amendment_presentation ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.customer_amendment_presentation FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.customer_amendment_presentation USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.customer_amendment_presentation FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.customer_amendment_presentation TO roof_ops_runtime;
