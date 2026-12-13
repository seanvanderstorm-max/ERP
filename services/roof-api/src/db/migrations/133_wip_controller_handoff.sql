CREATE TABLE roof_ops.wip_controller_handoff_receipt (
  tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,cutoff date NOT NULL,id uuid NOT NULL,
  actor uuid NOT NULL,request_key text NOT NULL CHECK(length(request_key) BETWEEN 1 AND 180),request_sha256 text NOT NULL CHECK(request_sha256~'^[0-9a-f]{64}$'),
  pack_sha256 text NOT NULL CHECK(pack_sha256~'^[0-9a-f]{64}$'),byte_sha256 text NOT NULL CHECK(byte_sha256~'^[0-9a-f]{64}$'),
  byte_length integer NOT NULL CHECK(byte_length>0),packet bytea NOT NULL,receipt jsonb NOT NULL,receipt_sha256 text NOT NULL CHECK(receipt_sha256~'^[0-9a-f]{64}$'),
  PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,actor,request_key),
  FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
  CHECK(octet_length(packet)=byte_length),
  CHECK(receipt ?& ARRAY['id','branchId','cutoff','actor','createdAt','packSha256','byteSha256','byteLength','reason','downloadPath','financialEffect']
    AND receipt->>'id'=id::text AND receipt->>'branchId'=branch_id::text AND receipt->>'actor'=actor::text AND (receipt->>'cutoff')::date=cutoff
    AND receipt->>'packSha256'=pack_sha256 AND receipt->>'byteSha256'=byte_sha256 AND (receipt->>'byteLength')::integer=byte_length AND receipt->>'financialEffect'='none')
);
CREATE INDEX wip_controller_handoff_history ON roof_ops.wip_controller_handoff_receipt(tenant_id,entity_id,branch_id,cutoff,id);
ALTER TABLE roof_ops.wip_controller_handoff_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.wip_controller_handoff_receipt FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON roof_ops.wip_controller_handoff_receipt USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid);
REVOKE ALL ON roof_ops.wip_controller_handoff_receipt FROM PUBLIC,roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.wip_controller_handoff_receipt TO roof_ops_runtime;
