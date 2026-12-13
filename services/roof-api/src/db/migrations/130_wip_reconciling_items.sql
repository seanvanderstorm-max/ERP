CREATE TABLE roof_ops.wip_reconciling_item_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,
 item_id uuid NOT NULL,id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),previous_revision int,previous_sha256 text,actor uuid NOT NULL,document_version_id uuid,
 origin_cutoff date NOT NULL,effective_date date NOT NULL,control_revision int NOT NULL,control_sha256 text NOT NULL,
 ledger_key text NOT NULL CHECK(ledger_key~'^[0-9a-f]{64}$'),event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,job_id,item_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,job_id,item_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id,item_id,previous_revision,previous_sha256) REFERENCES roof_ops.wip_reconciling_item_event(tenant_id,entity_id,job_id,item_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id,origin_cutoff,control_revision,control_sha256) REFERENCES roof_ops.wip_external_control_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 CHECK(effective_date>=origin_cutoff),
 CHECK((revision=1 AND id=item_id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','jobId','branchId','customerId','itemId','actor','action','revision','previousSha256','status','originCutoff','control','date','owner','dueDate','evidenceRequest','disposition','createdAt','financialEffect']
 AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'itemId'=item_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
 AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND event->>'status' IN ('open','resolved') AND event->>'financialEffect'='none')
);
CREATE INDEX wip_reconciling_item_ledger ON roof_ops.wip_reconciling_item_event(tenant_id,entity_id,job_id,ledger_key);
CREATE UNIQUE INDEX wip_reconciling_item_original ON roof_ops.wip_reconciling_item_event(tenant_id,entity_id,job_id,origin_cutoff,control_sha256) WHERE revision=1;
CREATE INDEX wip_reconciling_item_asof ON roof_ops.wip_reconciling_item_event(tenant_id,entity_id,job_id,item_id,effective_date,revision);
ALTER TABLE roof_ops.wip_reconciling_item_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_reconciling_item_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_reconciling_item_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_reconciling_item_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_reconciling_item_event TO roof_ops_runtime;
