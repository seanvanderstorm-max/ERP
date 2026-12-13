CREATE INDEX tenant_data_export_audit_history
  ON roof_ops.tenant_data_export_audit(tenant_id,entity_id,captured_at DESC,id DESC);

-- Audit visibility is read-only and still filtered by tenant/entity RLS plus
-- the API's current-member branch-scope check.
GRANT SELECT ON roof_ops.tenant_data_export_audit TO roof_ops_runtime;
REVOKE UPDATE,DELETE,TRUNCATE ON roof_ops.tenant_data_export_audit FROM PUBLIC,roof_ops_runtime;
