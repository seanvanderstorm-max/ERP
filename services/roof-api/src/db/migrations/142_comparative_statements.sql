CREATE TABLE roof_ops.comparative_statement_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, workbook_id uuid NOT NULL, id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, action text NOT NULL,
  previous_revision integer, previous_sha256 text, event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[0-9a-f]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), command jsonb NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,workbook_id,revision),
  UNIQUE(tenant_id,entity_id,workbook_id,revision,event_sha256), UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,actor) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,workbook_id,previous_revision,previous_sha256) REFERENCES roof_ops.comparative_statement_event(tenant_id,entity_id,workbook_id,revision,event_sha256),
  CHECK ((revision=1 AND workbook_id=id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK (event->>'id'=id::text AND event->>'workbookId'=workbook_id::text AND event->>'actor'=actor::text AND event->>'action'=action AND (event->>'revision')::integer=revision)
);
CREATE INDEX comparative_statement_heads ON roof_ops.comparative_statement_event(tenant_id,entity_id,workbook_id,revision DESC);
ALTER TABLE roof_ops.comparative_statement_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.comparative_statement_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.comparative_statement_event USING
 (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
 WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.comparative_statement_event FROM PUBLIC, roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.comparative_statement_event TO roof_ops_runtime;

-- PO identities are separate from immutable purchase versions and supplier receipts.
CREATE TABLE roof_ops.purchase_order_number (
    tenant_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    purchase_id uuid NOT NULL,
    number bigint NOT NULL CHECK (number > 0),
    PRIMARY KEY (tenant_id, entity_id, purchase_id),
    UNIQUE (tenant_id, entity_id, number),
    FOREIGN KEY (tenant_id, entity_id, purchase_id)
        REFERENCES roof_ops.purchase_record (tenant_id, entity_id, id) ON DELETE CASCADE
);

-- The transaction holds an exclusive table lock through trigger installation.
-- The owner sees historical orders in each company only during this statement.
ALTER TABLE roof_ops.purchase_record NO FORCE ROW LEVEL SECURITY;
INSERT INTO roof_ops.purchase_order_number (tenant_id, entity_id, purchase_id, number)
SELECT tenant_id, entity_id, id,
       row_number() OVER (PARTITION BY tenant_id, entity_id ORDER BY created_at, id)
FROM roof_ops.purchase_record
WHERE kind = 'order';
ALTER TABLE roof_ops.purchase_record FORCE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.purchase_order_number ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.purchase_order_number FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.purchase_order_number USING (
    tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid
    AND entity_id = nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.purchase_order_number FROM PUBLIC, roof_ops_runtime;
GRANT SELECT ON roof_ops.purchase_order_number TO roof_ops_runtime;

CREATE FUNCTION roof_ops.assign_purchase_order_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $fn$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(
        'roof_ops.purchase_order_number/' || NEW.tenant_id::text || '/' || NEW.entity_id::text, 0));
    INSERT INTO roof_ops.purchase_order_number (tenant_id, entity_id, purchase_id, number)
    SELECT NEW.tenant_id, NEW.entity_id, NEW.id, coalesce(max(number), 0) + 1
    FROM roof_ops.purchase_order_number
    WHERE tenant_id = NEW.tenant_id AND entity_id = NEW.entity_id;
    RETURN NEW;
END
$fn$;
CREATE TRIGGER assign_purchase_order_number AFTER INSERT ON roof_ops.purchase_record
FOR EACH ROW WHEN (NEW.kind = 'order') EXECUTE FUNCTION roof_ops.assign_purchase_order_number();
REVOKE ALL ON FUNCTION roof_ops.assign_purchase_order_number() FROM PUBLIC, roof_ops_runtime;
