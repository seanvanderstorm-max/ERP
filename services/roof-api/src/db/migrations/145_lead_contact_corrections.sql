ALTER TABLE roof_ops.lead_activity ADD COLUMN corrects_contact_id uuid,
  ADD CONSTRAINT lead_activity_corrected_source FOREIGN KEY(tenant_id,entity_id,corrects_contact_id) REFERENCES roof_ops.lead_activity(tenant_id,entity_id,id),
  ADD CONSTRAINT lead_activity_correction_reason CHECK (
    corrects_contact_id IS NULL OR (action='note' AND lead_id IS NOT NULL AND contact_outcome IS NULL AND length(trim(note))>0)
  );
CREATE UNIQUE INDEX lead_contact_corrected_once ON roof_ops.lead_activity(tenant_id,entity_id,corrects_contact_id) WHERE corrects_contact_id IS NOT NULL;
