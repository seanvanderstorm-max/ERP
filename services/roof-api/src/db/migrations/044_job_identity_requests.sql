-- Reviewable identity requests retain proposals and decisions, never job writes.
CREATE TABLE roof_ops.job_identity_request (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
 job_id uuid NOT NULL, source_branch_id uuid NOT NULL, target_branch_id uuid NOT NULL,
 source jsonb NOT NULL, target jsonb NOT NULL, reason text NOT NULL,
 advisory text NOT NULL CHECK(advisory IN('allowed_at_check','retained_dependency')),
 state text NOT NULL CHECK(state IN('draft','in_review','reviewed','rejected','withdrawn')),
 prepared_by text NOT NULL, reviewed_by text, review_notes text NOT NULL DEFAULT '',
 revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,target_branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 CHECK(state<>'reviewed' OR(reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.job_identity_request_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,
 number integer NOT NULL CHECK(number>0),action text NOT NULL CHECK(action IN('create','submit','review','reject','withdraw')),
 reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256~'^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.job_identity_request(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.job_identity_request_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,
 request_hash text NOT NULL CHECK(request_hash~'^[a-f0-9]{64}$'),record_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.job_identity_request(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['job_identity_request','job_identity_request_version','job_identity_request_command'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.job_identity_request,roof_ops.job_identity_request_version,roof_ops.job_identity_request_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.job_identity_request,roof_ops.job_identity_request_version,roof_ops.job_identity_request_command TO roof_ops_runtime;
GRANT UPDATE(state,reviewed_by,review_notes,revision,updated_at) ON roof_ops.job_identity_request TO roof_ops_runtime;
CREATE INDEX job_identity_request_job ON roof_ops.job_identity_request(tenant_id,entity_id,job_id,id);
