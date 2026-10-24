CREATE TABLE roof_ops.purchase_record (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,branch_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('vendor','order')),state text NOT NULL CHECK(state IN('active','inactive','draft','in_review','prepared')),
 data jsonb NOT NULL,source jsonb NOT NULL,job_id uuid,estimate_id uuid,vendor_id uuid,source_version_id uuid,
 prepared_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '',revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,estimate_id) REFERENCES roof_ops.estimate(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,vendor_id) REFERENCES roof_ops.purchase_record(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.estimate_version(tenant_id,entity_id,id),
 CHECK((kind='vendor' AND state IN('active','inactive') AND job_id IS NULL AND vendor_id IS NULL AND estimate_id IS NULL AND source_version_id IS NULL) OR(kind='order' AND state IN('draft','in_review','prepared') AND job_id IS NOT NULL AND vendor_id IS NOT NULL AND estimate_id IS NOT NULL AND source_version_id IS NOT NULL)),
 CHECK(state<>'prepared' OR(reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.purchase_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,number integer NOT NULL,
 action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.purchase_record(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.purchase_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,record_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.purchase_record(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['purchase_record','purchase_version','purchase_receipt'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.purchase_record,roof_ops.purchase_version,roof_ops.purchase_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.purchase_record,roof_ops.purchase_version,roof_ops.purchase_receipt TO roof_ops_runtime;
GRANT UPDATE(state,data,source,job_id,estimate_id,vendor_id,source_version_id,prepared_by,reviewed_by,review_notes,revision,updated_at) ON roof_ops.purchase_record TO roof_ops_runtime;
CREATE INDEX purchase_branch ON roof_ops.purchase_record(tenant_id,entity_id,branch_id,kind,id);
