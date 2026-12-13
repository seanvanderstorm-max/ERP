ALTER TABLE roof_ops.identity_member
  ADD COLUMN membership_revision bigint NOT NULL DEFAULT 1 CHECK(membership_revision>0);

CREATE FUNCTION roof_ops.track_identity_membership_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('roofus:identity-membership:'||OLD.id::text,0));
  IF NEW.membership_revision IS DISTINCT FROM OLD.membership_revision THEN
    RAISE EXCEPTION 'identity membership revision is system managed' USING ERRCODE='42501';
  END IF;
  IF ROW(NEW.issuer,NEW.provider_subject,NEW.tenant_id,NEW.entity_id,NEW.branch_ids,NEW.grants,NEW.disabled_at)
     IS DISTINCT FROM
     ROW(OLD.issuer,OLD.provider_subject,OLD.tenant_id,OLD.entity_id,OLD.branch_ids,OLD.grants,OLD.disabled_at) THEN
    NEW.membership_revision:=OLD.membership_revision+1;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION roof_ops.track_identity_membership_revision() FROM PUBLIC,roof_ops_runtime;
CREATE TRIGGER identity_membership_revision
  BEFORE UPDATE ON roof_ops.identity_member
  FOR EACH ROW EXECUTE FUNCTION roof_ops.track_identity_membership_revision();
