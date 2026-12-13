ALTER TABLE roof_ops.mortgage_case_event
  ADD COLUMN stop_check_revision integer,
  ADD COLUMN stop_check_sha256 text,
  ADD COLUMN replacement_check_id uuid,
  ADD COLUMN replacement_revision integer,
  ADD COLUMN replacement_sha256 text,
  ADD FOREIGN KEY (tenant_id,entity_id,claim_id,case_id,stop_check_revision,stop_check_sha256)
    REFERENCES roof_ops.claim_held_check_event(tenant_id,entity_id,claim_id,check_id,revision,event_sha256),
  ADD FOREIGN KEY (tenant_id,entity_id,claim_id,replacement_check_id,replacement_revision,replacement_sha256)
    REFERENCES roof_ops.claim_held_check_event(tenant_id,entity_id,claim_id,check_id,revision,event_sha256),
  ADD CHECK (
    (action='record_check_stop' AND stop_check_revision IS NOT NULL AND stop_check_sha256 IS NOT NULL
      AND (event#>>'{data,instrument,revision}')::integer IS NOT DISTINCT FROM stop_check_revision
      AND (event#>>'{data,instrument,sha256}') IS NOT DISTINCT FROM stop_check_sha256)
    OR (action<>'record_check_stop' AND stop_check_revision IS NULL AND stop_check_sha256 IS NULL)
  ),
  ADD CHECK (
    (action='link_replacement_check' AND replacement_check_id IS NOT NULL AND replacement_check_id<>case_id
      AND replacement_revision IS NOT NULL AND replacement_sha256 IS NOT NULL
      AND (event#>>'{data,instrument,checkId}')::uuid IS NOT DISTINCT FROM replacement_check_id
      AND (event#>>'{data,instrument,revision}')::integer IS NOT DISTINCT FROM replacement_revision
      AND (event#>>'{data,instrument,sha256}') IS NOT DISTINCT FROM replacement_sha256)
    OR (action<>'link_replacement_check' AND replacement_check_id IS NULL AND replacement_revision IS NULL AND replacement_sha256 IS NULL)
  );
