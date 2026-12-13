CREATE TABLE roof_ops.customer_amendment_instrument (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, job_id uuid NOT NULL, branch_id uuid NOT NULL,
  amendment_id uuid NOT NULL, id uuid NOT NULL, revision integer NOT NULL CHECK (revision>0), previous_revision integer, previous_sha256 text,
  actor uuid NOT NULL, status text NOT NULL CHECK (status IN ('recorded','verified','returned')),
  decision_revision integer NOT NULL, decision_sha256 text NOT NULL, document_version_id uuid,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,amendment_id,revision), UNIQUE (tenant_id,entity_id,amendment_id,revision,event_sha256),
  UNIQUE (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,actor,request_key),
  FOREIGN KEY (tenant_id,entity_id,amendment_id,decision_revision,decision_sha256) REFERENCES roof_ops.customer_amendment_decision(tenant_id,entity_id,amendment_id,revision,event_sha256),
  FOREIGN KEY (tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,amendment_id,previous_revision,previous_sha256) REFERENCES roof_ops.customer_amendment_instrument(tenant_id,entity_id,amendment_id,revision,event_sha256),
  CHECK ((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK (event ?& ARRAY['id','revision','previousSha256','actor','claimId','jobId','branchId','amendmentId','status','createdAt','financialEffect','originalDecision','priorAuthority','customerId']
    AND event->>'id'=id::text AND event->>'amendmentId'=amendment_id::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND event->>'status'=status AND event->>'financialEffect'='none' AND event#>>'{originalDecision,sha256}'=decision_sha256
    AND (event#>>'{originalDecision,revision}')::int=decision_revision AND (event#>>'{evidence,versionId}') IS NOT DISTINCT FROM document_version_id::text)
);
ALTER TABLE roof_ops.customer_amendment_instrument ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.customer_amendment_instrument FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.customer_amendment_instrument USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.customer_amendment_instrument FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.customer_amendment_instrument TO roof_ops_runtime;
