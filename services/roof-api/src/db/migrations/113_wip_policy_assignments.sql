CREATE TABLE roof_ops.wip_policy_assignment_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL, job_id uuid NOT NULL, customer_id uuid NOT NULL, cutoff date NOT NULL,
  id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, previous_revision integer, previous_sha256 text,
  obligation_revision integer NOT NULL, obligation_sha256 text NOT NULL, policy_id uuid NOT NULL, policy_revision integer NOT NULL, review_sha256 text NOT NULL,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'), request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,job_id,cutoff,revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,job_id,obligation_revision,obligation_sha256) REFERENCES roof_ops.wip_obligation_event(tenant_id,entity_id,job_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,branch_id,policy_id,policy_revision,review_sha256) REFERENCES roof_ops.wip_policy_review_event(tenant_id,entity_id,branch_id,policy_id,policy_revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,job_id,cutoff,previous_revision,previous_sha256) REFERENCES roof_ops.wip_policy_assignment_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','jobId','branchId','customerId','actor','action','cutoff','revision','previousSha256','base','facts','obligations','policy','review','reason','createdAt','financialEffect']
    AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text AND event->>'actor'=actor::text
    AND (event->>'cutoff')::date=cutoff AND (event->>'revision')::int=revision AND event->>'action'='assign_policy' AND event->>'financialEffect'='none'
    AND event#>>'{obligations,sha256}'=obligation_sha256 AND event#>>'{policy,policyId}'=policy_id::text AND event#>>'{review,sha256}'=review_sha256)
);
ALTER TABLE roof_ops.wip_policy_assignment_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_policy_assignment_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_policy_assignment_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_policy_assignment_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_policy_assignment_event TO roof_ops_runtime;
