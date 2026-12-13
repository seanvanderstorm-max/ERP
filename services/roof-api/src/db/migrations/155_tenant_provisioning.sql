ALTER TABLE roof_ops.tenant ALTER COLUMN lifecycle_state SET DEFAULT 'provisioning';
ALTER TABLE roof_ops.tenant DROP CONSTRAINT tenant_lifecycle_state_check;
ALTER TABLE roof_ops.tenant ADD CONSTRAINT tenant_lifecycle_state_valid
  CHECK(lifecycle_state IN('provisioning','active','suspended'));

ALTER TABLE roof_ops.tenant_lifecycle_event DROP CONSTRAINT tenant_lifecycle_event_previous_state_check;
ALTER TABLE roof_ops.tenant_lifecycle_event ADD CONSTRAINT tenant_lifecycle_event_previous_state_valid
  CHECK(previous_state IN('provisioning','active','suspended'));
ALTER TABLE roof_ops.tenant_lifecycle_event DROP CONSTRAINT tenant_lifecycle_event_next_state_check;
ALTER TABLE roof_ops.tenant_lifecycle_event ADD CONSTRAINT tenant_lifecycle_event_next_state_valid
  CHECK(next_state IN('provisioning','active','suspended'));
