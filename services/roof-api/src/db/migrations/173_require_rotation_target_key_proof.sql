-- Apply the target proof requirement to all future rotation and recovery requests.
-- Existing immutable requests without a proof remain readable, but approval fails closed.
ALTER TABLE roof_ops.control_operator_key_rotation_event
  ADD CONSTRAINT control_operator_rotation_target_proof_required
  CHECK(action NOT IN('rotate_request','recovery_request') OR target_proof_signature IS NOT NULL)
  NOT VALID;

REVOKE ALL ON roof_ops.control_operator_key_rotation_event FROM PUBLIC,roof_ops_runtime;
