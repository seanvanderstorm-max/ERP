ALTER TABLE roof_ops.mortgage_case_event
  ADD COLUMN matched_release_revision integer,
  ADD COLUMN matched_release_sha256 text,
  ADD FOREIGN KEY (tenant_id,entity_id,claim_id,case_id,matched_release_revision,matched_release_sha256)
    REFERENCES roof_ops.claim_held_check_event(tenant_id,entity_id,claim_id,check_id,revision,event_sha256),
  ADD CHECK (
    (action='match_draw_release' AND matched_release_revision IS NOT NULL AND matched_release_revision>1 AND matched_release_sha256 IS NOT NULL
      AND (event#>>'{data,release,revision}')::integer IS NOT DISTINCT FROM matched_release_revision
      AND (event#>>'{data,release,sha256}') IS NOT DISTINCT FROM matched_release_sha256)
    OR (action<>'match_draw_release' AND matched_release_revision IS NULL AND matched_release_sha256 IS NULL)
  );
