CREATE TABLE roof_ops.document (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, job_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0), retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,job_id,id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.document_content (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  bytes bytea NOT NULL CHECK(octet_length(bytes) BETWEEN 1 AND 5242880),
  PRIMARY KEY(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.document_version (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, document_id uuid NOT NULL,
  number integer NOT NULL CHECK(number>0), object_id uuid NOT NULL,
  filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 160),
  media_type text NOT NULL CHECK(media_type IN('application/pdf','image/png','image/jpeg')),
  byte_length integer NOT NULL CHECK(byte_length BETWEEN 1 AND 5242880),
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  scan_state text NOT NULL CHECK(scan_state IN('quarantined','clean','rejected')),
  scan_engine text, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,document_id,number),
  UNIQUE(tenant_id,entity_id,object_id),
  FOREIGN KEY(tenant_id,entity_id,document_id) REFERENCES roof_ops.document(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,object_id) REFERENCES roof_ops.document_content(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.document_receipt (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, subject text NOT NULL, key text NOT NULL,
  request_hash text NOT NULL, document_id uuid NOT NULL, response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,subject,key),
  FOREIGN KEY(tenant_id,entity_id,document_id) REFERENCES roof_ops.document(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.document_audit (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  document_id uuid NOT NULL, version_id uuid,
  action text NOT NULL CHECK(action IN('upload','download','retire')),
  actor text NOT NULL, request_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,document_id) REFERENCES roof_ops.document(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['document','document_content','document_version','document_receipt','document_audit'] LOOP
    EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
    EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
  END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.document,roof_ops.document_content,roof_ops.document_version,roof_ops.document_receipt,roof_ops.document_audit FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.document,roof_ops.document_content,roof_ops.document_version,roof_ops.document_receipt,roof_ops.document_audit TO roof_ops_runtime;
GRANT UPDATE(revision,retired_at) ON roof_ops.document TO roof_ops_runtime;
CREATE INDEX document_job ON roof_ops.document(tenant_id,entity_id,job_id,id);
CREATE INDEX document_audit_object ON roof_ops.document_audit(tenant_id,entity_id,document_id,created_at);
