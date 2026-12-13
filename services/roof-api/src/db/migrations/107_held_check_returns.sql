CREATE TABLE roof_ops.held_check_return_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, check_id uuid NOT NULL,
  job_id uuid NOT NULL, branch_id uuid NOT NULL, id uuid NOT NULL, actor uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0), previous_revision integer, previous_sha256 text,
  check_revision integer NOT NULL, check_sha256 text NOT NULL, document_version_id uuid,
  action text NOT NULL CHECK (action IN ('record_return','void_return')),
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,check_id,revision),
  UNIQUE (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,actor,request_key),
  UNIQUE (tenant_id,entity_id,check_id,revision,event_sha256),
  FOREIGN KEY (tenant_id,entity_id,check_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.held_check_return_event(tenant_id,entity_id,check_id,revision,event_sha256),
  FOREIGN KEY (tenant_id,entity_id,claim_id,check_id,check_revision,check_sha256)
    REFERENCES roof_ops.claim_held_check_event(tenant_id,entity_id,claim_id,check_id,revision,event_sha256),
  FOREIGN KEY (tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  CHECK ((revision=1 AND action='record_return' AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK (event ?& ARRAY['id','claimId','checkId','jobId','branchId','actor','revision','action','data','financialEffect','previousSha256','createdAt']
    AND event->>'id'=id::text AND event->>'claimId'=claim_id::text AND event->>'checkId'=check_id::text
    AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text
    AND (event->>'revision')::integer=revision AND event->>'action'=action AND event->>'financialEffect'='none'
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256 AND jsonb_typeof(event->'data')='object')
);
CREATE INDEX held_check_return_job ON roof_ops.held_check_return_event(tenant_id,entity_id,branch_id,job_id,claim_id,check_id);
ALTER TABLE roof_ops.held_check_return_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.held_check_return_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.held_check_return_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.held_check_return_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.held_check_return_event TO roof_ops_runtime;
