-- Phase 6D: controlled bank intake and independently reviewed reconciliation preparation.
-- Imports and matching are evidence only; no bank calls, clearance, journals or book posting.
CREATE TABLE roof_ops.bank_preparation_record (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('policy','import','reconciliation')),
 state text NOT NULL CHECK(state IN('draft','in_review','accepted','voided')),
 data jsonb NOT NULL,packet jsonb NOT NULL,prepared_by text NOT NULL,
 reviewed_by text,review_notes text NOT NULL DEFAULT '',effective_revision integer,
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 CHECK(effective_revision IS NULL OR(effective_revision>0 AND effective_revision<=revision)),
 CHECK(state<>'voided' OR effective_revision IS NULL),
 CHECK(state<>'accepted' OR(effective_revision IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.bank_preparation_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,
 number integer NOT NULL CHECK(number>0),action text NOT NULL CHECK(action IN('create','update','submit','accept','reject','revise','void')),
 reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL CHECK(snapshot_sha256~'^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.bank_preparation_record(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.bank_preparation_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,
 request_hash text NOT NULL CHECK(request_hash~'^[a-f0-9]{64}$'),record_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),
 FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.bank_preparation_record(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['bank_preparation_record','bank_preparation_version','bank_preparation_command'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.bank_preparation_record,roof_ops.bank_preparation_version,roof_ops.bank_preparation_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.bank_preparation_record,roof_ops.bank_preparation_version,roof_ops.bank_preparation_command TO roof_ops_runtime;
GRANT UPDATE(state,data,packet,prepared_by,reviewed_by,review_notes,effective_revision,revision,updated_at) ON roof_ops.bank_preparation_record TO roof_ops_runtime;
CREATE INDEX bank_preparation_kind_state ON roof_ops.bank_preparation_record(tenant_id,entity_id,kind,state);
CREATE INDEX bank_preparation_import_policy ON roof_ops.bank_preparation_record(tenant_id,entity_id,(data->>'policyId'),(data->>'startsOn'),(data->>'endsOn')) WHERE kind='import';
CREATE INDEX bank_preparation_reconciliation_import ON roof_ops.bank_preparation_record(tenant_id,entity_id,(data->>'importId')) WHERE kind='reconciliation';
