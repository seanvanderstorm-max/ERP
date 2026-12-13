CREATE TABLE roof_ops.service_ticket (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL,
  job_id uuid NOT NULL, branch_id uuid NOT NULL, customer_id uuid NOT NULL, property_id uuid NOT NULL,
  job_revision integer NOT NULL CHECK(job_revision > 0), number integer NOT NULL CHECK(number > 0),
  PRIMARY KEY(tenant_id,entity_id,id),
  UNIQUE(tenant_id,entity_id,job_id,number),
  UNIQUE(tenant_id,entity_id,id,job_id),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,property_id,customer_id) REFERENCES roof_ops.property(tenant_id,entity_id,id,customer_id)
);
CREATE TABLE roof_ops.service_ticket_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, ticket_id uuid NOT NULL, job_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision > 0), previous_revision integer, previous_sha256 text,
  actor uuid NOT NULL REFERENCES roof_ops.identity_member(id), kind text NOT NULL,
  event jsonb NOT NULL CHECK(jsonb_typeof(event)='object'),
  sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,ticket_id,revision),
  UNIQUE(tenant_id,entity_id,id),
  UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,ticket_id,revision,sha256),
  FOREIGN KEY(tenant_id,entity_id,ticket_id,job_id) REFERENCES roof_ops.service_ticket(tenant_id,entity_id,id,job_id),
  FOREIGN KEY(tenant_id,entity_id,ticket_id,previous_revision,previous_sha256)
    REFERENCES roof_ops.service_ticket_event(tenant_id,entity_id,ticket_id,revision,sha256),
  CHECK((revision=1 AND kind='intake' AND previous_revision IS NULL AND previous_sha256 IS NULL)
     OR (revision>1 AND kind<>'intake' AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','ticketId','jobId','revision','kind','actor','previousSha256','status','values','createdAt']
    AND event->>'id'=id::text AND event->>'ticketId'=ticket_id::text AND event->>'jobId'=job_id::text
    AND event->>'kind'=kind AND event->>'actor'=actor::text AND (event->>'revision')::integer=revision
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256 AND event->>'status' IN ('open','closed'))
);

ALTER TABLE roof_ops.service_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.service_ticket FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.service_ticket USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
ALTER TABLE roof_ops.service_ticket_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.service_ticket_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.service_ticket_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.service_ticket,roof_ops.service_ticket_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.service_ticket,roof_ops.service_ticket_event TO roof_ops_runtime;
