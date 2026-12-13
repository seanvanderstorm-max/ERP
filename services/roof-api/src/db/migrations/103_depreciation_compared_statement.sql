ALTER TABLE roof_ops.claim_depreciation_event
  ADD COLUMN compared_statement_revision integer,
  ADD COLUMN compared_statement_sha256 text,
  ADD CONSTRAINT depreciation_review_source_fk FOREIGN KEY(tenant_id,entity_id,claim_id,compared_statement_revision,compared_statement_sha256)
    REFERENCES roof_ops.claim_carrier_statement(tenant_id,entity_id,claim_id,revision,event_sha256),
  ADD CONSTRAINT depreciation_review_source_consistency CHECK (
    (action='review_recoverability' AND compared_statement_revision IS NOT NULL AND compared_statement_sha256 IS NOT NULL
      AND compared_statement_revision>statement_revision
      AND (event#>>'{data,report,selectedStatement,revision}') IS NOT DISTINCT FROM compared_statement_revision::text
      AND (event#>>'{data,report,selectedStatement,sha256}') IS NOT DISTINCT FROM compared_statement_sha256)
    OR (action<>'review_recoverability' AND compared_statement_revision IS NULL AND compared_statement_sha256 IS NULL)
  );
