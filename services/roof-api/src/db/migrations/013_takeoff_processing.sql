ALTER TABLE roof_ops.takeoff_version ADD CONSTRAINT takeoff_processing_version UNIQUE(tenant_id,entity_id,takeoff_id,number,id);
ALTER TABLE roof_ops.takeoff ADD CONSTRAINT takeoff_processing_lineage UNIQUE(tenant_id,entity_id,id,branch_id);
CREATE TABLE roof_ops.takeoff_task (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,takeoff_id uuid NOT NULL,branch_id uuid NOT NULL,
 input_revision integer NOT NULL,input_version_id uuid NOT NULL,input_snapshot jsonb NOT NULL,input_sha256 text NOT NULL,source_version_id uuid NOT NULL,source_sha256 text NOT NULL,engine text NOT NULL CHECK(engine IN('takeoff-v1','takeoff-v2')),
 created_by uuid NOT NULL REFERENCES roof_ops.identity_member(id),state text NOT NULL CHECK(state IN('queued','processing','succeeded','failed','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),revision integer NOT NULL CHECK(revision>0),
 lease_id uuid,lease_until timestamptz,worker_id uuid REFERENCES roof_ops.identity_member(id),completed_lease_id uuid,
 result jsonb,result_sha256 text,error_code text,retryable boolean NOT NULL DEFAULT false,published_revision integer,published_version_id uuid,
 queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),started_at timestamptz,finished_at timestamptz,last_queue_ms bigint,last_duration_ms bigint,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,takeoff_id,input_revision),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,branch_id) REFERENCES roof_ops.takeoff(tenant_id,entity_id,id,branch_id),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,input_revision,input_version_id) REFERENCES roof_ops.takeoff_version(tenant_id,entity_id,takeoff_id,number,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,takeoff_id,published_revision,published_version_id) REFERENCES roof_ops.takeoff_version(tenant_id,entity_id,takeoff_id,number,id),
 CHECK(input_sha256~'^[a-f0-9]{64}$' AND source_sha256~'^[a-f0-9]{64}$'),
 CHECK((state='processing')=(lease_id IS NOT NULL AND lease_until IS NOT NULL)),CHECK(state<>'processing' OR worker_id IS NOT NULL),
 CHECK((state='succeeded')=(result IS NOT NULL AND result_sha256 IS NOT NULL)),CHECK(state<>'succeeded' OR(published_version_id IS NOT NULL AND completed_lease_id IS NOT NULL)),
 CHECK((published_revision IS NULL)=(published_version_id IS NULL)),CHECK(NOT retryable OR(state='failed' AND attempts<3)),CHECK(state<>'failed' OR error_code IS NOT NULL)
);
CREATE UNIQUE INDEX takeoff_one_active_task ON roof_ops.takeoff_task(tenant_id,entity_id,takeoff_id) WHERE state IN('queued','processing');
CREATE INDEX takeoff_task_queue ON roof_ops.takeoff_task(tenant_id,entity_id,branch_id,state,queued_at,id);
CREATE TABLE roof_ops.takeoff_task_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,task_id uuid NOT NULL,number integer NOT NULL,
 action text NOT NULL CHECK(action IN('enqueue','claim','reclaim','succeed','fail','retry','cancel','recover')),reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,task_id,number),UNIQUE(tenant_id,entity_id,task_id,id),FOREIGN KEY(tenant_id,entity_id,task_id) REFERENCES roof_ops.takeoff_task(tenant_id,entity_id,id),CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=task_id)
);
CREATE TABLE roof_ops.takeoff_task_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,task_id uuid NOT NULL,event_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,task_id) REFERENCES roof_ops.takeoff_task(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,task_id,event_id) REFERENCES roof_ops.takeoff_task_event(tenant_id,entity_id,task_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['takeoff_task','takeoff_task_event','takeoff_task_receipt'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.takeoff_task,roof_ops.takeoff_task_event,roof_ops.takeoff_task_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.takeoff_task,roof_ops.takeoff_task_event,roof_ops.takeoff_task_receipt TO roof_ops_runtime;
GRANT UPDATE(state,attempts,revision,lease_id,lease_until,worker_id,completed_lease_id,result,result_sha256,error_code,retryable,published_revision,published_version_id,queued_at,started_at,finished_at,last_queue_ms,last_duration_ms,updated_at) ON roof_ops.takeoff_task TO roof_ops_runtime;
