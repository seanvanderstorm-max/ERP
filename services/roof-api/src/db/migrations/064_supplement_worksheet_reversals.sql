CREATE TABLE roof_ops.supplement_worksheet_reversal (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, id uuid NOT NULL, claim_id uuid NOT NULL, supplement_id uuid NOT NULL,
  branch_id uuid NOT NULL, link_id uuid NOT NULL, after_link_revision integer NOT NULL, correction_revision integer NOT NULL CHECK(correction_revision>0),
  supplement_version_id uuid NOT NULL, actor uuid NOT NULL, event jsonb NOT NULL, event_sha256 text NOT NULL CHECK(event_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,id), UNIQUE(tenant_id,entity_id,link_id), UNIQUE(tenant_id,entity_id,actor,request_key),
  UNIQUE(tenant_id,entity_id,supplement_id,correction_revision), UNIQUE(tenant_id,entity_id,claim_id,link_id,id),
  FOREIGN KEY(tenant_id,entity_id,claim_id,link_id) REFERENCES roof_ops.supplement_worksheet_link(tenant_id,entity_id,claim_id,id),
  FOREIGN KEY(tenant_id,entity_id,supplement_id,after_link_revision) REFERENCES roof_ops.supplement_worksheet_link(tenant_id,entity_id,supplement_id,revision),
  FOREIGN KEY(tenant_id,entity_id,supplement_version_id) REFERENCES roof_ops.insurance_supplement_version(tenant_id,entity_id,id),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  CHECK(event ?& ARRAY['id','claimId','jobId','branchId','supplement','linkId','linkSha256','linkRevision','afterLinkRevision','correctionRevision','lines','coveredCents','reason','actor','createdAt']
    AND event->>'id'=id::text AND event->>'actor'=actor::text AND event->>'claimId'=claim_id::text AND event->>'branchId'=branch_id::text
    AND event->>'linkId'=link_id::text AND (event->>'correctionRevision')::int=correction_revision AND (event->>'afterLinkRevision')::int=after_link_revision)
);
ALTER TABLE roof_ops.supplement_worksheet_reversal ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_worksheet_reversal FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.supplement_worksheet_reversal USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid
);
REVOKE ALL ON roof_ops.supplement_worksheet_reversal FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_worksheet_reversal TO roof_ops_runtime;
-- An allocation can have exactly one successor and only after its exact link was reversed.
-- The pre-existing allocations become the roots of their claim/code histories.
ALTER TABLE roof_ops.supplement_worksheet_line
  DROP CONSTRAINT supplement_worksheet_line_pkey,
  ADD COLUMN previous_link_id uuid, ADD COLUMN previous_reversal_id uuid,
  ADD PRIMARY KEY(tenant_id,entity_id,claim_id,link_id,code),
  ADD UNIQUE NULLS NOT DISTINCT(tenant_id,entity_id,claim_id,code,previous_link_id),
  ADD CHECK((previous_link_id IS NULL)=(previous_reversal_id IS NULL) AND link_id IS DISTINCT FROM previous_link_id),
  ADD FOREIGN KEY(tenant_id,entity_id,claim_id,previous_link_id,code) REFERENCES roof_ops.supplement_worksheet_line(tenant_id,entity_id,claim_id,link_id,code),
  ADD FOREIGN KEY(tenant_id,entity_id,claim_id,previous_link_id,previous_reversal_id) REFERENCES roof_ops.supplement_worksheet_reversal(tenant_id,entity_id,claim_id,link_id,id);
