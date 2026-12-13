-- Supplement-linked manual evidence checklist. No file storage, accounting or external sends.
CREATE TABLE roof_ops.supplement_evidence (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,supplement_id uuid NOT NULL,claim_id uuid NOT NULL,job_id uuid NOT NULL,branch_id uuid NOT NULL,
 source jsonb NOT NULL,data jsonb NOT NULL,revision integer NOT NULL CHECK(revision>0),created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,supplement_id) REFERENCES roof_ops.insurance_supplement(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,claim_id) REFERENCES roof_ops.insurance_claim(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.supplement_evidence_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,number integer NOT NULL CHECK(number>0),
 action text NOT NULL CHECK(action IN('create','update')),actor text NOT NULL,request_id text NOT NULL,
 snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL CHECK(snapshot_sha256~'^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.supplement_evidence(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.supplement_evidence_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL CHECK(request_hash~'^[a-f0-9]{64}$'),
 record_id uuid NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.supplement_evidence(tenant_id,entity_id,id)
);
DO $policies$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['supplement_evidence','supplement_evidence_version','supplement_evidence_command'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.supplement_evidence,roof_ops.supplement_evidence_version,roof_ops.supplement_evidence_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.supplement_evidence,roof_ops.supplement_evidence_version,roof_ops.supplement_evidence_command TO roof_ops_runtime;
GRANT UPDATE(data,revision,updated_at) ON roof_ops.supplement_evidence TO roof_ops_runtime;
CREATE INDEX supplement_evidence_supplement ON roof_ops.supplement_evidence(tenant_id,entity_id,supplement_id,id);
