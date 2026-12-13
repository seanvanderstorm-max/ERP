ALTER TABLE roof_ops.claim_depreciation_event ADD COLUMN document_version_id uuid,
  ADD FOREIGN KEY(tenant_id,entity_id,document_version_id) REFERENCES roof_ops.document_version(tenant_id,entity_id,id),
  ADD CHECK ((event#>>'{data,evidence,versionId}') IS NOT DISTINCT FROM document_version_id::text);
