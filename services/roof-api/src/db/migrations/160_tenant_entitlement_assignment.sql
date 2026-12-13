CREATE TABLE roof_ops.tenant_feature_entitlement_change_request (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES roof_ops.tenant(id),
  feature_code text NOT NULL CHECK(feature_code IN (
    'core.roofing','core.accounting','claims.supplements','commercial.progress_billing',
    'operations.inventory','service.lifecycle','ai.takeoff','integrations.api',
    'tenant.export','tenant.audit'
  )),
  state text NOT NULL CHECK(state IN('enabled','disabled')),
  expected_revision integer NOT NULL CHECK(expected_revision BETWEEN 0 AND 2147483646),
  effective_at timestamptz NOT NULL,
  expires_at timestamptz,
  prepared_by text NOT NULL CHECK(length(btrim(prepared_by)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  payload_hash text NOT NULL CHECK(payload_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,feature_code,id),
  CHECK(expires_at IS NULL OR expires_at>effective_at)
);
CREATE INDEX tenant_feature_entitlement_request_order
  ON roof_ops.tenant_feature_entitlement_change_request(tenant_id,feature_code,created_at,id);

CREATE TABLE roof_ops.tenant_feature_entitlement_pending (
  tenant_id uuid NOT NULL,
  feature_code text NOT NULL,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,feature_code),
  UNIQUE(tenant_id,request_id),
  FOREIGN KEY(tenant_id,feature_code,request_id)
    REFERENCES roof_ops.tenant_feature_entitlement_change_request(tenant_id,feature_code,id)
);

CREATE TABLE roof_ops.tenant_feature_entitlement_change_event (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  feature_code text NOT NULL,
  request_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN('prepared','approved','rejected')),
  actor text NOT NULL CHECK(length(btrim(actor)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  revision integer CHECK(revision IS NULL OR revision>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,request_id,event_type),
  FOREIGN KEY(tenant_id,feature_code,request_id)
    REFERENCES roof_ops.tenant_feature_entitlement_change_request(tenant_id,feature_code,id),
  CHECK((event_type='approved' AND revision IS NOT NULL) OR
        (event_type IN('prepared','rejected') AND revision IS NULL))
);
CREATE UNIQUE INDEX tenant_feature_entitlement_change_revision
  ON roof_ops.tenant_feature_entitlement_change_event(tenant_id,feature_code,revision)
  WHERE revision IS NOT NULL;
CREATE INDEX tenant_feature_entitlement_change_history
  ON roof_ops.tenant_feature_entitlement_change_event(tenant_id,feature_code,created_at,id);

DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'tenant_feature_entitlement_change_request',
    'tenant_feature_entitlement_pending',
    'tenant_feature_entitlement_change_event'
  ] LOOP
    EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
    EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',tab);
  END LOOP;
END $$;

REVOKE ALL ON roof_ops.tenant_feature_entitlement_change_request,
  roof_ops.tenant_feature_entitlement_pending,
  roof_ops.tenant_feature_entitlement_change_event FROM PUBLIC,roof_ops_runtime;

CREATE FUNCTION roof_ops.reject_tenant_feature_entitlement_change_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'tenant feature entitlement change records are immutable';
END;
$$;
CREATE TRIGGER tenant_feature_entitlement_change_request_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.tenant_feature_entitlement_change_request
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_tenant_feature_entitlement_change_mutation();
CREATE TRIGGER tenant_feature_entitlement_change_event_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.tenant_feature_entitlement_change_event
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_tenant_feature_entitlement_change_mutation();
