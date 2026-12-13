CREATE TABLE roof_ops.company_start_event (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL, kind text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 actor uuid NOT NULL REFERENCES roof_ops.identity_member(id), request_id uuid NOT NULL, facts jsonb NOT NULL, sha256 text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,branch_id,kind,revision),
 UNIQUE(tenant_id,entity_id,branch_id,actor,request_id),
 FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
ALTER TABLE roof_ops.company_start_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.company_start_event FORCE ROW LEVEL SECURITY;
CREATE POLICY company_start_scope ON roof_ops.company_start_event USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.company_start_event FROM PUBLIC;
GRANT SELECT,INSERT ON roof_ops.company_start_event TO roof_ops_runtime;