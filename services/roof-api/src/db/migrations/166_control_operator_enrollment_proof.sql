ALTER TABLE roof_ops.control_operator_key_event
  ADD COLUMN request_id uuid;

CREATE UNIQUE INDEX control_operator_key_event_request_id_unique
  ON roof_ops.control_operator_key_event(request_id) WHERE request_id IS NOT NULL;

REVOKE ALL ON roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;
