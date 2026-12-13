-- A rescan preserves the source version and records the exact new version.
CREATE TABLE roof_ops.document_rescan (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, result_version_id uuid NOT NULL,
 document_id uuid NOT NULL, source_version_id uuid NOT NULL, subject text NOT NULL, key text NOT NULL,
 request_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,result_version_id), UNIQUE(tenant_id,entity_id,subject,key),
 FOREIGN KEY(tenant_id,entity_id,document_id) REFERENCES roof_ops.document(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,source_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,result_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
 CHECK(source_version_id <> result_version_id)
);
ALTER TABLE roof_ops.document_rescan ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.document_rescan FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.document_rescan USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.document_rescan FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.document_rescan TO roof_ops_runtime;
ALTER TABLE roof_ops.document_audit DROP CONSTRAINT document_audit_action_check;
ALTER TABLE roof_ops.document_audit ADD CONSTRAINT document_audit_action_check CHECK(action IN('upload','download','retire','rescan'));
