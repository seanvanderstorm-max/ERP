-- Keep authenticated control-operator attribution in immutable tenant lifecycle history.
ALTER TABLE roof_ops.tenant_lifecycle_event
  ADD COLUMN operator_identity_member_id uuid;

ALTER TABLE roof_ops.tenant_activation_readiness_event
  ADD COLUMN prepared_by_identity_member_id uuid,
  ADD COLUMN actor_identity_member_id uuid;

REVOKE INSERT,UPDATE,DELETE ON roof_ops.tenant_lifecycle_event FROM PUBLIC,roof_ops_runtime;
REVOKE INSERT,UPDATE,DELETE ON roof_ops.tenant_activation_readiness_event FROM PUBLIC,roof_ops_runtime;
