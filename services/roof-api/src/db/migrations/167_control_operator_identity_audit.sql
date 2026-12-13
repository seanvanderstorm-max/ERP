-- Preserve immutable actor and target identity attribution if memberships later change or disappear.
ALTER TABLE roof_ops.control_operator_key_event
  ADD COLUMN actor_identity_member_id uuid;

ALTER TABLE roof_ops.control_operator_key_rotation_event
  ADD COLUMN actor_identity_member_id uuid,
  ADD COLUMN target_identity_member_id uuid;

REVOKE ALL ON roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;
REVOKE ALL ON roof_ops.control_operator_key_rotation_event FROM PUBLIC,roof_ops_runtime;
