ALTER TABLE roof_ops.claim_scope_match_event
  DROP CONSTRAINT claim_scope_match_event_action_check,
  DROP CONSTRAINT claim_scope_match_event_check1,
  ADD CONSTRAINT claim_scope_match_event_action_check CHECK(action IN ('match','split','withdraw')),
  ADD CONSTRAINT claim_scope_match_event_origin_check CHECK((action IN ('match','split'))=(match_id=id));
