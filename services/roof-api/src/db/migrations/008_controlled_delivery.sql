ALTER TABLE roof_ops.proposal ADD CONSTRAINT proposal_delivery_lineage UNIQUE(tenant_id,entity_id,id,branch_id);
ALTER TABLE roof_ops.proposal_version ADD CONSTRAINT proposal_delivery_version UNIQUE(tenant_id,entity_id,proposal_id,number,id);
CREATE TABLE roof_ops.delivery (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,proposal_id uuid NOT NULL,branch_id uuid NOT NULL,
 source_version_id uuid NOT NULL,source_revision integer NOT NULL CHECK(source_revision>0),source_sha256 text NOT NULL,source_snapshot jsonb NOT NULL,
 artifact_html text NOT NULL,artifact_sha256 text NOT NULL CHECK(artifact_sha256 ~ '^[a-f0-9]{64}$'),
 sender jsonb NOT NULL,recipient jsonb NOT NULL,expires_at timestamptz NOT NULL,
 mode text NOT NULL CHECK(mode='synthetic'),provider text NOT NULL CHECK(provider='synthetic-v1'),
 state text NOT NULL CHECK(state IN('prepared','authorized','sent','viewed','declined','expired','executed','withdrawn')),
 created_by text NOT NULL,authorized_by text,provider_reference text,provider_receipt jsonb,signature_evidence jsonb,access_revoked_at timestamptz,
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,proposal_id,branch_id) REFERENCES roof_ops.proposal(tenant_id,entity_id,id,branch_id),
 FOREIGN KEY(tenant_id,entity_id,proposal_id,source_revision,source_version_id) REFERENCES roof_ops.proposal_version(tenant_id,entity_id,proposal_id,number,id),
 CHECK(authorized_by IS NULL OR authorized_by<>created_by),
 CHECK(state NOT IN('sent','viewed','declined','executed') OR(provider_reference IS NOT NULL AND provider_receipt IS NOT NULL)),
 CHECK(state<>'executed' OR signature_evidence IS NOT NULL)
);
CREATE TABLE roof_ops.delivery_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,delivery_id uuid NOT NULL,number integer NOT NULL CHECK(number>0),action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,delivery_id,number),FOREIGN KEY(tenant_id,entity_id,delivery_id) REFERENCES roof_ops.delivery(tenant_id,entity_id,id),CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=delivery_id)
);
CREATE TABLE roof_ops.delivery_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,delivery_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,delivery_id) REFERENCES roof_ops.delivery(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.delivery_outbox (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,delivery_id uuid NOT NULL,effect_key text NOT NULL UNIQUE,payload jsonb NOT NULL,state text NOT NULL CHECK(state IN('pending','leased','done')),lease_id uuid,lease_until timestamptz,attempts integer NOT NULL DEFAULT 0,last_error text,
 PRIMARY KEY(tenant_id,entity_id,delivery_id),FOREIGN KEY(tenant_id,entity_id,delivery_id) REFERENCES roof_ops.delivery(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.delivery_link (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,delivery_id uuid NOT NULL,token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),expires_at timestamptz NOT NULL,revoked_at timestamptz,
 PRIMARY KEY(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,delivery_id) REFERENCES roof_ops.delivery(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['delivery','delivery_version','delivery_receipt','delivery_outbox','delivery_link'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
-- Unauthenticated capability lookup reveals only the row possessing the exact 256-bit hash.
CREATE POLICY capability_lookup ON roof_ops.delivery_link FOR SELECT USING(token_hash=nullif(current_setting('app.delivery_token_hash',true),''));
REVOKE ALL ON roof_ops.delivery,roof_ops.delivery_version,roof_ops.delivery_receipt,roof_ops.delivery_outbox,roof_ops.delivery_link FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.delivery,roof_ops.delivery_version,roof_ops.delivery_receipt,roof_ops.delivery_outbox,roof_ops.delivery_link TO roof_ops_runtime;
GRANT UPDATE(state,authorized_by,provider_reference,provider_receipt,signature_evidence,access_revoked_at,revision,updated_at) ON roof_ops.delivery TO roof_ops_runtime;
GRANT UPDATE(state,lease_id,lease_until,attempts,last_error) ON roof_ops.delivery_outbox TO roof_ops_runtime;
GRANT UPDATE(revoked_at) ON roof_ops.delivery_link TO roof_ops_runtime;
CREATE INDEX delivery_branch ON roof_ops.delivery(tenant_id,entity_id,branch_id,id);
