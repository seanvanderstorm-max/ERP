-- An operator key is only authoritative while its linked RoofUs identity membership is active.
-- ON DELETE SET NULL preserves the key/audit history while making it unusable.
ALTER TABLE roof_ops.control_operator_key
  ADD COLUMN identity_member_id uuid;
ALTER TABLE roof_ops.control_operator_key
  ADD CONSTRAINT control_operator_key_identity_member_fk
  FOREIGN KEY(identity_member_id) REFERENCES roof_ops.identity_member(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX control_operator_key_identity_member_unique
  ON roof_ops.control_operator_key(identity_member_id) WHERE identity_member_id IS NOT NULL;
ALTER TABLE roof_ops.control_operator_key_event
  ADD COLUMN identity_member_id uuid;
REVOKE ALL ON roof_ops.control_operator_key FROM PUBLIC,roof_ops_runtime;
REVOKE ALL ON roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;
