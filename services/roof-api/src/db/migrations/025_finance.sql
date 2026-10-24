CREATE TABLE roof_ops.finance_record (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('profile','chart','period','readiness')),state text NOT NULL CHECK(state IN('draft','in_review','accepted','voided')),data jsonb NOT NULL,packet jsonb NOT NULL,
 prepared_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '',effective_revision integer,revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,entity_id,id),CHECK(effective_revision IS NULL OR(effective_revision>0 AND effective_revision<=revision)),CHECK(state<>'voided' OR effective_revision IS NULL),CHECK(state<>'accepted' OR(effective_revision IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(btrim(review_notes))>0))
);
CREATE TABLE roof_ops.finance_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,record_id uuid NOT NULL,number integer NOT NULL,action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,record_id,number),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.finance_record(tenant_id,entity_id,id),CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=record_id)
);
CREATE TABLE roof_ops.finance_command (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,record_id uuid NOT NULL,response jsonb NOT NULL,PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,record_id) REFERENCES roof_ops.finance_record(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['finance_record','finance_version','finance_command'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.finance_record,roof_ops.finance_version,roof_ops.finance_command FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.finance_record,roof_ops.finance_version,roof_ops.finance_command TO roof_ops_runtime;
GRANT UPDATE(state,data,packet,prepared_by,reviewed_by,review_notes,effective_revision,revision,updated_at) ON roof_ops.finance_record TO roof_ops_runtime;
CREATE UNIQUE INDEX finance_profile_identity ON roof_ops.finance_record(tenant_id,entity_id,kind) WHERE kind='profile' AND state<>'voided';
CREATE UNIQUE INDEX finance_chart_identity ON roof_ops.finance_record(tenant_id,entity_id,(data->>'profileId')) WHERE kind='chart' AND state<>'voided';
CREATE UNIQUE INDEX finance_period_identity ON roof_ops.finance_record(tenant_id,entity_id,(data->>'profileId'),(data->>'startsOn')) WHERE kind='period' AND state<>'voided';
CREATE UNIQUE INDEX finance_readiness_identity ON roof_ops.finance_record(tenant_id,entity_id,(data->>'packageId')) WHERE kind='readiness' AND state<>'voided';
