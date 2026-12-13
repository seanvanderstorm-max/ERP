ALTER TABLE roof_ops.customer_amendment_decision DROP CONSTRAINT amendment_decision_action,
  ADD CONSTRAINT amendment_decision_action CHECK(
    (action='record_signature' AND decision_status='awaiting_verification') OR (action='verify_signature' AND decision_status='signed') OR
    (action='return_signature' AND decision_status='pending') OR (action='decline' AND decision_status='declined') OR
    (action='counteroffer' AND decision_status='counteroffer_pending') OR (action='accept_counter_terms' AND decision_status='counter_accepted_awaiting_edition') OR
    (action='replace_presentation' AND decision_status='pending')
  );
