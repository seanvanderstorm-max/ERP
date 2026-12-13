CREATE TABLE roof_ops.collection_promise_event(
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,
  record_id uuid NOT NULL,id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),previous_revision integer,previous_sha256 text,
  actor uuid NOT NULL,action text NOT NULL CHECK(action ~ '^[a-z][a-z_]{0,59}$'),document_version_id uuid,
  invoice_review_id uuid NOT NULL,invoice_review_sha256 text NOT NULL,dispute_open_id uuid,dispute_open_sha256 text,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,record_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,id,event_sha256),
  UNIQUE(tenant_id,entity_id,record_id,revision,event_sha256),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,record_id,previous_revision,previous_sha256) REFERENCES roof_ops.collection_promise_event(tenant_id,entity_id,record_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,invoice_review_id,invoice_review_sha256) REFERENCES roof_ops.collection_invoice_payer_event(tenant_id,entity_id,id,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,dispute_open_id,dispute_open_sha256) REFERENCES roof_ops.collection_dispute_event(tenant_id,entity_id,id,event_sha256),
  CHECK((dispute_open_id IS NULL)=(dispute_open_sha256 IS NULL)),
  CHECK((revision=1 AND id=record_id AND action='record' AND previous_revision IS NULL AND previous_sha256 IS NULL AND
      event#>>'{data,invoice,review,id}' IS NOT DISTINCT FROM invoice_review_id::text AND event#>>'{data,invoice,review,sha256}' IS NOT DISTINCT FROM invoice_review_sha256 AND
      event#>>'{data,dispute,event,id}' IS NOT DISTINCT FROM dispute_open_id::text AND event#>>'{data,dispute,event,sha256}' IS NOT DISTINCT FROM dispute_open_sha256)
    OR (revision>1 AND action<>'record' AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','promiseId','jobId','branchId','customerId','actor','action','revision','previousSha256','createdAt','financialEffect','data']
    AND event->>'id'=id::text AND event->>'promiseId'=record_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text AND event->>'customerId'=customer_id::text
    AND event->>'actor'=actor::text AND event->>'action'=action AND (event->>'revision')::int=revision AND event->>'financialEffect'='none'
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256 AND
    coalesce(event#>>'{data,evidence,versionId}',event#>>'{data,terms,evidence,versionId}') IS NOT DISTINCT FROM document_version_id::text)
);
CREATE INDEX collection_promise_job ON roof_ops.collection_promise_event(tenant_id,entity_id,job_id,record_id);
CREATE INDEX collection_promise_payer ON roof_ops.collection_promise_event(tenant_id,entity_id,invoice_review_id,record_id);
CREATE INDEX collection_promise_dispute ON roof_ops.collection_promise_event(tenant_id,entity_id,dispute_open_id,record_id);
ALTER TABLE roof_ops.collection_promise_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.collection_promise_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.collection_promise_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.collection_promise_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.collection_promise_event TO roof_ops_runtime;
