-- Rebinding an identity row changes which human or tenant the linked key represents.
ALTER TABLE roof_ops.control_operator_key_event
  DROP CONSTRAINT control_operator_key_event_action_valid;
ALTER TABLE roof_ops.control_operator_key_event
  ADD CONSTRAINT control_operator_key_event_action_valid
  CHECK(action IN('enroll','revoke','rotate','recover','identity_disable','identity_change'));

CREATE FUNCTION roof_ops.revoke_control_operator_on_identity_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=pg_catalog,roof_ops
AS $$
DECLARE
  linked_key record;
  change_reason constant text := 'The linked RoofUs identity binding changed; the key requires independent recovery approval.';
BEGIN
  IF OLD.issuer IS DISTINCT FROM NEW.issuer
    OR OLD.provider_subject IS DISTINCT FROM NEW.provider_subject
    OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
    OR OLD.entity_id IS DISTINCT FROM NEW.entity_id THEN
    SELECT operator_id,fingerprint,status INTO linked_key
      FROM roof_ops.control_operator_key
      WHERE identity_member_id=NEW.id
      FOR UPDATE;

    IF FOUND THEN
      IF linked_key.status='active' THEN
        UPDATE roof_ops.control_operator_key
        SET status='revoked',revoked_by='roofus-membership-lifecycle',revoked_at=clock_timestamp(),revoke_reason=change_reason
        WHERE operator_id=linked_key.operator_id AND status='active';
      END IF;

      INSERT INTO roof_ops.control_operator_key_event
        (id,operator_id,action,actor,fingerprint,reason,identity_member_id,actor_identity_member_id)
      VALUES(gen_random_uuid(),linked_key.operator_id,'identity_change','roofus-membership-lifecycle',linked_key.fingerprint,
        change_reason,NEW.id,NULL);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION roof_ops.revoke_control_operator_on_identity_reassignment() FROM PUBLIC,roof_ops_runtime;

CREATE TRIGGER control_operator_revoke_on_identity_reassignment
  AFTER UPDATE OF issuer,provider_subject,tenant_id,entity_id ON roof_ops.identity_member
  FOR EACH ROW
  WHEN (OLD.issuer IS DISTINCT FROM NEW.issuer
    OR OLD.provider_subject IS DISTINCT FROM NEW.provider_subject
    OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
    OR OLD.entity_id IS DISTINCT FROM NEW.entity_id)
  EXECUTE FUNCTION roof_ops.revoke_control_operator_on_identity_reassignment();

REVOKE ALL ON roof_ops.control_operator_key,roof_ops.control_operator_key_event FROM PUBLIC,roof_ops_runtime;
