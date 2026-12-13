CREATE TABLE roof_ops.job_amendment_base_event (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,
  id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,
  status text NOT NULL CHECK(status IN ('recorded','verified','returned')),actor uuid NOT NULL,document_version_id uuid,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,job_id,revision),UNIQUE(tenant_id,entity_id,job_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id,previous_revision,previous_sha256) REFERENCES roof_ops.job_amendment_base_event(tenant_id,entity_id,job_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','jobId','branchId','customerId','recordedBy','actor','createdAt','revision','previousSha256','evidence','signedDate','signer','originalAmountCents','provenance','status']
    AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
    AND event->>'status'=status AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event->>'provenance'='observed_external_signature' AND (event#>>'{evidence,versionId}') IS NOT DISTINCT FROM document_version_id::text)
);
CREATE TABLE roof_ops.customer_amendment_event (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,claim_id uuid NOT NULL,amendment_id uuid NOT NULL,
  id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,actor uuid NOT NULL,
  base_revision integer NOT NULL,base_sha256 text NOT NULL,supplement_id uuid NOT NULL,edition_revision integer NOT NULL,edition_sha256 text NOT NULL,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,amendment_id,revision),UNIQUE(tenant_id,entity_id,amendment_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id,base_revision,base_sha256) REFERENCES roof_ops.job_amendment_base_event(tenant_id,entity_id,job_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,edition_revision,edition_sha256) REFERENCES roof_ops.supplement_package_edition(tenant_id,entity_id,supplement_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,amendment_id,previous_revision,previous_sha256) REFERENCES roof_ops.customer_amendment_event(tenant_id,entity_id,amendment_id,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','actor','jobId','branchId','claimId','amendmentId','revision','previousSha256','base','supplementEdition','status','createdAt','financialEffect']
    AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'claimId'=claim_id::text
    AND event->>'actor'=actor::text AND event->>'amendmentId'=amendment_id::text AND (event->>'revision')::int=revision
    AND event->>'financialEffect'='none' AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event#>>'{base,sha256}'=base_sha256 AND event#>>'{supplementEdition,sha256}'=edition_sha256)
);
CREATE INDEX customer_amendment_claim_list ON roof_ops.customer_amendment_event(tenant_id,entity_id,claim_id,amendment_id,revision DESC);
ALTER TABLE roof_ops.job_amendment_base_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.job_amendment_base_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.job_amendment_base_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.job_amendment_base_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.job_amendment_base_event TO roof_ops_runtime;
ALTER TABLE roof_ops.customer_amendment_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.customer_amendment_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.customer_amendment_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.customer_amendment_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.customer_amendment_event TO roof_ops_runtime;
