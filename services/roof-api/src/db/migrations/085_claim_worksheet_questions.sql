CREATE TABLE roof_ops.claim_worksheet_question_event (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
  id uuid NOT NULL,question_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,
  action text NOT NULL,actor uuid NOT NULL,worksheet_revision integer NOT NULL,worksheet_sha256 text NOT NULL,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,claim_id,revision), UNIQUE(tenant_id,entity_id,claim_id,revision,event_sha256),
  UNIQUE(tenant_id,entity_id,claim_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,claim_id,previous_revision,previous_sha256) REFERENCES roof_ops.claim_worksheet_question_event(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,worksheet_revision,worksheet_sha256) REFERENCES roof_ops.claim_variance_worksheet(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,question_id) REFERENCES roof_ops.claim_worksheet_question_event(tenant_id,entity_id,claim_id,id),
  CONSTRAINT claim_question_action CHECK(action='ask' AND question_id=id),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','questionId','action','actor','createdAt','claimId','jobId','branchId','revision','previousSha256','worksheet','line']
    AND event->>'action'=action AND event->>'id'=id::text AND event->>'questionId'=question_id::text AND event->>'actor'=actor::text
    AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND (event->>'revision')::int=revision
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256 AND event#>>'{worksheet,sha256}'=worksheet_sha256)
);
ALTER TABLE roof_ops.claim_worksheet_question_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_worksheet_question_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_worksheet_question_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.claim_worksheet_question_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_worksheet_question_event TO roof_ops_runtime;
