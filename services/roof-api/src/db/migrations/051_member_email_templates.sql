CREATE TABLE roof_ops.member_email_template (
    tenant_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    member_id uuid NOT NULL REFERENCES roof_ops.identity_member(id) ON DELETE CASCADE,
    template_id text NOT NULL CHECK (template_id IN
        ('supplement-possible', 'supplement-submitted', 'final-approved-invoice')),
    subject text NOT NULL CHECK (length(btrim(subject)) > 0 AND length(subject) <= 200 AND subject !~ '[[:cntrl:]]'),
    body text NOT NULL CHECK (length(btrim(body)) > 0 AND length(body) <= 10000),
    version uuid NOT NULL,
    PRIMARY KEY (tenant_id, entity_id, member_id, template_id),
    FOREIGN KEY (tenant_id, entity_id) REFERENCES roof_ops.legal_entity(tenant_id, id)
);

ALTER TABLE roof_ops.member_email_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE roof_ops.member_email_template FORCE ROW LEVEL SECURITY;
-- PostgreSQL applies the USING expression to writes as well when WITH CHECK is omitted.
CREATE POLICY personal_template ON roof_ops.member_email_template
    USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
       AND entity_id = nullif(current_setting('app.entity_id', true), '')::uuid
       AND member_id = nullif(current_setting('app.email_template_member_id', true), '')::uuid);
REVOKE ALL ON roof_ops.member_email_template FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON roof_ops.member_email_template TO roof_ops_runtime;
GRANT UPDATE (subject, body, version) ON roof_ops.member_email_template TO roof_ops_runtime;
