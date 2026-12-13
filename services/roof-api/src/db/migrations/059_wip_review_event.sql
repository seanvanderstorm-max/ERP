CREATE TABLE roof_ops.wip_review_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, contract_id uuid NOT NULL,
  contract_version_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('forecast','measurement','billing')),
  revision integer NOT NULL CHECK(revision>0), id uuid NOT NULL, actor uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('prepare','submit','accept','return')),
  previous_revision integer, previous_sha256 text, request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256~'^[a-f0-9]{64}$'),
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256~'^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,contract_id,kind,revision),
  UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,contract_id,kind,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,contract_id) REFERENCES roof_ops.contract(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,contract_version_id) REFERENCES roof_ops.contract_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,contract_id,kind,previous_revision,previous_sha256)
    REFERENCES roof_ops.wip_review_event(tenant_id,entity_id,contract_id,kind,revision,event_sha256),
  CHECK((revision=1 AND action='prepare' AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
        (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','actor','revision','action','kind','contractId','preparedBy','cutoff','basis','input','proof','result','createdAt']
    AND event->>'kind'=kind AND event->>'action'=action AND (event->>'id')::uuid=id
    AND (event->>'contractId')::uuid=contract_id AND (event->>'actor')::uuid=actor
    AND (event->>'revision')::int=revision AND (event->'basis'->>'contractVersionId')::uuid=contract_version_id)
);
CREATE INDEX wip_accepted_cutoff ON roof_ops.wip_review_event(tenant_id,entity_id,contract_id,kind,(event->>'cutoff') DESC,revision DESC) WHERE action='accept';
ALTER TABLE roof_ops.wip_review_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_review_event FORCE ROW LEVEL SECURITY;
CREATE POLICY wip_scope ON roof_ops.wip_review_event USING
  (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_review_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_review_event TO roof_ops_runtime;
