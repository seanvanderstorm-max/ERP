ALTER TABLE roof_ops.claim_worksheet_question_event DROP CONSTRAINT claim_question_action,
  ADD CONSTRAINT claim_question_action CHECK(
    (action='ask' AND question_id=id) OR (action='resolve' AND question_id<>id)
  );
CREATE UNIQUE INDEX claim_worksheet_question_single_answer ON roof_ops.claim_worksheet_question_event(tenant_id,entity_id,claim_id,question_id)
  WHERE action='resolve';
