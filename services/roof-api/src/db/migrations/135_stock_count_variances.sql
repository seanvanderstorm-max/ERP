CREATE TABLE roof_ops.stock_count_variance (
  tenant_id uuid NOT NULL, entity_id uuid NOT NULL, branch_id uuid NOT NULL,
  stock_id uuid NOT NULL, id uuid NOT NULL, key_sha256 text NOT NULL,
  from_revision integer NOT NULL, from_sha256 text NOT NULL,
  to_revision integer NOT NULL, to_sha256 text NOT NULL,
  actor uuid NOT NULL, created_at timestamptz(3) NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  explanation_sha256 text NOT NULL CHECK (explanation_sha256 ~ '^[a-f0-9]{64}$'),
  request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (tenant_id,entity_id,id),
  UNIQUE (tenant_id,entity_id,branch_id,stock_id,from_revision,to_revision),
  UNIQUE (tenant_id,entity_id,actor,request_key),
  CHECK (from_revision <> to_revision),
  FOREIGN KEY (tenant_id,entity_id,branch_id,stock_id,key_sha256,from_revision,from_sha256)
    REFERENCES roof_ops.stock_count_event(tenant_id,entity_id,branch_id,stock_id,key_sha256,revision,event_sha256),
  FOREIGN KEY (tenant_id,entity_id,branch_id,stock_id,key_sha256,to_revision,to_sha256)
    REFERENCES roof_ops.stock_count_event(tenant_id,entity_id,branch_id,stock_id,key_sha256,revision,event_sha256)
);
ALTER TABLE roof_ops.stock_count_variance ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.stock_count_variance FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.stock_count_variance
  USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.stock_count_variance FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.stock_count_variance TO roof_ops_runtime;
