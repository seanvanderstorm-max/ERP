CREATE TABLE roof_ops.tenant (
  id uuid PRIMARY KEY, slug text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE roof_ops.legal_entity (
  tenant_id uuid NOT NULL REFERENCES roof_ops.tenant(id), id uuid NOT NULL, code text NOT NULL, name text NOT NULL,
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,code)
);
CREATE TABLE roof_ops.branch (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, code text NOT NULL, name text NOT NULL, disabled_at timestamptz,
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,code),
  FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.customer (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 200),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0), disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.property (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, customer_id uuid NOT NULL,
  address_line1 text NOT NULL CHECK(length(btrim(address_line1)) BETWEEN 1 AND 250),
  city text NOT NULL CHECK(length(btrim(city)) BETWEEN 1 AND 120), state_code text NOT NULL CHECK(state_code ~ '^[A-Z]{2}$'),
  postal_code text NOT NULL CHECK(length(btrim(postal_code)) BETWEEN 1 AND 20), revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,id,customer_id),
  FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.job (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL,
  number text NOT NULL CHECK(length(btrim(number)) BETWEEN 1 AND 64), name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
  state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','ready','archived')), revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,number),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,customer_id) REFERENCES roof_ops.customer(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,property_id,customer_id) REFERENCES roof_ops.property(tenant_id,entity_id,id,customer_id)
);
CREATE TABLE roof_ops.command_receipt (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, subject text NOT NULL, kind text NOT NULL, key text NOT NULL,
  request_hash text NOT NULL, response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,subject,kind,key), FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.audit_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, object_kind text NOT NULL, object_id uuid NOT NULL,
  action text NOT NULL, actor_id text NOT NULL, request_id text NOT NULL, before_revision integer, after_revision integer NOT NULL,
  command_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,entity_id,id), FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['legal_entity','branch','customer','property','job','command_receipt','audit_event'] LOOP
    EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
    IF tab='legal_entity' THEN
      EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND id = nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND id = nullif(current_setting(''app.entity_id'',true),'''')::uuid)', tab);
    ELSE
      EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id = nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id = nullif(current_setting(''app.entity_id'',true),'''')::uuid)', tab);
    END IF;
  END LOOP;
END $policies$;
ALTER TABLE roof_ops.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.tenant USING(id=nullif(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON ALL TABLES IN SCHEMA roof_ops FROM PUBLIC;
-- The role is explicitly provisioned for this development API before migration.
GRANT USAGE ON SCHEMA roof_ops TO roof_ops_runtime;
GRANT SELECT ON roof_ops.tenant, roof_ops.legal_entity, roof_ops.branch TO roof_ops_runtime;
GRANT SELECT,INSERT,UPDATE ON roof_ops.customer, roof_ops.property, roof_ops.job TO roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.command_receipt, roof_ops.audit_event TO roof_ops_runtime;
CREATE INDEX property_customer ON roof_ops.property(tenant_id,entity_id,customer_id);
CREATE INDEX job_branch ON roof_ops.job(tenant_id,entity_id,branch_id,id);
CREATE INDEX audit_object ON roof_ops.audit_event(tenant_id,entity_id,object_kind,object_id,created_at);
