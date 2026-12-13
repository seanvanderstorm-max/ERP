CREATE TABLE roof_ops.personal_time_target (
    tenant_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    member_id uuid NOT NULL REFERENCES roof_ops.identity_member(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL,
    measure_key text NOT NULL CHECK (length(measure_key) BETWEEN 1 AND 120),
    minutes integer CHECK (minutes BETWEEN 0 AND 52560000),
    revision integer NOT NULL CHECK (revision > 0),
    PRIMARY KEY (tenant_id,entity_id,member_id,branch_id,measure_key),
    FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id) ON DELETE CASCADE
);
ALTER TABLE roof_ops.personal_time_target ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.personal_time_target FORCE ROW LEVEL SECURITY;
CREATE POLICY personal_time_target_member ON roof_ops.personal_time_target USING (
    tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
    entity_id=nullif(current_setting('app.entity_id',true),'')::uuid AND
    member_id=nullif(current_setting('app.time_target_member',true),'')::uuid
);
REVOKE ALL ON roof_ops.personal_time_target FROM PUBLIC;
GRANT SELECT, INSERT ON roof_ops.personal_time_target TO roof_ops_runtime;
GRANT UPDATE (minutes,revision) ON roof_ops.personal_time_target TO roof_ops_runtime;
