CREATE TABLE roof_ops.crew_visit_outcome (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,plan_id uuid NOT NULL,version_id uuid NOT NULL,
 visit_start timestamptz NOT NULL,visit_end timestamptz NOT NULL CHECK(visit_end>visit_start),revision integer NOT NULL CHECK(revision>0),
 reason text NOT NULL CHECK(reason IN('weather','access','other','withdrawn')),notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 1000),
 actor_id uuid NOT NULL,command_key text NOT NULL,request_hash text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,version_id,visit_start,revision),UNIQUE(tenant_id,entity_id,actor_id,command_key),
 FOREIGN KEY(tenant_id,entity_id,version_id) REFERENCES roof_ops.production_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,plan_id) REFERENCES roof_ops.production_record(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.crew_visit_outcome ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.crew_visit_outcome FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.crew_visit_outcome USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
GRANT SELECT,INSERT ON roof_ops.crew_visit_outcome TO roof_ops_runtime;
