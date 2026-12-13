CREATE TABLE roof_ops.group_reporting_event (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, workbook_id uuid NOT NULL, id uuid NOT NULL,
 revision integer NOT NULL CHECK (revision>0), actor uuid NOT NULL, action text NOT NULL,
 previous_revision integer, previous_sha256 text, event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[0-9a-f]{64}$'),
 request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), command jsonb NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,workbook_id,revision),
 UNIQUE(tenant_id,entity_id,workbook_id,revision,event_sha256), UNIQUE(tenant_id,entity_id,actor,request_key),
 FOREIGN KEY(tenant_id,entity_id,actor) REFERENCES roof_ops.identity_member(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,workbook_id,previous_revision,previous_sha256) REFERENCES roof_ops.group_reporting_event(tenant_id,entity_id,workbook_id,revision,event_sha256),
 CHECK ((revision=1 AND workbook_id=id AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK (event->>'id'=id::text AND event->>'workbookId'=workbook_id::text AND event->>'actor'=actor::text AND event->>'action'=action AND (event->>'revision')::integer=revision)
);
CREATE INDEX group_reporting_heads ON roof_ops.group_reporting_event(tenant_id,entity_id,workbook_id,revision DESC);
ALTER TABLE roof_ops.group_reporting_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.group_reporting_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.group_reporting_event USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.group_reporting_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.group_reporting_event TO roof_ops_runtime;
CREATE TABLE roof_ops.group_reporting_exchange (
 tenant_id uuid NOT NULL,id uuid NOT NULL,from_entity_id uuid NOT NULL,from_workbook_id uuid NOT NULL,from_revision integer NOT NULL,from_sha256 text NOT NULL,
 to_entity_id uuid NOT NULL,to_workbook_id uuid,kind text NOT NULL,envelope jsonb NOT NULL,sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,from_entity_id,from_workbook_id,from_revision,from_sha256) REFERENCES roof_ops.group_reporting_event(tenant_id,entity_id,workbook_id,revision,event_sha256)
);
CREATE INDEX group_reporting_inbox ON roof_ops.group_reporting_exchange(tenant_id,to_entity_id,to_workbook_id,id);
ALTER TABLE roof_ops.group_reporting_exchange ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.group_reporting_exchange FORCE ROW LEVEL SECURITY;
CREATE POLICY group_exchange_read ON roof_ops.group_reporting_exchange FOR SELECT USING
 (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND nullif(current_setting('app.entity_id',true),'')::uuid IN (from_entity_id,to_entity_id));
CREATE POLICY group_exchange_insert ON roof_ops.group_reporting_exchange FOR INSERT WITH CHECK
 (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND from_entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
CREATE POLICY group_exchange_owner_cleanup ON roof_ops.group_reporting_exchange FOR DELETE TO roof_ops_owner USING
 (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND from_entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.group_reporting_exchange FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.group_reporting_exchange TO roof_ops_runtime;
