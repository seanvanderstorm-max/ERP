CREATE TABLE roof_ops.wip_policy_review_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL, policy_id uuid NOT NULL,
  policy_revision integer NOT NULL, policy_sha256 text NOT NULL, id uuid NOT NULL, actor uuid NOT NULL,
  decision text NOT NULL CHECK(decision IN ('approve','return')), event jsonb NOT NULL,
  event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'), request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,branch_id,policy_id,policy_revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,branch_id,policy_id,policy_revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,branch_id,policy_id,policy_revision,policy_sha256) REFERENCES roof_ops.wip_policy_event(tenant_id,entity_id,branch_id,policy_id,revision,event_sha256),
  CHECK(event ?& ARRAY['id','branchId','policyId','actor','action','revision','policy','decision','reason','createdAt','financialEffect'] AND
        event->>'id'=id::text AND event->>'policyId'=policy_id::text AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND
        event->>'action'='review_policy' AND (event->>'revision')::int=1 AND event->>'decision'=decision AND event->>'financialEffect'='none' AND
        (event#>>'{policy,revision}')::int=policy_revision AND event#>>'{policy,sha256}'=policy_sha256)
);
ALTER TABLE roof_ops.wip_policy_review_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_policy_review_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_policy_review_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_policy_review_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_policy_review_event TO roof_ops_runtime;
