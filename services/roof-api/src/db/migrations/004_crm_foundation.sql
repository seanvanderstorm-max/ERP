ALTER TABLE roof_ops.identity_member ADD CONSTRAINT identity_member_scope UNIQUE(tenant_id,entity_id,id);
CREATE TABLE roof_ops.lead_stage (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, code text NOT NULL CHECK(code IN('new','contacted','qualified','won','lost')),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80), position integer NOT NULL CHECK(position BETWEEN 0 AND 1000), enabled boolean NOT NULL DEFAULT true,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), PRIMARY KEY(tenant_id,entity_id,code),
 FOREIGN KEY(tenant_id,entity_id) REFERENCES roof_ops.legal_entity(tenant_id,id)
);
CREATE TABLE roof_ops.lead (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL,
 customer_id uuid NOT NULL, property_id uuid NOT NULL, owner_id uuid NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200), source text NOT NULL CHECK(length(source) BETWEEN 1 AND 100), stage_code text NOT NULL,
 qualification_note text NOT NULL DEFAULT '' CHECK(length(qualification_note)<=4000), loss_reason text NOT NULL DEFAULT '' CHECK(length(loss_reason)<=2000),
 next_action text NOT NULL DEFAULT '' CHECK(length(next_action)<=500), due_date date,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,property_id,customer_id) REFERENCES roof_ops.property(tenant_id,entity_id,id,customer_id),
 FOREIGN KEY(tenant_id,entity_id,owner_id) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,stage_code) REFERENCES roof_ops.lead_stage(tenant_id,entity_id,code),
 CHECK(stage_code NOT IN('qualified','won') OR length(qualification_note)>0),
 CHECK(stage_code<>'lost' OR length(loss_reason)>0),
 CHECK(stage_code NOT IN('won','lost') OR (next_action='' AND due_date IS NULL)),
 CHECK(due_date IS NULL OR next_action<>'')
);
CREATE TABLE roof_ops.lead_activity (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, lead_id uuid, stage_code text,
 action text NOT NULL CHECK(action IN('create','update','note','stage.configure')), note text NOT NULL CHECK(length(note)<=4000),
 actor text NOT NULL, request_id text NOT NULL, before_snapshot jsonb, after_snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(tenant_id,entity_id,id),
 CHECK((lead_id IS NOT NULL AND stage_code IS NULL) OR (lead_id IS NULL AND stage_code IS NOT NULL)),
 FOREIGN KEY(tenant_id,entity_id,lead_id) REFERENCES roof_ops.lead(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,stage_code) REFERENCES roof_ops.lead_stage(tenant_id,entity_id,code)
);
CREATE TABLE roof_ops.lead_receipt (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, subject text NOT NULL, key text NOT NULL,
 request_hash text NOT NULL, lead_id uuid, stage_code text, response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),
 FOREIGN KEY(tenant_id,entity_id,lead_id) REFERENCES roof_ops.lead(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,stage_code) REFERENCES roof_ops.lead_stage(tenant_id,entity_id,code)
);
-- Install defaults for existing entities using their own forced-RLS context.
DO $defaults$
DECLARE ent record;
BEGIN
 ALTER TABLE roof_ops.legal_entity NO FORCE ROW LEVEL SECURITY;
 FOR ent IN SELECT tenant_id,id FROM roof_ops.legal_entity LOOP
  PERFORM set_config('app.tenant_id',ent.tenant_id::text,true); PERFORM set_config('app.entity_id',ent.id::text,true);
  INSERT INTO roof_ops.lead_stage(tenant_id,entity_id,code,label,position) SELECT ent.tenant_id,ent.id,code,label,position FROM (VALUES('new','New',10),('contacted','Contacted',20),('qualified','Qualified',30),('won','Won',40),('lost','Lost',50)) AS s(code,label,position);
 END LOOP;
 ALTER TABLE roof_ops.legal_entity FORCE ROW LEVEL SECURITY;
END $defaults$;
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['lead_stage','lead','lead_activity','lead_receipt'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.lead_stage,roof_ops.lead,roof_ops.lead_activity,roof_ops.lead_receipt FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.lead_stage,roof_ops.lead,roof_ops.lead_activity,roof_ops.lead_receipt TO roof_ops_runtime;
GRANT UPDATE(title,source,owner_id,stage_code,qualification_note,loss_reason,next_action,due_date,revision,updated_at) ON roof_ops.lead TO roof_ops_runtime;
GRANT UPDATE(label,position,enabled,revision) ON roof_ops.lead_stage TO roof_ops_runtime;
CREATE INDEX lead_branch ON roof_ops.lead(tenant_id,entity_id,branch_id,id);
CREATE INDEX lead_duplicates ON roof_ops.lead(tenant_id,entity_id,branch_id,customer_id,property_id) WHERE stage_code NOT IN('won','lost');
CREATE UNIQUE INDEX lead_activity_revision ON roof_ops.lead_activity(tenant_id,entity_id,lead_id,((after_snapshot->>'revision')::integer)) WHERE lead_id IS NOT NULL;
