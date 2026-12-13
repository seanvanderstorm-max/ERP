CREATE TABLE roof_ops.wip_pending_change_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,change_id uuid NOT NULL,
 id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),actor uuid NOT NULL,previous_revision int,previous_sha256 text,source_version_id uuid,resolution_version_id uuid,
 event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256~'^[0-9a-f]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,job_id,change_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),UNIQUE(tenant_id,entity_id,job_id,change_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,resolution_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id,change_id,previous_revision,previous_sha256) REFERENCES roof_ops.wip_pending_change_event(tenant_id,entity_id,job_id,change_id,revision,event_sha256),
 CHECK((revision=1 AND id=change_id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK(event ?& ARRAY['id','jobId','branchId','customerId','actor','action','changeId','revision','previousSha256','status','data','resolution','createdAt','financialEffect'] AND event->>'id'=id::text
 AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text AND event->>'changeId'=change_id::text AND event->>'actor'=actor::text
 AND (event->>'revision')::int=revision AND event->>'status' IN ('open','closed') AND event->>'action' IN ('record_pending_change','close_pending_change') AND event->>'financialEffect'='none')
);
ALTER TABLE roof_ops.wip_pending_change_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_pending_change_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_pending_change_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_pending_change_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_pending_change_event TO roof_ops_runtime;
