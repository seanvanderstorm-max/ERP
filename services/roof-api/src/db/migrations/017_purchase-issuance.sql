CREATE TABLE roof_ops.purchase_authority (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,member_id uuid NOT NULL,branch_id uuid NOT NULL,
 limit_cents bigint NOT NULL CHECK(limit_cents BETWEEN 0 AND 100000000000000),currency text NOT NULL CHECK(currency='USD'),
 synthetic boolean NOT NULL CHECK(synthetic=true),granted_by text NOT NULL,reason text NOT NULL,disabled_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id)
);
CREATE UNIQUE INDEX purchase_authority_current ON roof_ops.purchase_authority(tenant_id,entity_id,member_id,branch_id) WHERE disabled_at IS NULL;
CREATE TABLE roof_ops.purchase_issue (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,branch_id uuid NOT NULL,purchase_id uuid NOT NULL,purchase_revision integer NOT NULL,purchase_version_id uuid NOT NULL,
 purchase_sha256 text NOT NULL,purchase_snapshot jsonb NOT NULL,authority_id uuid NOT NULL,authority_snapshot jsonb NOT NULL,authorized_by uuid NOT NULL,
 adapter jsonb NOT NULL,payload jsonb NOT NULL,payload_sha256 text NOT NULL,identity text NOT NULL,
 state text NOT NULL CHECK(state IN('authorized','queued','processing','uncertain','sent','acknowledged','cancelled','blocked')),
 dispatched boolean NOT NULL DEFAULT false,attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 lease_id uuid,lease_until timestamptz,worker_id uuid,receipt jsonb,error_code text,revision integer NOT NULL CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,purchase_id,purchase_revision),UNIQUE(identity),
 FOREIGN KEY(tenant_id,entity_id,purchase_id) REFERENCES roof_ops.purchase_record(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,purchase_version_id) REFERENCES roof_ops.purchase_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,branch_id) REFERENCES roof_ops.branch(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,authority_id) REFERENCES roof_ops.purchase_authority(tenant_id,entity_id,id),
 CHECK((lease_id IS NULL)=(lease_until IS NULL)),CHECK((state='processing')=(lease_id IS NOT NULL)),
 CHECK(state NOT IN('sent','acknowledged') OR(dispatched AND receipt IS NOT NULL)),CHECK(state<>'cancelled' OR NOT dispatched)
);
CREATE TABLE roof_ops.purchase_issue_event (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,id uuid NOT NULL,issue_id uuid NOT NULL,number integer NOT NULL,
 action text NOT NULL,reason text NOT NULL,actor text NOT NULL,request_id text NOT NULL,snapshot jsonb NOT NULL,snapshot_sha256 text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,entity_id,id),UNIQUE(tenant_id,entity_id,issue_id,number),FOREIGN KEY(tenant_id,entity_id,issue_id) REFERENCES roof_ops.purchase_issue(tenant_id,entity_id,id),
 CHECK((snapshot->>'revision')::integer=number AND(snapshot->>'id')::uuid=issue_id)
);
CREATE TABLE roof_ops.purchase_issue_receipt (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,subject text NOT NULL,key text NOT NULL,request_hash text NOT NULL,issue_id uuid NOT NULL,event_id uuid NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,subject,key),FOREIGN KEY(tenant_id,entity_id,issue_id) REFERENCES roof_ops.purchase_issue(tenant_id,entity_id,id),FOREIGN KEY(tenant_id,entity_id,event_id) REFERENCES roof_ops.purchase_issue_event(tenant_id,entity_id,id)
);
CREATE TABLE roof_ops.synthetic_purchase_effect (
 tenant_id uuid NOT NULL,entity_id uuid NOT NULL,identity text NOT NULL,issue_id uuid NOT NULL,payload_sha256 text NOT NULL,receipt jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,identity),FOREIGN KEY(tenant_id,entity_id,issue_id) REFERENCES roof_ops.purchase_issue(tenant_id,entity_id,id)
);
DO $policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['purchase_authority','purchase_issue','purchase_issue_event','purchase_issue_receipt','synthetic_purchase_effect'] LOOP
 EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
 END LOOP;
END $policies$;
REVOKE ALL ON roof_ops.purchase_authority,roof_ops.purchase_issue,roof_ops.purchase_issue_event,roof_ops.purchase_issue_receipt,roof_ops.synthetic_purchase_effect FROM PUBLIC;
GRANT SELECT ON roof_ops.purchase_authority TO roof_ops_runtime;
GRANT SELECT,INSERT ON roof_ops.purchase_issue,roof_ops.purchase_issue_event,roof_ops.purchase_issue_receipt,roof_ops.synthetic_purchase_effect TO roof_ops_runtime;
GRANT UPDATE(state,dispatched,attempts,lease_id,lease_until,worker_id,receipt,error_code,revision,updated_at) ON roof_ops.purchase_issue TO roof_ops_runtime;
CREATE INDEX purchase_issue_queue ON roof_ops.purchase_issue(tenant_id,entity_id,branch_id,state,id);
CREATE FUNCTION roof_ops.lock_purchase_authority(member uuid,branch uuid) RETURNS SETOF roof_ops.purchase_authority LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,roof_ops AS $fn$
 SELECT * FROM roof_ops.purchase_authority WHERE tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid AND entity_id=nullif(current_setting('app.entity_id',true),'')::uuid AND member_id=member AND branch_id=branch AND disabled_at IS NULL FOR SHARE
$fn$;
REVOKE ALL ON FUNCTION roof_ops.lock_purchase_authority(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION roof_ops.lock_purchase_authority(uuid,uuid) TO roof_ops_runtime;
