ALTER TABLE roof_ops.lead ADD CONSTRAINT lead_inspection_lineage UNIQUE(tenant_id,entity_id,id,branch_id,customer_id,property_id);
CREATE TABLE roof_ops.inspection_checklist (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, code text NOT NULL DEFAULT 'roof_site' CHECK(code='roof_site'),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 100), items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 1 AND 20),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), PRIMARY KEY(tenant_id,entity_id,code),
 FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.inspection (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
 lead_id uuid NOT NULL, branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL, inspector_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200), state text NOT NULL DEFAULT 'scheduled' CHECK(state IN('scheduled','in_progress','completed','cancelled')),
 scheduled_at timestamptz NOT NULL, time_zone text NOT NULL CHECK(length(time_zone) BETWEEN 1 AND 100), observed_date date,
 checklist_snapshot jsonb NOT NULL, answers jsonb NOT NULL, findings jsonb NOT NULL, internal_notes text NOT NULL DEFAULT '' CHECK(length(internal_notes)<=4000),
 review_outcome text CHECK(review_outcome IN('ready_for_estimate','needs_followup','unable_to_inspect')), review_notes text NOT NULL DEFAULT '' CHECK(length(review_notes)<=4000),
 media jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(media)='array'),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,lead_id,branch_id,customer_id,property_id) REFERENCES roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id),
 FOREIGN KEY(tenant_id,entity_id,inspector_id) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
 CHECK(state<>'completed' OR (observed_date IS NOT NULL AND review_outcome IS NOT NULL AND length(review_notes)>0))
);
CREATE TABLE roof_ops.inspection_history (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, inspection_id uuid, checklist_code text,
 action text NOT NULL CHECK(action IN('create','update','complete','reopen','cancel','checklist.configure')),
 reason text NOT NULL CHECK(length(reason)<=4000), actor text NOT NULL, request_id text NOT NULL,
 before_snapshot jsonb, after_snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id), CHECK((inspection_id IS NULL)<>(checklist_code IS NULL)),
 FOREIGN KEY(tenant_id,entity_id,inspection_id) REFERENCES roof_ops.inspection(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,checklist_code) REFERENCES roof_ops.inspection_checklist(tenant_id,entity_id,code)
);
CREATE TABLE roof_ops.inspection_receipt (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, subject text NOT NULL, key text NOT NULL, request_hash text NOT NULL,
 inspection_id uuid, checklist_code text, response jsonb NOT NULL, PRIMARY KEY(tenant_id,entity_id,subject,key),
 CHECK((inspection_id IS NULL)<>(checklist_code IS NULL)),
 FOREIGN KEY(tenant_id,entity_id,inspection_id) REFERENCES roof_ops.inspection(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,checklist_code) REFERENCES roof_ops.inspection_checklist(tenant_id,entity_id,code)
);
-- Existing entities receive defaults without rewriting any captured evidence.
DO $defaults$
DECLARE ent record;
BEGIN
 ALTER TABLE roof_ops.legal_entity NO FORCE ROW LEVEL SECURITY;
 FOR ent IN SELECT tenant_id,id FROM roof_ops.legal_entity LOOP
  INSERT INTO roof_ops.inspection_checklist(tenant_id,entity_id,label,items) VALUES(ent.tenant_id,ent.id,'Roof and site observations','[{"key":"covering","label":"Roof covering","required":true},{"key":"condition","label":"Visible condition","required":true},{"key":"drainage","label":"Drainage and penetrations","required":false},{"key":"access","label":"Site access","required":true}]');
 END LOOP;
 ALTER TABLE roof_ops.legal_entity FORCE ROW LEVEL SECURITY;
END $defaults$;
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['inspection_checklist','inspection','inspection_history','inspection_receipt'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.inspection_checklist,roof_ops.inspection,roof_ops.inspection_history,roof_ops.inspection_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.inspection_checklist,roof_ops.inspection,roof_ops.inspection_history,roof_ops.inspection_receipt TO roof_ops_runtime;
GRANT UPDATE(label,items,revision) ON roof_ops.inspection_checklist TO roof_ops_runtime;
GRANT UPDATE(inspector_id,title,state,scheduled_at,time_zone,observed_date,answers,findings,internal_notes,review_outcome,review_notes,media,revision,updated_at) ON roof_ops.inspection TO roof_ops_runtime;
CREATE INDEX inspection_branch ON roof_ops.inspection(tenant_id,entity_id,branch_id,id);
CREATE INDEX inspection_lead ON roof_ops.inspection(tenant_id,entity_id,lead_id,id);
CREATE UNIQUE INDEX inspection_history_revision ON roof_ops.inspection_history(tenant_id,entity_id,inspection_id,((after_snapshot->>'revision')::integer)) WHERE inspection_id IS NOT NULL;
-- Keep the existing document/version/content/audit store, with an explicit exclusive owner.
ALTER TABLE roof_ops.document ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE roof_ops.document ADD COLUMN inspection_id uuid;
ALTER TABLE roof_ops.document ADD CONSTRAINT document_inspection FOREIGN KEY(tenant_id,entity_id,inspection_id) REFERENCES roof_ops.inspection(tenant_id,entity_id,id);
ALTER TABLE roof_ops.document ADD CONSTRAINT document_exact_owner CHECK((job_id IS NULL)<>(inspection_id IS NULL));
CREATE INDEX document_inspection ON roof_ops.document(tenant_id,entity_id,inspection_id,id);
