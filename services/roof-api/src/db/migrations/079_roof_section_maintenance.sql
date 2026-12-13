CREATE INDEX roof_section_event_kind_revision ON roof_ops.roof_section_event
  (tenant_id,entity_id,section_id,kind,revision DESC);
CREATE INDEX roof_section_visit_resolution ON roof_ops.roof_section_event
  (tenant_id,entity_id,section_id,(event#>>'{values,visit}'),revision DESC)
  WHERE kind IN ('visit_rebook','visit_done','visit_missed');
CREATE INDEX roof_section_followup_resolution ON roof_ops.roof_section_event
  (tenant_id,entity_id,section_id,(event#>>'{values,followup}')) WHERE kind='followup_close';
CREATE INDEX roof_section_maintenance_branch ON roof_ops.roof_section_event
  (tenant_id,entity_id,branch_id,section_id) WHERE kind IN ('visit_due','visit_followup','drainage_service','condition_review');
CREATE INDEX roof_section_drainage_location ON roof_ops.roof_section_event
  (tenant_id,entity_id,section_id,(event#>>'{values,component}'),lower(btrim(event#>>'{values,location}')),(event#>>'{values,servicedOn}') DESC,revision DESC)
  WHERE kind='drainage_service';
CREATE INDEX roof_section_condition_review_date ON roof_ops.roof_section_event
  (tenant_id,entity_id,section_id,(event#>>'{values,reviewedOn}') DESC,revision DESC) WHERE kind='condition_review';
