ALTER TABLE roof_ops.control_operator_key_event
  DROP CONSTRAINT control_operator_key_event_action_check;
ALTER TABLE roof_ops.control_operator_key_event
  ADD CONSTRAINT control_operator_key_event_action_valid CHECK(action IN('enroll','revoke','rotate','recover'));
ALTER TABLE roof_ops.control_operator_key_event
  ADD COLUMN previous_fingerprint text CHECK(previous_fingerprint IS NULL OR previous_fingerprint ~ '^sha256:[A-Za-z0-9_-]{43}$');

CREATE TABLE roof_ops.control_operator_key_rotation_event (
  id uuid PRIMARY KEY,
  rotation_id uuid NOT NULL,
  target_operator_id text NOT NULL REFERENCES roof_ops.control_operator_key(operator_id),
  action text NOT NULL CHECK(action IN('rotate_request','recovery_request','approve')),
  actor text NOT NULL CHECK(length(btrim(actor)) BETWEEN 1 AND 200),
  new_public_key_pem text NOT NULL CHECK(length(new_public_key_pem) BETWEEN 1 AND 8192),
  new_fingerprint text NOT NULL CHECK(new_fingerprint ~ '^sha256:[A-Za-z0-9_-]{43}$'),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK((action='rotate_request' AND actor=target_operator_id) OR
    (action='recovery_request' AND actor<>target_operator_id) OR
    (action='approve' AND actor<>target_operator_id))
);
CREATE UNIQUE INDEX control_operator_key_rotation_one_request
  ON roof_ops.control_operator_key_rotation_event(rotation_id) WHERE action IN('rotate_request','recovery_request');
CREATE UNIQUE INDEX control_operator_key_rotation_one_approval
  ON roof_ops.control_operator_key_rotation_event(rotation_id) WHERE action='approve';
CREATE INDEX control_operator_key_rotation_target_order
  ON roof_ops.control_operator_key_rotation_event(target_operator_id,created_at,id);
REVOKE ALL ON roof_ops.control_operator_key_rotation_event FROM PUBLIC,roof_ops_runtime;
CREATE TRIGGER control_operator_key_rotation_event_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.control_operator_key_rotation_event
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_control_operator_key_event_mutation();
