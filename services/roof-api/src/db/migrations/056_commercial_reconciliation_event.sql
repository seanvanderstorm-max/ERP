CREATE TABLE roof_ops.commercial_reconciliation_event (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, contract_id uuid NOT NULL, source_schedule_revision integer NOT NULL, source_schedule_sha256 text NOT NULL, target_schedule_revision integer NOT NULL, target_schedule_sha256 text NOT NULL, progress_revision integer NOT NULL, progress_sha256 text NOT NULL,
 revision integer NOT NULL CHECK(revision>0), previous_revision integer, previous_sha256 text,
 id uuid NOT NULL, actor uuid NOT NULL, action text NOT NULL CHECK(action IN ('prepare','submit','accept','return')),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256~'^[a-f0-9]{64}$'),
 event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256~'^[a-f0-9]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,contract_id,revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
 UNIQUE(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id) REFERENCES roof_ops.contract(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,contract_id,source_schedule_revision,source_schedule_sha256) REFERENCES roof_ops.commercial_schedule_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,target_schedule_revision,target_schedule_sha256) REFERENCES roof_ops.commercial_schedule_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,progress_revision,progress_sha256) REFERENCES roof_ops.commercial_progress_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,previous_revision,previous_sha256) REFERENCES roof_ops.commercial_reconciliation_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 CHECK((revision=1 AND action='prepare' AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
       (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','actor','revision','action','state','preparedBy','sourceScheduleRevision','sourceScheduleSha256','targetScheduleRevision','targetScheduleSha256','priorProgressSha256','mappings','totalCents','notes','createdAt']
       AND (event->>'targetScheduleRevision')::int=target_schedule_revision AND event->>'targetScheduleSha256'=target_schedule_sha256 AND (event->>'sourceScheduleRevision')::int=source_schedule_revision AND event->>'sourceScheduleSha256'=source_schedule_sha256 AND (event->>'priorProgressRevision')::int=progress_revision AND event->>'priorProgressSha256'=progress_sha256 AND (event->>'id')::uuid=id AND (event->>'actor')::uuid=actor AND (event->>'revision')::int=revision AND event->>'action'=action)
);
CREATE INDEX commercial_reconciliation_accepted ON roof_ops.commercial_reconciliation_event(tenant_id,entity_id,contract_id,progress_sha256,revision DESC) WHERE action='accept';
ALTER TABLE roof_ops.commercial_reconciliation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.commercial_reconciliation_event FORCE ROW LEVEL SECURITY;
CREATE POLICY commercial_reconciliation_scope ON roof_ops.commercial_reconciliation_event USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.commercial_reconciliation_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.commercial_reconciliation_event TO roof_ops_runtime;
