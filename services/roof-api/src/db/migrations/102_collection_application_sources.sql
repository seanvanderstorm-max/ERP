CREATE TABLE roof_ops.collection_application_observation_event (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,branch_id uuid NOT NULL,
  source_id uuid NOT NULL,id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),previous_revision int,previous_sha256 text,
  actor uuid NOT NULL,action text NOT NULL CHECK(action IN ('record','verify','return','void')),document_version_id uuid,
  event jsonb NOT NULL,event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,source_id,revision),UNIQUE(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,source_id,revision,event_sha256),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,source_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.collection_application_observation_event(tenant_id,entity_id,source_id,revision,event_sha256),
  CHECK((action='record' AND revision=1 AND id=source_id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (action<>'record' AND revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','sourceId','jobId','customerId','branchId','revision','previousSha256','actor','action','createdAt','data','financialEffect']
    AND event->>'id'=id::text AND event->>'sourceId'=source_id::text AND event->>'jobId'=job_id::text AND event->>'customerId'=customer_id::text
    AND event->>'branchId'=branch_id::text AND event->>'actor'=actor::text AND event->>'action'=action AND event->>'financialEffect'='none'
    AND (event->>'revision')::int=revision AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256
    AND (event#>>'{data,evidence,versionId}') IS NOT DISTINCT FROM document_version_id::text)
);
CREATE INDEX collection_application_source_job ON roof_ops.collection_application_observation_event(tenant_id,entity_id,job_id,source_id);
CREATE INDEX collection_application_source_customer ON roof_ops.collection_application_observation_event(tenant_id,entity_id,customer_id,source_id);

CREATE TABLE roof_ops.collection_application_reservation (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,job_id uuid NOT NULL,customer_id uuid NOT NULL,target_id uuid NOT NULL,
  depreciation_event_id uuid NOT NULL, original_id uuid, action text NOT NULL CHECK(action IN ('allocate','void')),
  amount_cents numeric(16,0) NOT NULL CHECK(amount_cents>0),receipt_trace_key text NOT NULL,receipt_reference_key text NOT NULL,
  invoice_key text NOT NULL,application_key text NOT NULL,source_kind text NOT NULL,
  external_review_id uuid,application_version_id uuid,receipt_version_id uuid,invoice_version_id uuid,
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,depreciation_event_id),UNIQUE(tenant_id,entity_id,original_id),
  FOREIGN KEY(tenant_id,entity_id,depreciation_event_id) REFERENCES roof_ops.claim_depreciation_event(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,original_id) REFERENCES roof_ops.collection_application_reservation(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,external_review_id) REFERENCES roof_ops.collection_application_observation_event(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,application_version_id) REFERENCES roof_ops.cash_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,receipt_version_id) REFERENCES roof_ops.cash_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,invoice_version_id) REFERENCES roof_ops.billing_version(tenant_id,entity_id,id),
  CHECK((action='allocate' AND original_id IS NULL) OR (action='void' AND original_id IS NOT NULL AND original_id<>id)),
  CHECK((source_kind='external' AND external_review_id IS NOT NULL AND application_version_id IS NULL AND receipt_version_id IS NULL AND invoice_version_id IS NULL)
     OR (source_kind='roofus' AND external_review_id IS NULL AND application_version_id IS NOT NULL AND receipt_version_id IS NOT NULL AND invoice_version_id IS NOT NULL))
);
CREATE INDEX collection_reservation_trace ON roof_ops.collection_application_reservation(tenant_id,entity_id,customer_id,receipt_trace_key);
CREATE INDEX collection_reservation_reference ON roof_ops.collection_application_reservation(tenant_id,entity_id,customer_id,receipt_reference_key);
CREATE INDEX collection_reservation_line ON roof_ops.collection_application_reservation(tenant_id,entity_id,job_id,invoice_key,application_key);
DO $scope$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['collection_application_observation_event','collection_application_reservation'] LOOP
    EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',t);
    EXECUTE format('REVOKE ALL ON roof_ops.%I FROM PUBLIC,roof_ops_runtime',t);
    EXECUTE format('GRANT SELECT,INSERT ON roof_ops.%I TO roof_ops_runtime',t);
  END LOOP;
END $scope$;
