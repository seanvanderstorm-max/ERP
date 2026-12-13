CREATE TABLE roof_ops.service_commercial_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, ticket_id uuid NOT NULL, job_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision > 0), previous_revision integer, previous_sha256 text,
  ticket_revision integer NOT NULL CHECK(ticket_revision > 0), ticket_sha256 text NOT NULL,
  actor uuid NOT NULL REFERENCES roof_ops.identity_member(id), kind text NOT NULL,
  event jsonb NOT NULL CHECK(jsonb_typeof(event)='object'), sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,ticket_id,revision),
  UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,ticket_id,revision,sha256),
  FOREIGN KEY(tenant_id,entity_id,ticket_id,job_id) REFERENCES roof_ops.service_ticket(tenant_id,entity_id,id,job_id),
  FOREIGN KEY(tenant_id,entity_id,ticket_id,ticket_revision,ticket_sha256) REFERENCES roof_ops.service_ticket_event(tenant_id,entity_id,ticket_id,revision,sha256),
  FOREIGN KEY(tenant_id,entity_id,ticket_id,previous_revision,previous_sha256) REFERENCES roof_ops.service_commercial_event(tenant_id,entity_id,ticket_id,revision,sha256),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK(event ?& ARRAY['id','jobId','ticketId','revision','previousSha256','ticketRevision','ticketSha256','kind','actor','createdAt','values']
    AND event->>'id'=id::text AND event->>'jobId'=job_id::text AND event->>'ticketId'=ticket_id::text
    AND (event->>'revision')::integer=revision AND (event->>'ticketRevision')::integer=ticket_revision
    AND event->>'ticketSha256'=ticket_sha256 AND event->>'kind'=kind AND event->>'actor'=actor::text
    AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);

ALTER TABLE roof_ops.service_commercial_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.service_commercial_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.service_commercial_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.service_commercial_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT, INSERT ON roof_ops.service_commercial_event TO roof_ops_runtime;
