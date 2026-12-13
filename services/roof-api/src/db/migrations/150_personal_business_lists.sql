CREATE TABLE roof_ops.personal_business_list (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, member_id uuid NOT NULL, id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120), criteria jsonb NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 PRIMARY KEY(tenant_id,entity_id,member_id,id),
 FOREIGN KEY(member_id) REFERENCES roof_ops.identity_member(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX personal_business_list_name ON roof_ops.personal_business_list(tenant_id,entity_id,member_id,lower(name));
ALTER TABLE roof_ops.personal_business_list ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.personal_business_list FORCE ROW LEVEL SECURITY;
CREATE POLICY personal_list ON roof_ops.personal_business_list USING (
 tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid AND
 member_id=nullif(current_setting('app.personal_list_member',true),'')::uuid);
REVOKE ALL ON roof_ops.personal_business_list FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON roof_ops.personal_business_list TO roof_ops_runtime;
GRANT UPDATE(name,criteria,revision) ON roof_ops.personal_business_list TO roof_ops_runtime;