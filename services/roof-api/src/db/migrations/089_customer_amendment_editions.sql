CREATE TABLE roof_ops.customer_amendment_edition (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,amendment_id uuid NOT NULL,
  id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,actor uuid NOT NULL,
  approval_revision integer NOT NULL,approval_sha256 text NOT NULL,bytes bytea NOT NULL,byte_length integer NOT NULL CHECK(byte_length>0),
  content_sha256 text NOT NULL CHECK(content_sha256 ~ '^[a-f0-9]{64}$'),event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,amendment_id,revision),UNIQUE(tenant_id,entity_id,amendment_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,amendment_id,approval_revision),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,amendment_id,approval_revision,approval_sha256) REFERENCES roof_ops.customer_amendment_event(tenant_id,entity_id,amendment_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,amendment_id,previous_revision,previous_sha256) REFERENCES roof_ops.customer_amendment_edition(tenant_id,entity_id,amendment_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(octet_length(bytes)=byte_length AND encode(sha256(bytes),'hex')=content_sha256),
  CHECK(event ?& ARRAY['id','revision','previousSha256','actor','claimId','jobId','branchId','amendmentId','approvalRevision','approvalSha256','pricedRevision','pricedSha256',
    'contentSha256','byteLength','filename','mediaType','renderer','companyName','jobName','jobNumber','issueDate','createdAt'] AND
    event->>'id'=id::text AND event->>'amendmentId'=amendment_id::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event->>'contentSha256'=content_sha256 AND event->>'approvalSha256'=approval_sha256 AND (event->>'approvalRevision')::int=approval_revision AND (event->>'byteLength')::int=byte_length)
);
ALTER TABLE roof_ops.customer_amendment_edition ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.customer_amendment_edition FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.customer_amendment_edition USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.customer_amendment_edition FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.customer_amendment_edition TO roof_ops_runtime;
