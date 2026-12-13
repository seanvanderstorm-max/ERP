CREATE TABLE roof_ops.control_operator_key (
  operator_id text PRIMARY KEY CHECK(length(btrim(operator_id)) BETWEEN 1 AND 200 AND operator_id=btrim(operator_id)),
  public_key_pem text NOT NULL CHECK(length(public_key_pem) BETWEEN 1 AND 8192),
  fingerprint text NOT NULL UNIQUE CHECK(fingerprint ~ '^sha256:[A-Za-z0-9_-]{43}$'),
  status text NOT NULL DEFAULT 'active' CHECK(status IN('active','revoked')),
  enrolled_by text NOT NULL CHECK(length(btrim(enrolled_by)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_by text,
  revoked_at timestamptz,
  revoke_reason text,
  CHECK((status='active' AND revoked_by IS NULL AND revoked_at IS NULL AND revoke_reason IS NULL) OR
    (status='revoked' AND revoked_by IS NOT NULL AND length(btrim(revoked_by)) BETWEEN 1 AND 200 AND
      revoked_at IS NOT NULL AND revoke_reason IS NOT NULL AND length(btrim(revoke_reason)) BETWEEN 1 AND 500))
);
CREATE TABLE roof_ops.control_operator_key_event (
  id uuid PRIMARY KEY,
  operator_id text NOT NULL REFERENCES roof_ops.control_operator_key(operator_id),
  action text NOT NULL CHECK(action IN('enroll','revoke')),
  actor text NOT NULL CHECK(length(btrim(actor)) BETWEEN 1 AND 200),
  fingerprint text NOT NULL CHECK(fingerprint ~ '^sha256:[A-Za-z0-9_-]{43}$'),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX control_operator_key_event_order ON roof_ops.control_operator_key_event(operator_id,created_at,id);
REVOKE ALL ON roof_ops.control_operator_key,roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;

CREATE FUNCTION roof_ops.reject_control_operator_key_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Control operator key events are immutable' USING ERRCODE='55000';
END;
$$;
REVOKE ALL ON FUNCTION roof_ops.reject_control_operator_key_event_mutation() FROM PUBLIC,roof_ops_runtime;
CREATE TRIGGER control_operator_key_event_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.control_operator_key_event
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_control_operator_key_event_mutation();
