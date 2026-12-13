CREATE TABLE roof_ops.claim_depreciation_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, job_id uuid NOT NULL, branch_id uuid NOT NULL, file_id uuid NOT NULL,
  id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, previous_revision integer, previous_sha256 text,
  statement_revision integer NOT NULL, statement_sha256 text NOT NULL, action text NOT NULL CHECK(action ~ '^[a-z][a-z_]{0,59}$'),
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,claim_id,revision), UNIQUE(tenant_id,entity_id,claim_id,file_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,claim_id,statement_revision,statement_sha256)
    REFERENCES roof_ops.claim_carrier_statement(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id,file_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.claim_depreciation_event(tenant_id,entity_id,claim_id,file_id,revision,event_sha256),
  CHECK((revision=1 AND id=file_id AND action='open' AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND action<>'open' AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','fileId','claimId','jobId','branchId','revision','previousSha256','action','actor','createdAt','data','financialEffect']
    AND event->>'id'=id::text AND event->>'fileId'=file_id::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text
    AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND event->>'action'=action AND event->>'financialEffect'='none'
    AND (event->>'revision')::integer=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256 AND jsonb_typeof(event->'data')='object')
);
CREATE INDEX depreciation_file_scope ON roof_ops.claim_depreciation_event(tenant_id,entity_id,branch_id,claim_id);
ALTER TABLE roof_ops.claim_depreciation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_depreciation_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_depreciation_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.claim_depreciation_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_depreciation_event TO roof_ops_runtime;
