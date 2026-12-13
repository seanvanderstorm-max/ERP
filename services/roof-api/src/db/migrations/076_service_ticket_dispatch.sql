-- Dispatch looks up the most recent observation of each relevant kind within a ticket.
CREATE INDEX service_ticket_event_kind_revision ON roof_ops.service_ticket_event
  (tenant_id,entity_id,ticket_id,kind,revision DESC);
