CREATE TABLE roof_ops.claim_scope_match_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, branch_id uuid NOT NULL, job_id uuid NOT NULL,
  id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0), action text NOT NULL CHECK(action IN ('match','withdraw')),
  match_id uuid NOT NULL, actor uuid NOT NULL, previous_revision integer, previous_sha256 text,
  carrier_revision integer NOT NULL, carrier_sha256 text NOT NULL, contractor_revision integer NOT NULL, contractor_sha256 text NOT NULL,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,claim_id,revision), UNIQUE(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,claim_id,id), UNIQUE(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,carrier_revision,carrier_sha256) REFERENCES roof_ops.claim_carrier_estimate(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,contractor_revision,contractor_sha256) REFERENCES roof_ops.claim_contractor_scope(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,previous_revision,previous_sha256) REFERENCES roof_ops.claim_scope_match_event(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,claim_id,match_id) REFERENCES roof_ops.claim_scope_match_event(tenant_id,entity_id,claim_id,id),
  CHECK((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK((action='match')=(match_id=id)),
  CHECK(event->>'id'=id::text AND (event->>'revision')::integer=revision AND event->>'action'=action
    AND event->>'matchId'=match_id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text
    AND event->>'branchId'=branch_id::text AND event->>'jobId'=job_id::text AND (event->>'previousSha256') IS NOT DISTINCT FROM previous_sha256)
);
CREATE UNIQUE INDEX claim_scope_match_withdrawn ON roof_ops.claim_scope_match_event(tenant_id,entity_id,claim_id,match_id) WHERE action='withdraw';
CREATE INDEX claim_scope_match_source ON roof_ops.claim_scope_match_event(tenant_id,entity_id,claim_id,carrier_sha256,contractor_sha256,revision);
ALTER TABLE roof_ops.claim_scope_match_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.claim_scope_match_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.claim_scope_match_event USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.claim_scope_match_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.claim_scope_match_event TO roof_ops_runtime;
