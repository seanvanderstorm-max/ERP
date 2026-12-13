CREATE TABLE roof_ops.roof_section (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL, origin_job_id uuid NOT NULL,
  number integer NOT NULL CHECK(number > 0), name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
  PRIMARY KEY(tenant_id,entity_id,id),
  UNIQUE(tenant_id,entity_id,id,branch_id,customer_id,property_id),
  UNIQUE(tenant_id,entity_id,branch_id,property_id,number),
  FOREIGN KEY(tenant_id,entity_id,origin_job_id,branch_id,customer_id,property_id)
    REFERENCES roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id)
);
CREATE UNIQUE INDEX roof_section_distinct_name ON roof_ops.roof_section(tenant_id,entity_id,branch_id,property_id,lower(btrim(name)));
CREATE TABLE roof_ops.roof_section_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, section_id uuid NOT NULL, id uuid NOT NULL, job_id uuid NOT NULL,
  branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision > 0), previous_revision integer, previous_sha256 text,
  actor uuid NOT NULL REFERENCES roof_ops.identity_member(id), kind text NOT NULL,
  event jsonb NOT NULL CHECK(jsonb_typeof(event)='object'), sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,section_id,revision),
  UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key), UNIQUE(tenant_id,entity_id,section_id,revision,sha256),
  FOREIGN KEY(tenant_id,entity_id,section_id,branch_id,customer_id,property_id)
    REFERENCES roof_ops.roof_section(tenant_id,entity_id,id,branch_id,customer_id,property_id),
  FOREIGN KEY(tenant_id,entity_id,job_id,branch_id,customer_id,property_id)
    REFERENCES roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id),
  FOREIGN KEY(tenant_id,entity_id,section_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.roof_section_event(tenant_id,entity_id,section_id,revision,sha256),
  CHECK((revision=1 AND kind='register' AND previous_revision IS NULL AND previous_sha256 IS NULL)
     OR (revision>1 AND kind<>'register' AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','sectionId','jobId','revision','kind','actor','previousSha256','values','createdAt']
    AND event->>'id'=id::text AND event->>'sectionId'=section_id::text AND event->>'jobId'=job_id::text
    AND event->>'kind'=kind AND event->>'actor'=actor::text AND (event->>'revision')::integer=revision
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
CREATE INDEX roof_section_event_job ON roof_ops.roof_section_event(tenant_id,entity_id,job_id);

ALTER TABLE roof_ops.roof_section ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.roof_section FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.roof_section USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
ALTER TABLE roof_ops.roof_section_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.roof_section_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.roof_section_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.roof_section,roof_ops.roof_section_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.roof_section,roof_ops.roof_section_event TO roof_ops_runtime;
