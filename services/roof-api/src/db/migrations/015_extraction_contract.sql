CREATE TABLE roof_ops.extraction_task (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,takeoff_id uuid NOT NULL,branch_id uuid NOT NULL,
 input_revision integer NOT NULL,input_version_id uuid NOT NULL,input_snapshot jsonb NOT NULL,input_sha256 text NOT NULL,
 source_sha256 text NOT NULL,adapter jsonb NOT NULL,adapter_sha256 text NOT NULL,created_by uuid NOT NULL REFERENCES roof_ops.identity_member(id),
 state text NOT NULL CHECK(state IN('queued','processing','uncertain','candidate','rejected','failed','cancelled','adopted')),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease_id uuid,lease_until timestamptz,worker_id uuid REFERENCES roof_ops.identity_member(id),
 dispatched boolean NOT NULL DEFAULT false,settled boolean NOT NULL DEFAULT false,retryable boolean NOT NULL DEFAULT false,
 inspection jsonb,output jsonb,output_sha256 text,error_code text,adopted_version_id uuid,adopted_revision integer,
 last_duration_ms bigint,last_queue_ms bigint,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,takeoff_id,input_revision),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,branch_id) REFERENCES roof_ops.takeoff(tenant_id,entity_id,id,branch_id),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,input_revision,input_version_id) REFERENCES roof_ops.takeoff_version(tenant_id,entity_id,takeoff_id,number,id),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,adopted_revision,adopted_version_id) REFERENCES roof_ops.takeoff_version(tenant_id,entity_id,takeoff_id,number,id),
 CHECK((lease_id IS NULL)=(lease_until IS NULL)),CHECK(lease_id IS NULL OR worker_id IS NOT NULL),
 CHECK((output IS NULL)=(output_sha256 IS NULL)),CHECK(NOT dispatched OR inspection IS NOT NULL),
 CHECK(state NOT IN('candidate','adopted') OR (settled AND output->>'status'='candidate')),
 CHECK((adopted_version_id IS NULL)=(adopted_revision IS NULL)),CHECK((state='adopted')=(adopted_version_id IS NOT NULL))
);
CREATE TABLE roof_ops.extraction_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,task_id uuid NOT NULL,number integer NOT NULL,
 action text NOT NULL CHECK(action IN('enqueue','claim','dispatch','outcome','retry','cancel','adopt','recover')),reason text NOT NULL,
 actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,task_id,number),UNIQUE(tenant_id,entity_id,task_id,id),
 FOREIGN KEY(tenant_id,entity_id,task_id) REFERENCES roof_ops.extraction_task(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=task_id)
);
CREATE TABLE roof_ops.extraction_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,task_id uuid NOT NULL,event_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,task_id,event_id) REFERENCES roof_ops.extraction_event(tenant_id,entity_id,task_id,id)
);
-- Used only by an explicitly injected isolated synthetic collaborator, never by production startup.
CREATE TABLE roof_ops.synthetic_extraction_effect (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,identity text NOT NULL,task_id uuid NOT NULL,request_hash text NOT NULL,output jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,identity),FOREIGN KEY(tenant_id,entity_id,task_id) REFERENCES roof_ops.extraction_task(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['extraction_task','extraction_event','extraction_receipt','synthetic_extraction_effect'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.extraction_task,roof_ops.extraction_event,roof_ops.extraction_receipt,roof_ops.synthetic_extraction_effect FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.extraction_task,roof_ops.extraction_event,roof_ops.extraction_receipt,roof_ops.synthetic_extraction_effect TO roof_ops_runtime;
GRANT UPDATE(state,revision,attempts,lease_id,lease_until,worker_id,dispatched,settled,retryable,inspection,output,output_sha256,error_code,adopted_version_id,adopted_revision,last_duration_ms,last_queue_ms,updated_at) ON roof_ops.extraction_task TO roof_ops_runtime;
