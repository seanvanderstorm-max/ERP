-- Phase 6C: supplier balance reconciliation and private statement preparation.
-- Reviewed, frozen read-only views over the retained AP shadow and supplier payment shadow journals.
-- No journal table: statements post nothing. QuickBooks remains authoritative.
CREATE TABLE roof_ops.vendor_statement_record (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('reconciliation','statement')),state text NOT NULL CHECK(state IN('draft','in_review','accepted','voided')),data jsonb NOT NULL,packet jsonb NOT NULL,
 prepared_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '',effective_revision integer,revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,entity_id,id),CHECK(effective_revision IS NULL OR(effective_revision>0 AND effective_revision<=revision)),CHECK(state<>'voided' OR effective_revision IS NULL),CHECK(state<>'accepted' OR(effective_revision IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.vendor_statement_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,number integer NOT NULL,action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.vendor_statement_record(tenant_id,entity_id,id),CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.vendor_statement_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,record_id uuid NOT NULL,response jsonb NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.vendor_statement_record(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['vendor_statement_record','vendor_statement_version','vendor_statement_command'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.vendor_statement_record,roof_ops.vendor_statement_version,roof_ops.vendor_statement_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.vendor_statement_record,roof_ops.vendor_statement_version,roof_ops.vendor_statement_command TO roof_ops_runtime;
GRANT UPDATE(state,data,packet,prepared_by,reviewed_by,review_notes,effective_revision,revision,updated_at) ON roof_ops.vendor_statement_record TO roof_ops_runtime;
CREATE INDEX vendor_statement_record_vendor ON roof_ops.vendor_statement_record(tenant_id,entity_id,(data->>'vendorId'),(data->>'cutoff'));
