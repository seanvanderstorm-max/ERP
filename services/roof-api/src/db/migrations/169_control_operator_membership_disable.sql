-- A disabled RoofUs membership must permanently revoke its linked control key.
-- Re-enabling the user cannot silently restore the old signing credential.
ALTER TABLE roof_ops.control_operator_key_event
  DROP CONSTRAINT control_operator_key_event_action_valid;
ALTER TABLE roof_ops.control_operator_key_event
  ADD CONSTRAINT control_operator_key_event_action_valid
  CHECK(action IN('enroll','revoke','rotate','recover','identity_disable'));

-- Reconcile any already-disabled memberships before installing the trigger.
WITH revoked AS (
  UPDATE roof_ops.control_operator_key k
  SET status='revoked',
      revoked_by='roofus-membership-lifecycle',
      revoked_at=clock_timestamp(),
      revoke_reason='The linked RoofUs identity membership was disabled; the key requires independent recovery approval.'
  FROM roof_ops.identity_member m
  WHERE k.identity_member_id=m.id
    AND m.disabled_at IS NOT NULL
    AND k.status='active'
  RETURNING k.operator_id,k.fingerprint,k.identity_member_id
)
INSERT INTO roof_ops.control_operator_key_event
  (id,operator_id,action,actor,fingerprint,reason,identity_member_id,actor_identity_member_id)
SELECT gen_random_uuid(),operator_id,'identity_disable','roofus-membership-lifecycle',fingerprint,
  'The linked RoofUs identity membership was disabled; the key requires independent recovery approval.',
  identity_member_id,NULL
FROM revoked;

CREATE FUNCTION roof_ops.revoke_control_operator_on_identity_disable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,roof_ops
AS $$
DECLARE
  revoked_key record;
BEGIN
  IF OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL THEN
    UPDATE roof_ops.control_operator_key
    SET status='revoked',
        revoked_by='roofus-membership-lifecycle',
        revoked_at=clock_timestamp(),
        revoke_reason='The linked RoofUs identity membership was disabled; the key requires independent recovery approval.'
    WHERE identity_member_id=NEW.id AND status='active'
    RETURNING operator_id,fingerprint,identity_member_id INTO revoked_key;

    IF FOUND THEN
      INSERT INTO roof_ops.control_operator_key_event
        (id,operator_id,action,actor,fingerprint,reason,identity_member_id,actor_identity_member_id)
      VALUES(gen_random_uuid(),revoked_key.operator_id,'identity_disable','roofus-membership-lifecycle',
        revoked_key.fingerprint,
        'The linked RoofUs identity membership was disabled; the key requires independent recovery approval.',
        revoked_key.identity_member_id,NULL);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION roof_ops.revoke_control_operator_on_identity_disable() FROM PUBLIC,roof_ops_runtime;

CREATE TRIGGER control_operator_revoke_on_identity_disable
  AFTER UPDATE OF disabled_at ON roof_ops.identity_member
  FOR EACH ROW
  WHEN (OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL)
  EXECUTE FUNCTION roof_ops.revoke_control_operator_on_identity_disable();

REVOKE ALL ON roof_ops.control_operator_key,roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;
