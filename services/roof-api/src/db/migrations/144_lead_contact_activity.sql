ALTER TABLE roof_ops.lead_activity
  ADD COLUMN contact_channel text,
  ADD COLUMN contact_outcome text,
  ADD CONSTRAINT lead_activity_contact_fields CHECK (
    (contact_channel IS NULL AND contact_outcome IS NULL) OR
    (action = 'note' AND lead_id IS NOT NULL AND contact_channel IS NOT NULL AND contact_outcome IS NOT NULL
     AND contact_channel IN ('phone','email','text','in_person') AND contact_outcome IN ('attempted','connected'))
  );
