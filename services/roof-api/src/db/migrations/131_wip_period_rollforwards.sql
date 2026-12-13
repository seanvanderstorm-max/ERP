CREATE TABLE roof_ops.wip_period_rollforward_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,cutoff date NOT NULL,
 id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),previous_revision int,previous_sha256 text,actor uuid NOT NULL,document_version_id uuid,
 opening_cutoff date NOT NULL,opening_revision int NOT NULL,opening_sha256 text NOT NULL,
 position_revision int NOT NULL,position_sha256 text NOT NULL,
 event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,job_id,cutoff,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id,cutoff,previous_revision,previous_sha256) REFERENCES roof_ops.wip_period_rollforward_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id,cutoff,position_revision,position_sha256) REFERENCES roof_ops.wip_contract_position_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id,opening_cutoff,opening_revision,opening_sha256) REFERENCES roof_ops.wip_contract_position_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 CHECK(opening_cutoff<=cutoff),
 CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','jobId','branchId','customerId','cutoff','actor','action','revision','previousSha256','candidate','reason','createdAt','financialEffect']
 AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
 AND event->>'actor'=actor::text AND (event->>'cutoff')::date=cutoff AND (event->>'revision')::int=revision AND event->>'action'='save_rollforward' AND event->>'financialEffect'='none')
);
ALTER TABLE roof_ops.wip_period_rollforward_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_period_rollforward_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_period_rollforward_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_period_rollforward_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_period_rollforward_event TO roof_ops_runtime;
