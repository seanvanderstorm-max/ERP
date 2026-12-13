CREATE TABLE roof_ops.commercial_progress_event (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, contract_id uuid NOT NULL, schedule_revision integer NOT NULL, schedule_sha256 text NOT NULL,
 revision integer NOT NULL CHECK(revision>0), previous_revision integer, previous_sha256 text,
 id uuid NOT NULL, actor uuid NOT NULL, action text NOT NULL CHECK(action IN ('prepare','submit','accept','return')),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256~'^[a-f0-9]{64}$'),
 event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256~'^[a-f0-9]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,contract_id,revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
 UNIQUE(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id) REFERENCES roof_ops.contract(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,contract_id,schedule_revision,schedule_sha256) REFERENCES roof_ops.commercial_schedule_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,previous_revision,previous_sha256) REFERENCES roof_ops.commercial_progress_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 CHECK((revision=1 AND action='prepare' AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
       (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','actor','revision','action','state','preparedBy','throughDate','scheduleRevision','scheduleSha256','applicationNumber','lines','totals','notes','createdAt']
       AND (event->>'scheduleRevision')::int=schedule_revision AND event->>'scheduleSha256'=schedule_sha256 AND (event->>'id')::uuid=id AND (event->>'actor')::uuid=actor AND (event->>'revision')::int=revision AND event->>'action'=action)
);
CREATE INDEX commercial_progress_accepted ON roof_ops.commercial_progress_event(tenant_id,entity_id,contract_id,revision DESC) WHERE action='accept';
ALTER TABLE roof_ops.commercial_progress_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.commercial_progress_event FORCE ROW LEVEL SECURITY;
CREATE POLICY commercial_progress_scope ON roof_ops.commercial_progress_event USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.commercial_progress_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.commercial_progress_event TO roof_ops_runtime;
