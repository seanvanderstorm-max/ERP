-- Proposed PostgreSQL foundation. Not deployed or executed against PostgreSQL in this delivery.
-- Runtime must use a NONOWNER, NOBYPASSRLS role, transaction-local verified app.tenant_id
-- and app.entity_id settings, and command APIs. This is not the complete domain schema.
BEGIN;
CREATE SCHEMA IF NOT EXISTS roof;
REVOKE ALL ON SCHEMA roof FROM PUBLIC;

CREATE TABLE roof.tenant (
  id uuid PRIMARY KEY, slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE roof.legal_entity (
  tenant_id uuid NOT NULL REFERENCES roof.tenant(id), id uuid NOT NULL,
  code text NOT NULL, name text NOT NULL, functional_currency char(3) NOT NULL DEFAULT 'USD',
  PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,code)
);
CREATE TABLE roof.branch (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  code text NOT NULL, name text NOT NULL, disabled_at timestamptz,
  PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,code),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
CREATE TABLE roof.job (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  branch_id uuid NOT NULL, number text NOT NULL, name text NOT NULL,
  status text NOT NULL CHECK (status IN ('contracted','production','completed','closed')),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,number),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof.branch(tenant_id,entity_id,id)
);
CREATE TABLE roof.account (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  code text NOT NULL, name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('asset','liability','equity','revenue','expense')),
  control_kind text, disabled_at timestamptz,
  PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,code),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
CREATE TABLE roof.accounting_period (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL CHECK (ends_on >= starts_on),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open','soft-closed','hard-closed')),
  revision bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,starts_on),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
-- A migration gate must add an exclusion constraint on dateranges once btree_gist is available.
-- The command service must reject overlapping periods; this starter does not silently assume one.
CREATE TABLE roof.source_document (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  kind text NOT NULL, external_reference text, revision bigint NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('draft','submitted','approved','posted')),
  document_date date NOT NULL, accounting_date date NOT NULL, due_date date,
  service_from date, service_to date, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_payload_sha256 char(64), payload jsonb NOT NULL,
  PRIMARY KEY (tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id),
  CHECK (service_to IS NULL OR service_from IS NULL OR service_to >= service_from)
);
CREATE TABLE roof.journal_entry (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  source_id uuid NOT NULL, source_revision bigint NOT NULL,
  period_id uuid NOT NULL, accounting_date date NOT NULL,
  rule_code text NOT NULL, policy_version text NOT NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','posted')),
  actor_id text NOT NULL, posted_at timestamptz, reversal_of uuid,
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,source_id,source_revision,rule_code),
  FOREIGN KEY (tenant_id,entity_id,source_id) REFERENCES roof.source_document(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,period_id) REFERENCES roof.accounting_period(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,reversal_of) REFERENCES roof.journal_entry(tenant_id,entity_id,id),
  CHECK ((state='posted') = (posted_at IS NOT NULL)), CHECK (reversal_of IS DISTINCT FROM id)
);
CREATE TABLE roof.journal_line (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, entry_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no > 0), account_id uuid NOT NULL, job_id uuid,
  cost_code text, cost_type text,
  functional_currency char(3) NOT NULL,
  debit numeric(24,6) NOT NULL DEFAULT 0, credit numeric(24,6) NOT NULL DEFAULT 0,
  transaction_currency char(3) NOT NULL, transaction_amount numeric(24,6) NOT NULL,
  exchange_rate numeric(24,12) NOT NULL CHECK (exchange_rate > 0), rate_source text NOT NULL, rate_date date NOT NULL,
  PRIMARY KEY (tenant_id,entity_id,entry_id,line_no),
  FOREIGN KEY (tenant_id,entity_id,entry_id) REFERENCES roof.journal_entry(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,account_id) REFERENCES roof.account(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,job_id) REFERENCES roof.job(tenant_id,entity_id,id),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)),
  CHECK (transaction_amount <> 0)
);
CREATE TABLE roof.command_receipt (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, idempotency_key text NOT NULL,
  request_sha256 char(64) NOT NULL, response jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,entity_id,idempotency_key),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
CREATE TABLE roof.audit_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  actor_id text NOT NULL, authority jsonb NOT NULL, event_type text NOT NULL,
  aggregate_id uuid, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload jsonb NOT NULL, previous_hash char(64), event_hash char(64) NOT NULL,
  PRIMARY KEY (tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
CREATE TABLE roof.outbox_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  aggregate_id uuid NOT NULL, aggregate_revision bigint NOT NULL,
  event_type text NOT NULL, payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id) REFERENCES roof.legal_entity(tenant_id,id)
);
-- Delivery leases/attempts are a separate mutable operational table; event payload is immutable.

CREATE FUNCTION roof.deny_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON roof.audit_event
FOR EACH ROW EXECUTE FUNCTION roof.deny_mutation();
CREATE TRIGGER outbox_immutable BEFORE UPDATE OR DELETE ON roof.outbox_event
FOR EACH ROW EXECUTE FUNCTION roof.deny_mutation();
CREATE TRIGGER command_receipt_immutable BEFORE UPDATE OR DELETE ON roof.command_receipt
FOR EACH ROW EXECUTE FUNCTION roof.deny_mutation();

CREATE FUNCTION roof.protect_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state='posted' THEN RAISE EXCEPTION 'POSTED_SOURCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER source_immutable BEFORE UPDATE OR DELETE ON roof.source_document
FOR EACH ROW EXECUTE FUNCTION roof.protect_source();

CREATE FUNCTION roof.protect_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_state text;
BEGIN
  -- Serialize line edits against posting the parent. Prevent moving an old line to another entry.
  IF TG_OP='UPDATE' AND (OLD.tenant_id,OLD.entity_id,OLD.entry_id) IS DISTINCT FROM (NEW.tenant_id,NEW.entity_id,NEW.entry_id)
    THEN RAISE EXCEPTION 'LINE_PARENT_IMMUTABLE' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN
    SELECT state INTO parent_state FROM roof.journal_entry
      WHERE tenant_id=OLD.tenant_id AND entity_id=OLD.entity_id AND id=OLD.entry_id FOR UPDATE;
  ELSE
    SELECT state INTO parent_state FROM roof.journal_entry
      WHERE tenant_id=NEW.tenant_id AND entity_id=NEW.entity_id AND id=NEW.entry_id FOR UPDATE;
  END IF;
  IF parent_state='posted' THEN RAISE EXCEPTION 'POSTED_LINE_IMMUTABLE' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER line_guard BEFORE INSERT OR UPDATE OR DELETE ON roof.journal_line
FOR EACH ROW EXECUTE FUNCTION roof.protect_line();

CREATE FUNCTION roof.validate_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p roof.accounting_period%ROWTYPE; total numeric; count_lines bigint; entity_currency char(3);
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.state='posted' THEN RAISE EXCEPTION 'POSTED_ENTRY_IMMUTABLE' USING ERRCODE='23514'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='posted' THEN RAISE EXCEPTION 'POSTED_ENTRY_IMMUTABLE' USING ERRCODE='23514'; END IF;
  IF NEW.state='posted' THEN
    SELECT * INTO STRICT p FROM roof.accounting_period
      WHERE tenant_id=NEW.tenant_id AND entity_id=NEW.entity_id AND id=NEW.period_id FOR UPDATE;
    IF p.state <> 'open' THEN RAISE EXCEPTION 'PERIOD_CLOSED' USING ERRCODE='23514'; END IF;
    IF NEW.accounting_date NOT BETWEEN p.starts_on AND p.ends_on THEN RAISE EXCEPTION 'DATE_OUTSIDE_PERIOD' USING ERRCODE='23514'; END IF;
    SELECT sum(debit-credit),count(*) INTO total,count_lines FROM roof.journal_line
      WHERE tenant_id=NEW.tenant_id AND entity_id=NEW.entity_id AND entry_id=NEW.id;
    IF count_lines<2 OR total IS DISTINCT FROM 0::numeric THEN RAISE EXCEPTION 'UNBALANCED' USING ERRCODE='23514'; END IF;
    SELECT functional_currency INTO STRICT entity_currency FROM roof.legal_entity
      WHERE tenant_id=NEW.tenant_id AND id=NEW.entity_id;
    IF EXISTS (SELECT 1 FROM roof.journal_line WHERE tenant_id=NEW.tenant_id AND entity_id=NEW.entity_id AND entry_id=NEW.id
      AND (functional_currency<>entity_currency OR (functional_currency='USD' AND (debit<>round(debit,2) OR credit<>round(credit,2)))))
      THEN RAISE EXCEPTION 'FUNCTIONAL_CURRENCY_OR_PRECISION' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER journal_guard BEFORE INSERT OR UPDATE OR DELETE ON roof.journal_entry
FOR EACH ROW EXECUTE FUNCTION roof.validate_entry();

-- Fail-closed policies: absent transaction-local context matches no rows.
ALTER TABLE roof.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof.tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON roof.tenant USING (id = nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (id = nullif(current_setting('app.tenant_id',true),'')::uuid);
ALTER TABLE roof.legal_entity ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof.legal_entity FORCE ROW LEVEL SECURITY;
CREATE POLICY entity_scope ON roof.legal_entity USING (
  tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid AND id = nullif(current_setting('app.entity_id',true),'')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'')::uuid AND id = nullif(current_setting('app.entity_id',true),'')::uuid);
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['branch','job','account','accounting_period','source_document','journal_entry','journal_line','command_receipt','audit_event','outbox_event'] LOOP
    EXECUTE format('ALTER TABLE roof.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('ALTER TABLE roof.%I FORCE ROW LEVEL SECURITY',table_name);
    EXECUTE format('CREATE POLICY scope ON roof.%I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id = nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id = nullif(current_setting(''app.entity_id'',true),'''')::uuid)',table_name);
  END LOOP;
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA roof FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA roof FROM PUBLIC;
COMMIT;

-- Production gates before use: execute migration under PostgreSQL; grant minimal runtime rights;
-- implement IdP/grant derivation, source/subledger/outbox atomic command handlers, period transitions,
-- nonoverlapping periods, all currency precision rules, subledger control checks, field-level privacy,
-- audit hash serialization/external anchoring, and negative/concurrent/API/storage isolation tests.
