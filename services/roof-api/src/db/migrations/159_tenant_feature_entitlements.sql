CREATE TABLE roof_ops.tenant_feature_entitlement (
  tenant_id uuid NOT NULL REFERENCES roof_ops.tenant(id),
  feature_code text NOT NULL CHECK(feature_code IN (
    'core.roofing','core.accounting','claims.supplements','commercial.progress_billing',
    'operations.inventory','service.lifecycle','ai.takeoff','integrations.api',
    'tenant.export','tenant.audit'
  )),
  state text NOT NULL CHECK(state IN('enabled','disabled')),
  revision integer NOT NULL CHECK(revision>0),
  effective_at timestamptz NOT NULL,
  expires_at timestamptz,
  operator_id text NOT NULL CHECK(length(btrim(operator_id)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  request_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,feature_code),
  UNIQUE(tenant_id,request_id),
  CHECK(expires_at IS NULL OR expires_at>effective_at)
);
ALTER TABLE roof_ops.tenant_feature_entitlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_feature_entitlement FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_feature_entitlement
  USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON roof_ops.tenant_feature_entitlement FROM PUBLIC;
GRANT SELECT ON roof_ops.tenant_feature_entitlement TO roof_ops_runtime;

CREATE TABLE roof_ops.tenant_feature_entitlement_event (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  feature_code text NOT NULL,
  revision integer NOT NULL CHECK(revision>0),
  state text NOT NULL CHECK(state IN('enabled','disabled')),
  effective_at timestamptz NOT NULL,
  expires_at timestamptz,
  operator_id text NOT NULL CHECK(length(btrim(operator_id)) BETWEEN 1 AND 200),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(tenant_id,feature_code,revision),
  UNIQUE(tenant_id,request_id),
  FOREIGN KEY(tenant_id,feature_code) REFERENCES roof_ops.tenant_feature_entitlement(tenant_id,feature_code),
  CHECK(expires_at IS NULL OR expires_at>effective_at)
);
CREATE INDEX tenant_feature_entitlement_event_order
  ON roof_ops.tenant_feature_entitlement_event(tenant_id,feature_code,revision);
ALTER TABLE roof_ops.tenant_feature_entitlement_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant_feature_entitlement_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant_feature_entitlement_event
  USING(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK(tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON roof_ops.tenant_feature_entitlement_event FROM PUBLIC,roof_ops_runtime;

CREATE FUNCTION roof_ops.reject_tenant_feature_entitlement_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'tenant feature entitlement events are immutable';
END;
$$;
CREATE TRIGGER tenant_feature_entitlement_event_immutable
  BEFORE UPDATE OR DELETE ON roof_ops.tenant_feature_entitlement_event
  FOR EACH ROW EXECUTE FUNCTION roof_ops.reject_tenant_feature_entitlement_event_mutation();
