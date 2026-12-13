CREATE INDEX roof_section_chronology ON roof_ops.roof_section_event
  (tenant_id,entity_id,branch_id,customer_id,property_id,(event->>'createdAt') DESC,id DESC);
