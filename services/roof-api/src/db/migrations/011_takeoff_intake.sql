CREATE TABLE roof_ops.takeoff (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,property_id uuid NOT NULL,
 title text NOT NULL,document_id uuid NOT NULL,source_version_id uuid NOT NULL,source_snapshot jsonb NOT NULL,input jsonb NOT NULL,
 state text NOT NULL CHECK(state IN('intake','failed','review_ready','reviewed')),result jsonb,result_sha256 text,failure text,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),prepared_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '',
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id,branch_id,customer_id,property_id) REFERENCES roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,document_id) REFERENCES roof_ops.document(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 CHECK((state IN('review_ready','reviewed'))=(result IS NOT NULL AND result_sha256 IS NOT NULL)),
 CHECK(state<>'reviewed' OR(reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.takeoff_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,takeoff_id uuid NOT NULL,number integer NOT NULL CHECK(number>0),
 action text NOT NULL CHECK(action IN('create','process','review','revise')),reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,takeoff_id,number),FOREIGN KEY(tenant_id,entity_id,takeoff_id) REFERENCES roof_ops.takeoff(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=takeoff_id)
);
CREATE TABLE roof_ops.takeoff_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,takeoff_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,takeoff_id) REFERENCES roof_ops.takeoff(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['takeoff','takeoff_version','takeoff_receipt'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.takeoff,roof_ops.takeoff_version,roof_ops.takeoff_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.takeoff,roof_ops.takeoff_version,roof_ops.takeoff_receipt TO roof_ops_runtime;
GRANT UPDATE(title,document_id,source_version_id,source_snapshot,input,state,result,result_sha256,failure,attempts,prepared_by,reviewed_by,review_notes,revision,updated_at) ON roof_ops.takeoff TO roof_ops_runtime;
CREATE INDEX takeoff_branch ON roof_ops.takeoff(tenant_id,entity_id,branch_id,id);
