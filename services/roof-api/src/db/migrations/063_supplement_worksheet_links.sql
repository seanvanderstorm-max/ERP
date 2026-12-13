CREATE TABLE roof_ops.supplement_worksheet_link (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, claim_id uuid NOT NULL, job_id uuid NOT NULL, branch_id uuid NOT NULL,
  supplement_id uuid NOT NULL, supplement_version_id uuid NOT NULL, worksheet_revision integer NOT NULL, worksheet_sha256 text NOT NULL,
  revision integer NOT NULL CHECK(revision>0), actor uuid NOT NULL, event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,supplement_id,revision), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,claim_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_id) REFERENCES roof_ops.insurance_supplement(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_version_id) REFERENCES roof_ops.insurance_supplement_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id,worksheet_revision,worksheet_sha256) REFERENCES roof_ops.claim_variance_worksheet(tenant_id,entity_id,claim_id,revision,event_sha256),
  FOREIGN KEY(tenant_id,entity_id,job_id) REFERENCES roof_ops.job(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  CHECK(event ?& ARRAY['id','claimId','jobId','branchId','supplement','worksheet','revision','lines','coveredCents','previouslyLinkedCents','actor','createdAt']
    AND event->>'id'=id::text AND event->>'claimId'=claim_id::text AND event->>'jobId'=job_id::text AND event->>'branchId'=branch_id::text
    AND event->>'actor'=actor::text AND (event->>'revision')::int=revision AND event#>>'{supplement,id}'=supplement_id::text
    AND event#>>'{supplement,versionId}'=supplement_version_id::text AND event#>>'{worksheet,sha256}'=worksheet_sha256)
);
CREATE TABLE roof_ops.supplement_worksheet_line (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, claim_id uuid NOT NULL, code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  link_id uuid NOT NULL, amount_cents numeric(20,0) NOT NULL CHECK(amount_cents>0),
  PRIMARY KEY(tenant_id,entity_id,claim_id,code),
  FOREIGN KEY(tenant_id,entity_id,claim_id,link_id) REFERENCES roof_ops.supplement_worksheet_link(tenant_id,entity_id,claim_id,id)
);
CREATE INDEX supplement_worksheet_line_link ON roof_ops.supplement_worksheet_line(tenant_id,entity_id,link_id);
ALTER TABLE roof_ops.supplement_worksheet_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_worksheet_link FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_worksheet_link USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
ALTER TABLE roof_ops.supplement_worksheet_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_worksheet_line FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_worksheet_line USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.supplement_worksheet_link,roof_ops.supplement_worksheet_line FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_worksheet_link,roof_ops.supplement_worksheet_line TO roof_ops_runtime;
