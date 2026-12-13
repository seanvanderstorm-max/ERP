-- Read the current or historical priority directly even on long-lived service tickets.
CREATE INDEX service_ticket_triage_priority ON roof_ops.service_ticket_event
  (tenant_id,entity_id,ticket_id,revision DESC)
  WHERE kind='triage';
