ALTER TABLE roof_ops.delivery ADD CONSTRAINT contract_delivery_lineage UNIQUE(tenant_id,entity_id,id,proposal_id,branch_id);
ALTER TABLE roof_ops.delivery_version ADD CONSTRAINT contract_delivery_version UNIQUE(tenant_id,entity_id,delivery_id,number,id);
ALTER TABLE roof_ops.proposal ADD CONSTRAINT contract_proposal_lineage UNIQUE(tenant_id,entity_id,id,estimate_id,lead_id,branch_id,customer_id,property_id);
ALTER TABLE roof_ops.job ADD CONSTRAINT contract_job_lineage UNIQUE(tenant_id,entity_id,id,branch_id,customer_id,property_id);
CREATE TABLE roof_ops.contract (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,
 delivery_id uuid NOT NULL,source_version_id uuid NOT NULL,source_revision integer NOT NULL CHECK(source_revision>0),source_sha256 text NOT NULL,source_snapshot jsonb NOT NULL,
 proposal_id uuid NOT NULL,proposal_revision integer NOT NULL,estimate_id uuid NOT NULL,estimate_revision integer NOT NULL,
 lead_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,property_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),mode text NOT NULL CHECK(mode='synthetic'),legal_accepted boolean NOT NULL CHECK(legal_accepted=false),
 state text NOT NULL CHECK(state IN('recorded','accepted','converted','voided')),
 handoff jsonb NOT NULL,handoff_sha256 text NOT NULL,created_by text NOT NULL,accepted_by text,acceptance_notes text NOT NULL DEFAULT '',job_id uuid,
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,delivery_id),UNIQUE(tenant_id,entity_id,proposal_id,proposal_revision),
 FOREIGN KEY(tenant_id,entity_id,delivery_id,proposal_id,branch_id) REFERENCES roof_ops.delivery(tenant_id,entity_id,id,proposal_id,branch_id),
 FOREIGN KEY(tenant_id,entity_id,delivery_id,source_revision,source_version_id) REFERENCES roof_ops.delivery_version(tenant_id,entity_id,delivery_id,number,id),
 FOREIGN KEY(tenant_id,entity_id,proposal_id,estimate_id,lead_id,branch_id,customer_id,property_id) REFERENCES roof_ops.proposal(tenant_id,entity_id,id,estimate_id,lead_id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,job_id,branch_id,customer_id,property_id) REFERENCES roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id),
 CHECK((state='converted')=(job_id IS NOT NULL)),
 CHECK(state NOT IN('accepted','converted') OR(accepted_by IS NOT NULL AND accepted_by<>created_by AND length(btrim(acceptance_notes))>0))
);
CREATE UNIQUE INDEX contract_one_active_lead ON roof_ops.contract(tenant_id,entity_id,lead_id) WHERE state<>'voided';
CREATE TABLE roof_ops.contract_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,contract_id uuid NOT NULL,number integer NOT NULL CHECK(number>0),
 action text NOT NULL CHECK(action IN('record','accept','convert','void')),reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,contract_id,number),FOREIGN KEY(tenant_id,entity_id,contract_id) REFERENCES roof_ops.contract(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=contract_id)
);
CREATE TABLE roof_ops.contract_conversion (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,contract_id uuid NOT NULL,contract_revision integer NOT NULL,
 job_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,property_id uuid NOT NULL,
 method text NOT NULL CHECK(method IN('create','link')),reason text NOT NULL,actor text NOT NULL,audit_event_id uuid,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,contract_id),UNIQUE(tenant_id,entity_id,job_id),
 FOREIGN KEY(tenant_id,entity_id,contract_id,contract_revision) REFERENCES roof_ops.contract_version(tenant_id,entity_id,contract_id,number),
 FOREIGN KEY(tenant_id,entity_id,job_id,branch_id,customer_id,property_id) REFERENCES roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,audit_event_id) REFERENCES roof_ops.audit_event(tenant_id,entity_id,id),
 CHECK((method='create')=(audit_event_id IS NOT NULL))
);
CREATE TABLE roof_ops.contract_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,contract_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,contract_id) REFERENCES roof_ops.contract(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['contract','contract_version','contract_conversion','contract_receipt'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.contract,roof_ops.contract_version,roof_ops.contract_conversion,roof_ops.contract_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.contract,roof_ops.contract_version,roof_ops.contract_conversion,roof_ops.contract_receipt TO roof_ops_runtime;
GRANT UPDATE(state,accepted_by,acceptance_notes,job_id,revision,updated_at) ON roof_ops.contract TO roof_ops_runtime;
CREATE INDEX contract_branch ON roof_ops.contract(tenant_id,entity_id,branch_id,id);
