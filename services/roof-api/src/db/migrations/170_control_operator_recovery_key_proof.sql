-- Preserve the replacement key's signed proof of possession with its recovery request.
ALTER TABLE roof_ops.control_operator_key_rotation_event
  ADD COLUMN target_proof_signature text
  CHECK(target_proof_signature IS NULL OR target_proof_signature ~ '^[A-Za-z0-9_-]{86}$');

REVOKE ALL ON roof_ops.control_operator_key_rotation_event FROM PUBLIC,roof_ops_runtime;
