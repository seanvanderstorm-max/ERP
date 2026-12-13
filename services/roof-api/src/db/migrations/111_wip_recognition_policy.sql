CREATE TABLE roof_ops.wip_policy_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL, policy_id uuid NOT NULL,
  id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, previous_revision integer, previous_sha256 text,
  name_key text NOT NULL, event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,branch_id,policy_id,revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,branch_id,policy_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id,policy_id,previous_revision,previous_sha256) REFERENCES roof_ops.wip_policy_event(tenant_id,entity_id,branch_id,policy_id,revision,event_sha256),
  CHECK((revision=1 AND id=policy_id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','policyId','branchId','actor','action','revision','previousSha256','status','data','createdAt','financialEffect'] AND
        event->>'id'=id::text AND event->>'branchId'=branch_id::text AND event->>'policyId'=policy_id::text AND event->>'actor'=actor::text AND
        (event->>'revision')::int=revision AND event->>'action'='prepare_policy' AND event->>'status'='proposed' AND event->>'financialEffect'='none')
);
ALTER TABLE roof_ops.wip_policy_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_policy_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_policy_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_policy_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_policy_event TO roof_ops_runtime;
