CREATE TABLE roof_ops.wip_commitment_source_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,
 source_id uuid NOT NULL,id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),previous_revision int,previous_sha256 text,actor uuid NOT NULL,document_version_id uuid,
 source_key text NOT NULL CHECK(source_key~'^[0-9a-f]{64}$'),event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,job_id,source_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,job_id,source_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id,source_id,previous_revision,previous_sha256) REFERENCES roof_ops.wip_commitment_source_event(tenant_id,entity_id,job_id,source_id,revision,event_sha256),
 CHECK((revision=1 AND id=source_id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','jobId','branchId','customerId','sourceId','actor','action','revision','previousSha256','status','data','createdAt','financialEffect']
 AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'sourceId'=source_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
 AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND event->>'status' IN ('pending','verified','returned') AND event->>'financialEffect'='none')
);
CREATE INDEX wip_commitment_source_identity ON roof_ops.wip_commitment_source_event(tenant_id,entity_id,job_id,source_key);
CREATE TABLE roof_ops.wip_forecast_detail_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,cutoff date NOT NULL,
 id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),previous_revision int,previous_sha256 text,actor uuid NOT NULL,classification_revision int NOT NULL,classification_sha256 text NOT NULL,
 event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,job_id,cutoff,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id,cutoff,classification_revision,classification_sha256) REFERENCES roof_ops.wip_cost_class_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id,cutoff,previous_revision,previous_sha256) REFERENCES roof_ops.wip_forecast_detail_event(tenant_id,entity_id,job_id,cutoff,revision,event_sha256),
 CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','jobId','branchId','customerId','cutoff','actor','action','revision','previousSha256','classification','categories','totals','createdAt','financialEffect']
 AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
 AND event->>'actor'=actor::text AND (event->>'cutoff')::date=cutoff AND (event->>'revision')::int=revision AND event->>'action'='prepare_forecast' AND event->>'financialEffect'='none')
);
ALTER TABLE roof_ops.wip_commitment_source_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_commitment_source_event FORCE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_forecast_detail_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_forecast_detail_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_commitment_source_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
CREATE POLICY scope ON roof_ops.wip_forecast_detail_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_commitment_source_event,roof_ops.wip_forecast_detail_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_commitment_source_event,roof_ops.wip_forecast_detail_event TO roof_ops_runtime;
