ALTER TABLE roof_ops.inspection ADD CONSTRAINT inspection_estimate_lineage UNIQUE(tenant_id,entity_id,id,lead_id,branch_id,customer_id,property_id);
ALTER TABLE roof_ops.inspection_history ADD CONSTRAINT inspection_source_event UNIQUE(tenant_id,entity_id,inspection_id,id);
CREATE TABLE roof_ops.estimate (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
 inspection_id uuid NOT NULL, lead_id uuid NOT NULL, branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL,
 source_event_id uuid NOT NULL, source_revision integer NOT NULL CHECK(source_revision>0), source_snapshot jsonb NOT NULL,
 parent_estimate_id uuid, parent_revision integer,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200), state text NOT NULL CHECK(state IN('draft','in_review','approved')),
 commercial jsonb NOT NULL, totals jsonb NOT NULL, prepared_by text NOT NULL, created_by text NOT NULL, approved_by text,
 review_notes text NOT NULL DEFAULT '' CHECK(length(review_notes)<=4000), revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,inspection_id,lead_id,branch_id,customer_id,property_id) REFERENCES roof_ops.inspection(tenant_id,entity_id,id,lead_id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,inspection_id,source_event_id) REFERENCES roof_ops.inspection_history(tenant_id,entity_id,inspection_id,id),
 CHECK((source_snapshot->>'revision')::integer=source_revision AND (source_snapshot->>'id')::uuid=inspection_id),
 CHECK((parent_estimate_id IS NULL)=(parent_revision IS NULL)),
 CHECK(state<>'approved' OR (approved_by IS NOT NULL AND approved_by<>prepared_by AND length(review_notes)>0))
);
CREATE TABLE roof_ops.estimate_version (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, estimate_id uuid NOT NULL, number integer NOT NULL CHECK(number>0),
 action text NOT NULL CHECK(action IN('create','update','submit','approve','reject','revise','rebase','alternative')),
 reason text NOT NULL CHECK(length(reason)<=4000), actor text NOT NULL, request_id text NOT NULL,
 snapshot jsonb NOT NULL, snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,estimate_id,number),
 FOREIGN KEY(tenant_id,entity_id,estimate_id) REFERENCES roof_ops.estimate(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND (snapshot->>'id')::uuid=estimate_id)
);
ALTER TABLE roof_ops.estimate ADD CONSTRAINT estimate_parent_version FOREIGN KEY(tenant_id,entity_id,parent_estimate_id,parent_revision) REFERENCES roof_ops.estimate_version(tenant_id,entity_id,estimate_id,number);
CREATE TABLE roof_ops.estimate_receipt (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, subject text NOT NULL, key text NOT NULL,
 request_hash text NOT NULL, estimate_id uuid NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),
 FOREIGN KEY(tenant_id,entity_id,estimate_id) REFERENCES roof_ops.estimate(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['estimate','estimate_version','estimate_receipt'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.estimate,roof_ops.estimate_version,roof_ops.estimate_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.estimate,roof_ops.estimate_version,roof_ops.estimate_receipt TO roof_ops_runtime;
GRANT UPDATE(source_event_id,source_revision,source_snapshot,title,state,commercial,totals,prepared_by,approved_by,review_notes,revision,updated_at) ON roof_ops.estimate TO roof_ops_runtime;
CREATE INDEX estimate_branch ON roof_ops.estimate(tenant_id,entity_id,branch_id,id);
CREATE INDEX estimate_inspection ON roof_ops.estimate(tenant_id,entity_id,inspection_id,id);
