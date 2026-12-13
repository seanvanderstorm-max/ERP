SET LOCAL lock_timeout='5s';
CREATE TABLE roof_ops.supplement_contract_reconciliation (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, supplement_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision>0), previous_revision integer, previous_sha256 text,
  event_id uuid NOT NULL, actor uuid NOT NULL, request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK (request_sha256~'^[a-f0-9]{64}$'),
  supplement_version_id uuid NOT NULL, claim_version_id uuid NOT NULL, contract_version_id uuid,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK (event_sha256~'^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,supplement_id,revision),
  UNIQUE (tenant_id,entity_id,event_id), UNIQUE (tenant_id,entity_id,actor,request_key),
  FOREIGN KEY (tenant_id,entity_id,supplement_id,previous_revision)
    REFERENCES roof_ops.supplement_contract_reconciliation(tenant_id,entity_id,supplement_id,revision),
  FOREIGN KEY (tenant_id,entity_id,supplement_id) REFERENCES roof_ops.insurance_supplement(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,supplement_version_id) REFERENCES roof_ops.insurance_supplement_version(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,claim_version_id) REFERENCES roof_ops.insurance_claim_version(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,contract_version_id) REFERENCES roof_ops.contract_version(tenant_id,entity_id,id),
  CHECK ((revision=1 AND previous_revision IS NULL AND previous_sha256 IS NULL) OR
    (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL AND previous_sha256~'^[a-f0-9]{64}$')),
  CHECK (event ?& ARRAY['id','actor','revision','action','basis','basisSha256','disposition','notes','customerEvidence','decision','createdAt'] AND
    (event->>'id')::uuid=event_id AND (event->>'actor')::uuid=actor AND (event->>'revision')::int=revision AND event->>'action' IN ('prepare','review'))
);
ALTER TABLE roof_ops.supplement_contract_reconciliation ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.supplement_contract_reconciliation FORCE ROW LEVEL SECURITY;
CREATE POLICY scoped_review ON roof_ops.supplement_contract_reconciliation USING (
  tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND
  entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.supplement_contract_reconciliation FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.supplement_contract_reconciliation TO roof_ops_runtime;
