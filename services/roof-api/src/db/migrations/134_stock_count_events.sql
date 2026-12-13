CREATE TABLE roof_ops.stock_count_event (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL,
  stock_id uuid NOT NULL, id uuid NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  key_sha256 text NOT NULL CHECK (key_sha256 ~ '^[0-9a-f]{64}$'),
  count_date date NOT NULL, actor uuid NOT NULL, previous_revision integer, previous_sha256 text,
  event jsonb NOT NULL, event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[0-9a-f]{64}$'),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,stock_id,revision),
  UNIQUE (tenant_id,entity_id,branch_id,stock_id,key_sha256,revision,event_sha256),
  UNIQUE (tenant_id,entity_id,actor,request_key),
  FOREIGN KEY (tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  FOREIGN KEY (tenant_id,entity_id,branch_id,stock_id,key_sha256,previous_revision,previous_sha256)
    REFERENCES roof_ops.stock_count_event(tenant_id,entity_id,branch_id,stock_id,key_sha256,revision,event_sha256),
  CHECK ((revision=1 AND id=stock_id AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
  CHECK (event ?& ARRAY['id','stockId','branchId','revision','previousSha256','actor','createdAt','status','action','data','quantities','reason','financialEffect']
    AND event->>'id'=id::text AND event->>'stockId'=stock_id::text AND event->>'branchId'=branch_id::text
    AND (event->>'revision')::integer=revision AND event->>'actor'=actor::text
    AND (event#>>'{data,countDate}')::date=count_date AND event->>'status' IN ('pending','accepted','returned')
    AND event->>'financialEffect'='none')
);
CREATE UNIQUE INDEX stock_count_identity ON roof_ops.stock_count_event(tenant_id,entity_id,branch_id,key_sha256) WHERE revision=1;
CREATE INDEX stock_count_register ON roof_ops.stock_count_event(tenant_id,entity_id,branch_id,stock_id,count_date,revision);
ALTER TABLE roof_ops.stock_count_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.stock_count_event FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.stock_count_event
  USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.stock_count_event FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.stock_count_event TO roof_ops_runtime;
