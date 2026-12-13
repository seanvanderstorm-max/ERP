CREATE TABLE roof_ops.tenant_activation_readiness_event (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES roof_ops.tenant(id),
  event_type text NOT NULL CHECK(event_type IN('prepared','approved')),
  prepared_by text NOT NULL CHECK(length(btrim(prepared_by)) BETWEEN 1 AND 200),
  actor text NOT NULL CHECK(length(btrim(actor)) BETWEEN 1 AND 200),
  checklist jsonb NOT NULL CHECK(
    jsonb_typeof(checklist)='object' AND
    checklist - ARRAY['tenant_identity_verified','legal_entity_reviewed','initial_branches_reviewed',
      'owner_access_reviewed','authentication_recovery_reviewed','financial_effects_reviewed']::text[] = '{}'::jsonb AND
    checklist ?& ARRAY['tenant_identity_verified','legal_entity_reviewed','initial_branches_reviewed',
      'owner_access_reviewed','authentication_recovery_reviewed','financial_effects_reviewed']::text[] AND
    jsonb_typeof(checklist->'tenant_identity_verified')='boolean' AND
    jsonb_typeof(checklist->'legal_entity_reviewed')='boolean' AND
    jsonb_typeof(checklist->'initial_branches_reviewed')='boolean' AND
    jsonb_typeof(checklist->'owner_access_reviewed')='boolean' AND
    jsonb_typeof(checklist->'authentication_recovery_reviewed')='boolean' AND
    jsonb_typeof(checklist->'financial_effects_reviewed')='boolean'
  ),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(event_type<>'approved' OR actor<>prepared_by)
);
CREATE UNIQUE INDEX tenant_activation_readiness_one_prepare
  ON roof_ops.tenant_activation_readiness_event(tenant_id,review_id) WHERE event_type='prepared';
CREATE UNIQUE INDEX tenant_activation_readiness_one_approval
  ON roof_ops.tenant_activation_readiness_event(tenant_id,review_id) WHERE event_type='approved';
ALTER TABLE roof_ops.tenant_activation_readiness_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_activation_readiness_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_activation_readiness_event
  USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON roof_ops.tenant_activation_readiness_event FROM PUBLIC;
GRANT SELECT ON roof_ops.tenant_activation_readiness_event TO roof_ops_runtime;

CREATE FUNCTION roof_ops.reject_tenant_activation_readiness_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tenant activation readiness events are immutable' USING ERRCODE='55000';
END;
$$;
REVOKE ALL ON FUNCTION roof_ops.reject_tenant_activation_readiness_mutation() FROM PUBLIC;
CREATE TRIGGER tenant_activation_readiness_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.tenant_activation_readiness_event
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_tenant_activation_readiness_mutation();

ALTER TABLE roof_ops.tenant_lifecycle_event
  ADD COLUMN activation_approval_event_id uuid REFERENCES roof_ops.tenant_activation_readiness_event(id);
