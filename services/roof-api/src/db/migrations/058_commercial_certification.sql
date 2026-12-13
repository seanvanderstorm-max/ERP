CREATE TABLE roof_ops.commercial_certificate_event (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, contract_id uuid NOT NULL,
 progress_revision integer NOT NULL, progress_sha256 text NOT NULL,
 revision integer NOT NULL CHECK (revision > 0), previous_revision integer, previous_sha256 text,
 event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
 actor uuid NOT NULL, action text NOT NULL CHECK (action IN ('prepare','submit','accept','return')),
 request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 180), request_sha256 text NOT NULL,
 event jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,contract_id,progress_revision,revision),
 UNIQUE(tenant_id,entity_id,actor,request_key),
 UNIQUE(tenant_id,entity_id,contract_id,progress_revision,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,progress_revision,progress_sha256)
   REFERENCES roof_ops.commercial_progress_event(tenant_id,entity_id,contract_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,progress_revision,previous_revision,previous_sha256)
   REFERENCES roof_ops.commercial_certificate_event(tenant_id,entity_id,contract_id,progress_revision,revision,event_sha256),
 CHECK ((revision=1 AND action='prepare' AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL)),
 CHECK (event ?& ARRAY['actor','action','state','preparedBy','revision','contractId','progressRevision','progressSha256','certifiedCents','certificateDate','reference','certifier','notes','createdAt']
   AND (event->>'actor')::uuid=actor AND event->>'action'=action AND (event->>'revision')::int=revision
   AND (event->>'contractId')::uuid=contract_id AND (event->>'progressRevision')::int=progress_revision
   AND event->>'progressSha256'=progress_sha256 AND event->>'certifiedCents' ~ '^(0|[1-9][0-9]{0,17})$')
);
CREATE INDEX commercial_certificate_accepted ON roof_ops.commercial_certificate_event
 (tenant_id,entity_id,contract_id,progress_revision,revision DESC) WHERE action='accept';

CREATE TABLE roof_ops.commercial_certificate_billing (
 tenant_id uuid NOT NULL, entity_id uuid NOT NULL, contract_id uuid NOT NULL,
 progress_revision integer NOT NULL, certificate_revision integer NOT NULL, certificate_sha256 text NOT NULL,
 invoice_id uuid NOT NULL, billing_version_id uuid NOT NULL, revision integer NOT NULL CHECK (revision>0),
 previous_revision integer, previous_sha256 text, event_sha256 text NOT NULL,
 actor uuid NOT NULL, action text NOT NULL CHECK (action IN ('link','unlink')),
 request_key text NOT NULL, request_sha256 text NOT NULL, event jsonb NOT NULL,
 PRIMARY KEY(tenant_id,entity_id,invoice_id,revision), UNIQUE(tenant_id,entity_id,actor,request_key),
 UNIQUE(tenant_id,entity_id,invoice_id,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,contract_id,progress_revision,certificate_revision,certificate_sha256)
   REFERENCES roof_ops.commercial_certificate_event(tenant_id,entity_id,contract_id,progress_revision,revision,event_sha256),
 FOREIGN KEY(tenant_id,entity_id,billing_version_id) REFERENCES roof_ops.billing_version(tenant_id,entity_id,id),
 FOREIGN KEY(tenant_id,entity_id,invoice_id,previous_revision,previous_sha256)
   REFERENCES roof_ops.commercial_certificate_billing(tenant_id,entity_id,invoice_id,revision,event_sha256),
 CHECK ((revision=1 AND action='link' AND previous_revision IS NULL AND previous_sha256 IS NULL)
    OR (revision>1 AND previous_revision IS NOT NULL AND previous_revision=revision-1 AND previous_sha256 IS NOT NULL))
);
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['commercial_certificate_event','commercial_certificate_billing'] LOOP
  EXECUTE format('ALTER TABLE roof_ops.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE roof_ops.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY scope ON roof_ops.%I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid AND entity_id=nullif(current_setting(''app.entity_id'',true),'''')::uuid)',tab);
  EXECUTE format('REVOKE ALL ON roof_ops.%I FROM PUBLIC,roof_ops_runtime',tab);
  EXECUTE format('GRANT SELECT,INSERT ON roof_ops.%I TO roof_ops_runtime',tab);
 END LOOP;
END $$;
