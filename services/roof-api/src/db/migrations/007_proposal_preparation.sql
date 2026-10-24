ALTER TABLE roof_ops.estimate ADD CONSTRAINT estimate_proposal_lineage UNIQUE(tenant_id,entity_id,id,lead_id,branch_id,customer_id,property_id);
ALTER TABLE roof_ops.estimate_version ADD CONSTRAINT estimate_proposal_version UNIQUE(tenant_id,entity_id,estimate_id,number,id);
CREATE TABLE roof_ops.proposal (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,
 estimate_id uuid NOT NULL,lead_id uuid NOT NULL,branch_id uuid NOT NULL,customer_id uuid NOT NULL,property_id uuid NOT NULL,
 source_version_id uuid NOT NULL,source_revision integer NOT NULL CHECK(source_revision>0),source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),source_snapshot jsonb NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),state text NOT NULL CHECK(state IN('draft','in_review','prepared')),
 content jsonb NOT NULL,presentation jsonb NOT NULL,presentation_sha256 text NOT NULL CHECK(presentation_sha256 ~ '^[a-f0-9]{64}$'),
 prepared_by text NOT NULL,created_by text NOT NULL,reviewed_by text,review_notes text NOT NULL DEFAULT '' CHECK(length(review_notes)<=4000),
 revision integer NOT NULL CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,estimate_id,lead_id,branch_id,customer_id,property_id) REFERENCES roof_ops.estimate(tenant_id,entity_id,id,lead_id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,estimate_id,source_revision,source_version_id) REFERENCES roof_ops.estimate_version(tenant_id,entity_id,estimate_id,number,id),
 CHECK((source_snapshot->'estimate'->>'revision')::integer=source_revision AND (source_snapshot->'estimate'->>'id')::uuid=estimate_id),
 CHECK(state<>'prepared' OR(reviewed_by IS NOT NULL AND reviewed_by<>prepared_by AND length(review_notes)>0))
);
CREATE TABLE roof_ops.proposal_version (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,proposal_id uuid NOT NULL,number integer NOT NULL CHECK(number>0),
 action text NOT NULL CHECK(action IN('create','update','submit','prepare','reject','revise','rebase')),reason text NOT NULL CHECK(length(reason)<=4000),actor text NOT NULL,request_id text NOT NULL,
 snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,proposal_id,number),
 FOREIGN KEY(tenant_id,entity_id,proposal_id) REFERENCES roof_ops.proposal(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND (snapshot->>'id')::uuid=proposal_id)
);
CREATE TABLE roof_ops.proposal_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,proposal_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,proposal_id) REFERENCES roof_ops.proposal(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['proposal','proposal_version','proposal_receipt'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.proposal,roof_ops.proposal_version,roof_ops.proposal_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.proposal,roof_ops.proposal_version,roof_ops.proposal_receipt TO roof_ops_runtime;
GRANT UPDATE(source_version_id,source_revision,source_sha256,source_snapshot,title,state,content,presentation,presentation_sha256,prepared_by,reviewed_by,review_notes,revision,updated_at) ON roof_ops.proposal TO roof_ops_runtime;
CREATE INDEX proposal_branch ON roof_ops.proposal(tenant_id,entity_id,branch_id,id);
