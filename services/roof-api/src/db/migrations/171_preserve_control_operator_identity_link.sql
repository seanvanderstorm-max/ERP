-- Keep the immutable operator audit and supervised recovery path tied to the
-- membership UUID. Offboard with disabled_at; do not hard-delete the identity.
ALTER TABLE roof_ops.control_operator_key
  DROP CONSTRAINT control_operator_key_identity_member_fk;

ALTER TABLE roof_ops.control_operator_key
  ADD CONSTRAINT control_operator_key_identity_member_fk
  FOREIGN KEY(identity_member_id) REFERENCES roof_ops.identity_member(id) ON DELETE RESTRICT;

REVOKE ALL ON roof_ops.control_operator_key FROM PUBLIC,roof_ops_runtime;
