ALTER TABLE roof_ops.personal_business_list ADD COLUMN removed_at timestamptz;
DROP INDEX roof_ops.personal_business_list_name;
CREATE UNIQUE INDEX personal_business_list_name ON roof_ops.personal_business_list(tenant_id,entity_id,member_id,lower(name)) WHERE removed_at IS NULL;
GRANT UPDATE (removed_at) ON roof_ops.personal_business_list TO roof_ops_runtime;