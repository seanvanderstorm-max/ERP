CREATE TABLE roof_ops.material_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,branch_id uuid NOT NULL,job_id uuid NOT NULL,issue_id uuid NOT NULL,
 source_version_id uuid NOT NULL,source_sha256 text NOT NULL,source_snapshot jsonb NOT NULL,
 state text NOT NULL CHECK(state IN('draft','in_review','accepted','voided')),data jsonb NOT NULL,calculation jsonb NOT NULL,evidence_snapshot jsonb,assessment jsonb,
 prepared_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '',effective_revision integer,
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,issue_id) REFERENCES roof_ops.purchase_issue(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.purchase_issue_event(tenant_id,entity_id,id),
 CHECK(effective_revision IS NULL OR(effective_revision>0 AND effective_revision<=revision)),CHECK(state<>'voided' OR effective_revision IS NULL),
 CHECK(state<>'accepted' OR(effective_revision IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0 AND assessment IS NOT NULL))
);
CREATE TABLE roof_ops.material_receipt_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,number integer NOT NULL,action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,
 snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.material_receipt(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.material_receipt_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,record_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.material_receipt(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['material_receipt','material_receipt_version','material_receipt_command'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.material_receipt,roof_ops.material_receipt_version,roof_ops.material_receipt_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.material_receipt,roof_ops.material_receipt_version,roof_ops.material_receipt_command TO roof_ops_runtime;
GRANT UPDATE(state,data,calculation,evidence_snapshot,assessment,prepared_by,reviewed_by,review_notes,effective_revision,revision,updated_at) ON roof_ops.material_receipt TO roof_ops_runtime;
CREATE INDEX material_receipt_issue ON roof_ops.material_receipt(tenant_id,entity_id,issue_id,id);
CREATE INDEX material_receipt_branch ON roof_ops.material_receipt(tenant_id,entity_id,branch_id,id);
CREATE UNIQUE INDEX material_receipt_slip ON roof_ops.material_receipt(tenant_id,entity_id,issue_id,(lower(data->>'packingSlipRef'))) WHERE state<>'voided';
